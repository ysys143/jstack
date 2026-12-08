#!/usr/bin/env python3
"""Markdown (WBS.md) and standalone offline interactive HTML (WBS.html) renderers for dag-manager."""

from __future__ import annotations

from collections import defaultdict
import html
import json
import re
from typing import Any

import wbs


def _esc(s: Any) -> str:
    return html.escape(str(s if s is not None else ""))


def _md_cell(s: Any) -> str:
    return str(s if s is not None else "").replace("|", "\\|").replace("\n", " ").strip()


def _mermaid_id(prefix: str, raw: str) -> str:
    """Collision-free Mermaid identifier preserving distinct punctuation (1.2 vs 1-2 vs 1_2)."""
    parts = []
    for ch in raw:
        if ch.isalnum():
            parts.append(ch)
        else:
            parts.append(f"_{ord(ch):x}_")
    return f"{prefix}_{''.join(parts)}"


def _mermaid_clean(text: str) -> str:
    return (
        text.replace('"', "'")
        .replace("\n", " ")
        .replace("[", "(")
        .replace("]", ")")
        .replace("{", "(")
        .replace("}", ")")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .strip()
    )


def _mermaid_node_label(nid: str, title: str, tag: str) -> str:
    """Truncate ONLY title so status tag is never clipped."""
    clean_title = _mermaid_clean(title)
    if len(clean_title) > 36:
        clean_title = clean_title[:33] + "..."
    return f"{_mermaid_clean(nid)} {clean_title} ({_mermaid_clean(tag)})"


def _node_depth(nid: str, pmap: dict[str, str | None]) -> int:
    d = 0
    cur = pmap.get(nid)
    seen = {nid}
    while cur and cur not in seen:
        seen.add(cur)
        d += 1
        cur = pmap.get(cur)
    return d


def _top_group(nid: str, pmap: dict[str, str | None]) -> str:
    cur = nid
    seen = {nid}
    while pmap.get(cur) and pmap[cur] not in seen:
        cur = pmap[cur]  # type: ignore[assignment]
        seen.add(cur)
    return cur if cur != nid else ""


def _safe_json_for_script(obj: Any) -> str:
    """Escape '<' as \\u003c to neutralize both </script> and <!-- inside <script>."""
    return json.dumps(obj, ensure_ascii=False).replace("<", "\\u003c")


# --- Single source of the view design (references/view-design.md mirrors these tables; tests compare them) ---

# State key -> (fill, border, label, dash). Used by DAG cards, Gantt bars, tree badges and Mermaid classes.
STATUS_STYLE: dict[str, tuple[str, str, str, str]] = {
    "done": ("#e7f5ec", "#257a52", "완료", ""),
    "wip": ("#eaf1ff", "#2454a3", "진행 중", ""),
    "open": ("#ffffff", "#64748b", "열림", ""),
    "ready": ("#f0fdf4", "#15803d", "즉시 가능", "5,3"),
    "ready_gate": ("#fff6e6", "#b86214", "게이트 상정 가능", ""),
    "waiting_gate": ("#fff6e6", "#b86214", "결정 대기", ""),
    "blocked": ("#fef9c3", "#ca8a04", "차단/보류", ""),
    "failed": ("#fef2f2", "#dc2626", "실패", ""),
    "cancelled": ("#f8fafc", "#94a3b8", "취소", "4,4"),
}

# Accents that are not a status: stale lane, current-wave column, hold band.
ACCENT: dict[str, str] = {
    "stale": "#dc2626",
    "stale_badge_fill": "#fee2e2",
    "stale_badge_text": "#991b1b",
    "current_fill": "#eff6ff",
    "current_group_fill": "#dbeafe",
    "current_border": "#93c5fd",
    "current_text": "#1d4ed8",
    "current_header": "#2454a3",
    "hold_fill": "#fffbeb",
    "hold_border": "#fcd34d",
    "hold_label": "#ca8a04",
    "muted": "#64748b",
    "edge": "#94a3b8",
    "row_hover": "#f8fafc",
    "subtext": "#475569",
    "box_ok_fill": "#f0fdf4",
    "box_ok_border": "#86efac",
    "box_ok_text": "#166534",
    "box_bad_fill": "#fef2f2",
    "box_bad_border": "#fca5a5",
    "box_bad_text": "#991b1b",
    "box_none_fill": "#f1f5f9",
    "box_none_border": "#cbd5e1",
    "box_none_text": "#475569",
}

# Every static label of the views. `{k}` wave number, `{n}` count, `{h}` idle hours, `{label}` hold kind.
UI_TEXT: dict[str, str] = {
    "wave_ok": "현재 Wave {k} · 불변식 통과",
    "wave_bad": "현재 Wave {k} · 불변식 위반 {n}건:",
    "wave_none": "저장된 계획 없음 · 남은 작업 기준으로 계산한 Wave",
    "dag_done_col": "완료된 선행",
    "dag_unplanned_col": "계획 미배정",
    "dag_wave": "Wave {k}",
    "dag_wave_current": "Wave {k} · 현재",
    "dag_wave_past": "Wave {k} (지남)",
    "dag_hold_band": "보류: {label} ({n}장)",
    "dag_grid_title": "독립 활성 노드 ({n}개 · 열린 선행 간선 없음)",
    "dag_scope_active": "DAG: 활성 노드만 (전체 보기)",
    "dag_scope_all": "DAG: 전체 보기 (활성만 보기)",
    "stale_tag": "정체 {h}h",
    "stale_unknown": "활동 시각 없음",
    "gantt_title": "WBS",
    "gantt_done": "완료",
    "gantt_wave": "W{k}",
    "gantt_wave_current": "W{k} · 현재",
    "gantt_unplanned": "미배정",
    "gantt_hold": "보류",
    "gantt_hide_done": "완료 항목 숨기기",
}
GANTT_FIXED_HEAD = ("WBS", "항목", "담당", "상태 · 진척")
# Order inside a wave column: running, startable, gate, waiting on predecessors, failed, blocked.
CARD_RANK_ORDER = ("wip", "ready", "waiting_gate", "open", "failed", "blocked")
# Longest allowed static UI string, in characters (see references/view-design.md).
UI_STRING_LIMIT = 32


def _t(key: str, **values: Any) -> str:
    return UI_TEXT[key].format(**values)


def _fill_accent(css: str) -> str:
    """Replace @accent@, @fill_<state>@ and @border_<state>@ tokens with the table values."""
    for key, value in ACCENT.items():
        css = css.replace(f"@{key}@", value)
    for key, (fill, border, _label, _dash) in STATUS_STYLE.items():
        css = css.replace(f"@fill_{key}@", fill).replace(f"@border_{key}@", border)
    return css


def _legend_html() -> str:
    swatches = (
        ("#d97706", "■", "선행(upstream)"), ("#0284c7", "■", "후속(downstream)"),
        (STATUS_STYLE["done"][1], "■", "완료"), (STATUS_STYLE["wip"][1], "■", "진행 중"),
        (ACCENT["stale"], "■", "정체 의심(wip)"), (STATUS_STYLE["ready"][1], "┄", "즉시 가능(ready)"),
        (STATUS_STYLE["waiting_gate"][1], "⬡", "게이트"),
    )
    return "\n".join(f'      <span><b style="color:{color}">{mark}</b> {label}</span>' for color, mark, label in swatches)


def _dag_state(st: str, kind: str, is_ready: bool, is_ready_gate: bool) -> str:
    """Colour key of a DAG card (a gate-kind card uses the gate colours even while `open`)."""
    if st in ("done", "failed", "blocked", "wip"):
        return st
    if st == "waiting_gate" or is_ready_gate or kind == "gate":
        return "waiting_gate"
    if is_ready:
        return "ready"
    return st if st == "cancelled" else "open"


def _stale_by_id(info: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {row["id"]: row for row in info.get("stale_wip") or []}


def _stale_text(row: dict[str, Any]) -> str:
    if row.get("age_hours") is None:
        return _t("stale_unknown")
    return _t("stale_tag", h=f"{row['age_hours']:.1f}")


def _wave_title(wave: int, cur: int | None) -> str:
    if cur is None or wave > cur:
        return _t("dag_wave", k=wave)
    return _t("dag_wave_current" if wave == cur else "dag_wave_past", k=wave)


def _plan_summary(info: dict[str, Any]) -> tuple[str, bool | None]:
    """Short invariant status for the wave plan: (text, ok). ok is None when no plan is stored."""
    plan = info["plan"]
    if not plan["stored"]:
        return _t("wave_none"), None
    bad = plan["violations"]
    if bad:
        return _t("wave_bad", k=plan["current"], n=len(bad)), False
    return _t("wave_ok", k=plan["current"]), True


def _hold_label(data: dict[str, Any], info: dict[str, Any]) -> str:
    by_id = {n["id"]: n for n in data.get("nodes") or []}
    failed = any(wbs.normalize_status(by_id[x].get("status")) == "failed" for x in info["plan"]["hold"])
    return "blocked·failed" if failed else "blocked"


_MERMAID_CLASSES = (
    ("done", "done", "2px"), ("active", "wip", "2.5px"), ("gate", "waiting_gate", "2px"), ("ready", "ready", ""),
    ("blocked", "blocked", "2px"), ("failed", "failed", "2px"), ("pending", "open", ""), ("cancelled", "cancelled", ""),
)


def _mermaid_classdefs() -> list[str]:
    out = []
    for name, key, width in _MERMAID_CLASSES:
        fill, border, _label, dash = STATUS_STYLE[key]
        text = ACCENT["muted"] if key == "cancelled" else "#102638"
        extra = (f",stroke-width:{width}" if width else "") + (f",stroke-dasharray:{dash.replace(',', ' ')}" if dash else "")
        out.append(f"    classDef {name} fill:{fill},stroke:{border},color:{text}{extra};")
    return out


def _gantt_model(data: dict[str, Any], info: dict[str, Any]) -> dict[str, Any]:
    """Rows and columns of the staircase WBS: one row per node, one column per wave."""
    raw_nodes = data.get("nodes") or []
    pmap = wbs.compute_parent_map(raw_nodes)
    nodes = wbs.tree_order(raw_nodes, pmap)
    by_id = {n["id"]: n for n in nodes}
    lids = set(info["leaf_ids"])
    plan = info["plan"]
    cur = plan["current"]
    wave_of = plan["wave_of"]
    hold = set(plan["hold"])
    unplanned = set(plan["unplanned"])
    stale = _stale_by_id(info)
    ready = set(info["ready_tasks"])

    waves = sorted(set(wave_of.values()))
    if plan["stored"] and cur is not None:
        lo, hi = min(waves + [cur]), max(waves + [cur])
        wave_cols: list[Any] = list(range(lo, hi + 1))
    else:
        wave_cols = list(range(0, waves[-1] + 1)) if waves else []
    cols: list[Any] = ["done", *wave_cols]
    if unplanned:
        cols.append("unplanned")
    cols.append("hold")

    def col_of(nid: str) -> Any:
        st = wbs.normalize_status(by_id[nid].get("status") or "open")
        if st in wbs.FINISHED_STATUSES:
            return "done"
        if nid in hold:
            return "hold"
        if nid in unplanned:
            return "unplanned"
        return wave_of[nid]

    children: dict[str, list[str]] = defaultdict(list)
    for n in nodes:
        parent = pmap.get(n["id"])
        if parent is not None and parent in by_id:
            children[parent].append(n["id"])

    def leaves_under(nid: str) -> list[str]:
        if nid in lids:
            return [nid]
        out: list[str] = []
        for ch in children.get(nid, []):
            out.extend(leaves_under(ch))
        return out

    rows: list[dict[str, Any]] = []
    for n in nodes:
        nid = n["id"]
        depth = _node_depth(nid, pmap)
        if nid in lids:
            st = wbs.normalize_status(n.get("status") or "open")
            key = "ready" if (st == "open" and nid in ready) else st
            rows.append({
                "id": nid, "title": n.get("title", ""), "depth": depth, "group": False,
                "owner": n.get("owner") or "", "status": st, "bar": key,
                "col": cols.index(col_of(nid)), "closed": st in wbs.FINISHED_STATUSES,
                "stale": stale.get(nid),
            })
        else:
            lv = leaves_under(nid)
            idx = [cols.index(col_of(x)) for x in lv]
            ru = info["group_rollup"].get(nid, {"done": 0, "total": 0, "wip": 0})
            closed = all(
                wbs.normalize_status(by_id[x].get("status") or "open") in wbs.FINISHED_STATUSES for x in lv
            )
            rows.append({
                "id": nid, "title": n.get("title", ""), "depth": depth, "group": True,
                "owner": n.get("owner") or "", "done": ru["done"], "total": ru["total"],
                "span": (min(idx), max(idx)) if idx else None, "closed": closed and bool(lv),
            })
    return {"cols": cols, "current": cur, "rows": rows}


def _gantt_col_title(col: Any, cur: int | None) -> str:
    if col in ("done", "hold", "unplanned"):
        return _t(f"gantt_{col}")
    return _t("gantt_wave_current" if cur is not None and col == cur else "gantt_wave", k=col)


def _gantt_markdown(data: dict[str, Any], info: dict[str, Any]) -> list[str]:
    model = _gantt_model(data, info)
    cols, cur = model["cols"], model["current"]
    shown = [r for r in model["rows"] if not r["closed"]]
    hidden_leaves = sum(1 for r in model["rows"] if r["closed"] and not r["group"])
    hidden_groups = sum(1 for r in model["rows"] if r["closed"] and r["group"])
    headers = [*GANTT_FIXED_HEAD, *(_gantt_col_title(c, cur) for c in cols)]
    lines = [
        "| " + " | ".join(headers) + " |",
        "| " + " | ".join(["---"] * len(headers)) + " |",
    ]
    for r in shown:
        indent = "&nbsp;&nbsp;" * r["depth"]
        cells = [""] * len(cols)
        if r["group"]:
            if r["span"] is not None:
                for i in range(r["span"][0], r["span"][1] + 1):
                    cells[i] = "▬▬"
            row = [f"`{r['id']}`", f"{indent}**{_md_cell(r['title'])}**", _md_cell(r["owner"]), f"**{r['done']}/{r['total']}**"]
        else:
            cells[r["col"]] = "██"
            status = f"`{r['status']}`" + (f" ({_stale_text(r['stale'])})" if r["stale"] else "")
            row = [f"`{r['id']}`", f"{indent}{_md_cell(r['title'])}", _md_cell(r["owner"]), status]
        lines.append("| " + " | ".join(row + cells) + " |")
    if hidden_leaves or hidden_groups:
        lines += ["", f"> 끝난 항목 {hidden_leaves}개와 모두 끝난 그룹 {hidden_groups}개는 숨겼습니다. 전체는 아래 계층 트리를 보세요."]
    return lines


def _gantt_html(data: dict[str, Any], info: dict[str, Any]) -> str:
    model = _gantt_model(data, info)
    cols, cur = model["cols"], model["current"]
    head = "".join(
        f'<th class="g-w{" g-cur" if isinstance(c, int) and c == cur else ""}">{_esc(_gantt_col_title(c, cur))}</th>'
        for c in cols
    )

    def cell_cls(i: int) -> str:
        return "g-c" + (" g-curcol" if isinstance(cols[i], int) and cols[i] == cur else "")

    rows: list[str] = []
    for r in model["rows"]:
        pad_left = 8 + 16 * r["depth"]
        title = _esc(r["title"])
        if r["group"]:
            a, b = r["span"] if r["span"] is not None else (-1, -2)
            cells = "".join(
                f'<td class="{cell_cls(i)}">'
                + (f'<div class="g-bar g-grp{" g-l" if i == a else ""}{" g-r" if i == b else ""}"></div>' if a <= i <= b else "")
                + "</td>"
                for i in range(len(cols))
            )
            pct = int(round(100 * r["done"] / r["total"])) if r["total"] else 0
            rows.append(
                f'<tr class="g-row g-group g-d{min(r["depth"], 3)}" data-done="{1 if r["closed"] else 0}">'
                f'<td class="g-id">{_esc(r["id"])}</td>'
                f'<td class="g-t" style="padding-left:{pad_left}px"><b>{title}</b></td>'
                f'<td class="g-o">{_esc(r["owner"])}</td>'
                f'<td class="g-p"><span class="g-pb"><span style="width:{pct}%"></span></span>{r["done"]}/{r["total"]}</td>'
                f"{cells}</tr>"
            )
        else:
            fill, border, word, dash_spec = STATUS_STYLE.get(r["bar"], STATUS_STYLE["open"])
            stale = r["stale"]
            bar_cls = "g-bar" + (" g-stale" if stale else "")
            tip = _esc(f"{r['id']} {r['title']} · {word}" + (f" · {_stale_text(stale)}" if stale else ""))
            dash = "border-style:dashed;" if dash_spec else ""
            cells = "".join(
                f'<td class="{cell_cls(i)}">'
                + (f'<div class="{bar_cls}" title="{tip}" style="background:{fill};border-color:{border};{dash}"></div>' if i == r["col"] else "")
                + "</td>"
                for i in range(len(cols))
            )
            tag = f' <span class="g-stale-tag">{_esc(_stale_text(stale))}</span>' if stale else ""
            rows.append(
                f'<tr class="g-row g-leaf" data-done="{1 if r["closed"] else 0}" data-focus="{_esc(r["id"])}">'
                f'<td class="g-id">{_esc(r["id"])}</td>'
                f'<td class="g-t" style="padding-left:{pad_left}px">{title}</td>'
                f'<td class="g-o">{_esc(r["owner"])}</td>'
                f'<td class="g-p">{_esc(word)}{tag}</td>'
                f"{cells}</tr>"
            )
    return (
        '<details class="panel wbs-chart" id="wbsChart" open>'
        f'<summary><h2>{_esc(UI_TEXT["gantt_title"])}</h2></summary>'
        f'<label class="g-toggle"><input type="checkbox" id="gHideDone" checked> {_esc(UI_TEXT["gantt_hide_done"])}</label>'
        '<div class="wc-scroll"><table class="g-table"><thead><tr>'
        + "".join(f"<th>{_esc(h)}</th>" for h in GANTT_FIXED_HEAD)
        + f"{head}</tr></thead><tbody>{''.join(rows)}</tbody></table></div></details>"
    )


def _wave_box_html(info: dict[str, Any]) -> str:
    text, ok = _plan_summary(info)
    cls = "wave-box " + ("wb-none" if ok is None else "wb-ok" if ok else "wb-bad")
    out = f'<div class="{cls}">{_esc(text)}'
    if ok is False:
        out += "<ul>" + "".join(f"<li>{_esc(v)}</li>" for v in info["plan"]["violations"]) + "</ul>"
    return out + "</div>"


def _card_rank(st: str, nid: str, ready: set[str], ready_gates: set[str]) -> int:
    """Position of a card inside a wave column, following CARD_RANK_ORDER."""
    if st == "open" and nid in ready:
        key = "ready"
    elif st == "waiting_gate" or (st == "open" and nid in ready_gates):
        key = "waiting_gate"
    else:
        key = st
    return CARD_RANK_ORDER.index(key) if key in CARD_RANK_ORDER else len(CARD_RANK_ORDER)


_EXTRA_CSS = """
details.panel > summary { cursor: pointer; list-style: none; }
details.panel > summary::-webkit-details-marker { display: none; }
details.panel > summary h2 { display: inline; margin: 0; font-size: 16px; }
details.panel > summary::before { content: "▾ "; color: var(--muted); }
details.panel:not([open]) > summary::before { content: "▸ "; }
.dag-controls { margin: 8px 0; }
.wave-box { margin: 8px 0; padding: 8px 12px; border-radius: 8px; font-size: 13px; border: 1px solid; }
.wave-box ul { margin: 6px 0 0; padding-left: 18px; }
.wb-ok { background: @box_ok_fill@; border-color: @box_ok_border@; color: @box_ok_text@; }
.wb-bad { background: @box_bad_fill@; border-color: @box_bad_border@; color: @box_bad_text@; }
.wb-none { background: @box_none_fill@; border-color: @box_none_border@; color: @box_none_text@; }
.dag-wrap, .dag-topscroll, .wc-scroll { overflow-x: scroll; }
.dag-wrap::-webkit-scrollbar, .dag-topscroll::-webkit-scrollbar, .wc-scroll::-webkit-scrollbar { height: 12px; }
.dag-wrap::-webkit-scrollbar-thumb, .dag-topscroll::-webkit-scrollbar-thumb, .wc-scroll::-webkit-scrollbar-thumb { background: #cbd5e1; border-radius: 6px; }
.dag-wrap::-webkit-scrollbar-track, .dag-topscroll::-webkit-scrollbar-track, .wc-scroll::-webkit-scrollbar-track { background: #f1f5f9; }
.dag-topscroll { margin-bottom: 4px; }
.dag-topscroll > div { height: 1px; }
.g-toggle { display: inline-block; margin: 8px 0; font-size: 12px; color: #475569; }
.g-table { border-collapse: collapse; font-size: 12.5px; min-width: 100%; }
.g-table th { background: #e2e8f0; color: #1e293b; font-weight: 700; padding: 6px 8px; border: 1px solid #cbd5e1; white-space: nowrap; position: static; }
.g-table th.g-cur { background: @current_header@; color: #fff; }
.g-table td { border: 1px solid #e2e8f0; padding: 3px 8px; white-space: nowrap; height: 26px; vertical-align: middle; }
.g-table td.g-t { max-width: 420px; overflow: hidden; text-overflow: ellipsis; }
.g-table td.g-c { padding: 0; width: 72px; min-width: 72px; }
.g-table td.g-curcol { background: @current_fill@; }
.g-group td { background: #f1f5f9; }
.g-group.g-d0 td { background: #e2e8f0; }
.g-group td.g-curcol { background: @current_group_fill@; }
.g-leaf { cursor: pointer; }
.g-leaf:hover td { background: @row_hover@; }
.g-bar { height: 16px; margin: 0 3px; border: 1.5px solid; border-radius: 4px; }
.g-bar.g-stale { outline: 2px solid @stale@; outline-offset: 1px; }
.g-bar.g-grp { background: @edge@; border-color: @muted@; height: 8px; margin: 0; border-radius: 0; }
.g-bar.g-grp.g-l { margin-left: 3px; border-top-left-radius: 4px; border-bottom-left-radius: 4px; }
.g-bar.g-grp.g-r { margin-right: 3px; border-top-right-radius: 4px; border-bottom-right-radius: 4px; }
.g-p { color: #475569; }
.g-pb { display: inline-block; width: 46px; height: 6px; background: #e2e8f0; border-radius: 3px; margin-right: 6px; vertical-align: middle; }
.g-pb > span { display: block; height: 100%; background: @border_done@; border-radius: 3px; }
.g-stale-tag, .b-stale { display: inline-block; font-size: 11px; font-weight: 700; color: @stale_badge_text@; background: @stale_badge_fill@; border: 1px solid @stale@; border-radius: 99px; padding: 0 6px; margin-left: 4px; white-space: nowrap; }
.wbs-chart:not(.g-showdone) tr[data-done="1"] { display: none; }
tr.leaf.flash td { background: #fef08a; }
.mb-grid { display: grid; grid-template-columns: 3fr 2fr; gap: 24px; }
.mb-grid h3 { font-size: 13px; margin: 0 0 6px; }
.mb-grid ul { margin: 0; padding-left: 18px; }
.mb-grid li { margin: 4px 0; line-height: 1.5; font-size: 13px; }
@media (max-width: 900px) { .mb-grid { grid-template-columns: 1fr; } }
"""

_ROOT_STATUS_VARS = _fill_accent(
    "--done: #1d6b46; --done-bg: @fill_done@; --wip: #1d468a; --wip-bg: @fill_wip@;\n"
    "  --ready: @border_ready@; --ready-bg: @fill_ready@; --gate: #9a3412; --gate-bg: @fill_waiting_gate@;\n"
    "  --err: #991b1b; --err-bg: @fill_failed@; --warn: #854d0e; --warn-bg: @fill_blocked@;"
)

_JS_RENDER_DAG = r"""
const UI = DATA.ui, STYLE = DATA.style, ACCENT = DATA.accent;
const T = (key, vars = {}) => UI[key].replace(/\{(\w+)\}/g, (_, name) => vars[name]);

function renderDag() {
  const btn = document.getElementById("btnDagScope");
  btn.textContent = T(dagActiveOnly ? "dag_scope_active" : "dag_scope_all");

  let visible = LEAVES;
  if (dagActiveOnly) {
    const keep = new Set();
    for (const n of LEAVES) {
      if (n.status !== "done" && n.status !== "cancelled") {
        keep.add(n.id);
        for (const e of n.after) keep.add(e.id);
      }
    }
    visible = LEAVES.filter(n => keep.has(n.id));
    if (!visible.length) visible = LEAVES.slice(0, 30);
  }

  const visSet = new Set(visible.map(n => n.id));
  const hasVisibleEdges = visible.some(n => n.after.some(e => visSet.has(e.id)));
  const boxW = 204, boxH = 54, gapX = 44, gapY = 14, pad = 22;
  const PLAN = DATA.plan;
  const byRank = (a, b) => (a.rank - b.rank) || (a.order - b.order);
  const pos = {};
  let svgW = 680, svgH = 180;
  let waveHeaders = "";

  if (!PLAN.stored && !hasVisibleEdges && visible.length > 6) {
    // Compact grid when no plan is stored and nothing is connected (avoids one very tall column).
    const perRow = Math.min(5, Math.max(2, Math.ceil(Math.sqrt(visible.length))));
    const rowsN = Math.ceil(visible.length / perRow);
    svgW = Math.max(680, pad * 2 + perRow * (boxW + 18));
    svgH = Math.max(160, pad * 2 + 24 + rowsN * (boxH + gapY));
    waveHeaders = `<text x="${pad}" y="${pad + 10}" font-size="11" font-weight="700" fill="${ACCENT.muted}">${T("dag_grid_title", { n: visible.length })}</text>`;
    visible.slice().sort(byRank).forEach((n, idx) => {
      const col = idx % perRow, row = Math.floor(idx / perRow);
      pos[n.id] = { x: pad + col * (boxW + 18), y: pad + 24 + row * (boxH + gapY) };
    });
  } else {
    const cols = new Map();
    const holdCards = [];
    for (const n of visible) {
      if (n.col === "hold") { holdCards.push(n); continue; }
      const key = n.col === "wave" ? n.wave : n.col;
      if (!cols.has(key)) cols.set(key, []);
      cols.get(key).push(n);
    }
    const waveKeys = [...cols.keys()].filter(k => typeof k === "number").sort((a, b) => a - b);
    const colKeys = [...(cols.has("done") ? ["done"] : []), ...waveKeys, ...(cols.has("unplanned") ? ["unplanned"] : [])];
    for (const list of cols.values()) list.sort(byRank);
    holdCards.sort(byRank);
    const nCols = Math.max(1, colKeys.length);
    // The finished-predecessor column may run longer than the wave columns without pushing the hold band down.
    const waveRows = Math.max(1, ...colKeys.filter(k => k !== "done").map(k => cols.get(k).length));
    const doneRows = cols.has("done") ? cols.get("done").length : 0;
    const bodyTop = pad + 26;
    const bodyBottom = bodyTop + waveRows * (boxH + gapY);
    const c0 = colKeys[0] === "done" ? 1 : 0;
    const per = Math.max(1, nCols - c0);
    const holdRows = Math.ceil(holdCards.length / per);
    const holdTop = bodyBottom + 12;
    const holdBottom = holdCards.length ? holdTop + 26 + holdRows * (boxH + gapY) + 6 : bodyBottom;
    svgW = Math.max(680, pad * 2 + nCols * (boxW + gapX));
    svgH = Math.max(180, holdBottom, bodyTop + doneRows * (boxH + gapY)) + pad;
    colKeys.forEach((key, ci) => {
      const x = pad + ci * (boxW + gapX);
      const isCur = PLAN.stored && key === PLAN.current;
      let label;
      if (key === "done") label = T("dag_done_col");
      else if (key === "unplanned") label = T("dag_unplanned_col");
      else if (isCur) label = T("dag_wave_current", { k: key });
      else if (PLAN.stored && key < PLAN.current) label = T("dag_wave_past", { k: key });
      else label = T("dag_wave", { k: key });
      if (isCur) waveHeaders += `<rect class="cur-col" x="${x - 8}" y="${pad - 4}" width="${boxW + 16}" height="${bodyBottom - pad + 4}" rx="10" fill="${ACCENT.current_fill}" stroke="${ACCENT.current_border}"/>`;
      waveHeaders += `<text class="col-head" x="${x + 4}" y="${pad + 12}" font-size="11" font-weight="700" fill="${isCur ? ACCENT.current_text : ACCENT.muted}">${label}</text>`;
      cols.get(key).forEach((n, ri) => { pos[n.id] = { x, y: bodyTop + ri * (boxH + gapY) }; });
    });
    if (holdCards.length) {
      const bx = pad + c0 * (boxW + gapX) - 10;
      const bw = per * (boxW + gapX) - gapX + 20;
      const bh = 26 + holdRows * (boxH + gapY) + 6;
      waveHeaders += `<rect class="hold-band" x="${bx}" y="${holdTop - 6}" width="${bw}" height="${bh}" rx="10" fill="${ACCENT.hold_fill}" stroke="${ACCENT.hold_border}" stroke-dasharray="6,4"/>`;
      waveHeaders += `<text class="hold-head" x="${bx + 12}" y="${holdTop + 12}" font-size="11" font-weight="700" fill="${ACCENT.hold_label}">${T("dag_hold_band", { label: PLAN.holdLabel, n: holdCards.length })}</text>`;
      holdCards.forEach((n, i) => {
        pos[n.id] = { x: pad + (c0 + i % per) * (boxW + gapX), y: holdTop + 26 + Math.floor(i / per) * (boxH + gapY) };
      });
    }
  }

  const styleOf = (n) => {
    const st = STYLE[n.state] || STYLE.open;
    return { f: st.fill, s: n.stale ? ACCENT.stale : st.border, d: st.dash };
  };

  let svg = `<svg class="dag" xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}">`;
  svg += `<defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="${ACCENT.edge}"/></marker></defs>`;
  svg += waveHeaders;

  for (const n of visible) {
    const to = pos[n.id];
    for (const e of n.after) {
      if (!visSet.has(e.id)) continue;
      const fr = pos[e.id];
      const x1 = fr.x + boxW, y1 = fr.y + boxH / 2;
      const x2 = to.x, y2 = to.y + boxH / 2;
      const cx = (x1 + x2) / 2;
      const dash = e.type !== "requires-done" ? ' stroke-dasharray="5,3"' : '';
      svg += `<path class="edge-p" data-from="${esc(e.id)}" data-to="${esc(n.id)}" d="M${x1},${y1} C${cx},${y1} ${cx},${y2} ${x2},${y2}"${dash} marker-end="url(#arr)"/>`;
    }
  }

  for (const n of visible) {
    const p = pos[n.id];
    const st = styleOf(n);
    const shortTitle = n.title.length > 22 ? n.title.slice(0, 21) + "…" : n.title;
    const sub = [n.owner || "", n.area ? "area:" + n.area : "", n.resources.length ? "res:" + n.resources.join(",") : ""].filter(Boolean).join(" · ").slice(0, 28);
    svg += `<g class="node-g" data-id="${esc(n.id)}" data-state="${esc(n.state)}" data-col="${esc(n.col)}" transform="translate(${p.x},${p.y})"><title>${esc(n.id + " " + n.title + (n.stale ? " · " + n.stale : ""))}</title>`;
    if (n.kind === "gate") {
      const pts = `12,0 ${boxW - 12},0 ${boxW},${boxH / 2} ${boxW - 12},${boxH} 12,${boxH} 0,${boxH / 2}`;
      svg += `<polygon points="${pts}" fill="${st.f}" stroke="${st.s}" stroke-width="1.8"/>`;
    } else {
      svg += `<rect width="${boxW}" height="${boxH}" rx="8" fill="${st.f}" stroke="${st.s}" stroke-width="1.8"${st.d ? ` stroke-dasharray="${st.d}"` : ""}/>`;
    }
    svg += `<text x="14" y="20" font-size="11.5" font-weight="700" fill="#0f172a">${esc(n.id)} · ${esc(shortTitle)}</text>`;
    svg += `<text x="14" y="39" font-size="10.5" fill="${ACCENT.subtext}">${esc(sub || statusLabel(n)[0])}</text>`;
    if (n.stale) {
      svg += `<rect class="stale-tag" x="${boxW - 88}" y="-8" width="84" height="15" rx="7.5" fill="${ACCENT.stale_badge_fill}" stroke="${ACCENT.stale}"/>`;
      svg += `<text x="${boxW - 46}" y="3" font-size="9.5" font-weight="700" fill="${ACCENT.stale_badge_text}" text-anchor="middle">${esc(n.stale)}</text>`;
    }
    svg += `</g>`;
  }
  svg += `</svg>`;
  const wrap = document.getElementById("dagWrap");
  wrap.innerHTML = svg;
  const topBar = document.getElementById("dagTopScroll");
  topBar.firstElementChild.style.width = svgW + "px";
  topBar.onscroll = () => { wrap.scrollLeft = topBar.scrollLeft; };
  wrap.onscroll = () => { topBar.scrollLeft = wrap.scrollLeft; };
  wrap.querySelectorAll(".node-g").forEach(el => {
    el.addEventListener("click", () => selectNode(el.dataset.id));
  });
  applySelectionHighlight();
}
"""

_JS_FOCUS = r"""
function focusNode(id) {
  // Show the card in the tree table: clear filters, open its groups, select it, scroll to it.
  filterMode = "all";
  searchQuery = "";
  document.getElementById("searchBox").value = "";
  document.querySelectorAll("[data-filter]").forEach(b => b.classList.toggle("active", b.dataset.filter === "all"));
  let p = BY_ID[id]?.parent || "";
  while (p) { collapsedGroups.delete(p); p = BY_ID[p]?.parent || ""; }
  selectedId = id;
  renderTable();
  const row = document.querySelector(`tr.leaf[data-id="${CSS.escape(id)}"]`);
  if (row) {
    row.scrollIntoView({ block: "center" });
    row.classList.add("flash");
    setTimeout(() => row.classList.remove("flash"), 1200);
  }
}

document.getElementById("gHideDone").addEventListener("change", (e) => {
  document.getElementById("wbsChart").classList.toggle("g-showdone", !e.target.checked);
});
document.querySelectorAll("tr.g-leaf").forEach(tr => {
  tr.addEventListener("click", () => focusNode(tr.dataset.focus));
});
"""


def render_markdown(data: dict[str, Any], info: dict[str, Any]) -> str:
    meta = wbs.get_meta(data)
    raw_nodes = data.get("nodes") or []
    pmap = wbs.compute_parent_map(raw_nodes)
    nodes = wbs.tree_order(raw_nodes, pmap)
    by_id = {n["id"]: n for n in nodes}
    lids = set(info["leaf_ids"])
    ready_tasks_set = set(info["ready_tasks"])
    ready_gates_set = set(info["ready_gates"])
    qa = info["active_questions"]
    c = info["counts"]

    lines: list[str] = [
        f"# {meta.get('title') or 'WBS'}",
        "",
        "> 자동 생성 문서입니다. 손으로 고치지 말고 `wbs.json`을 `wbs.py`로 갱신한 뒤 다시 생성하세요.",
        "",
        f"- 갱신 시각: `{meta.get('updated_at') or meta.get('as_of') or wbs.now_iso()}`",
    ]
    if meta.get("goal"):
        lines.append(f"- 목표: {meta['goal']}")
    lines.append(
        f"- 전체 진척률(잎 기준): **{c['done']}/{info['active_total']} ({info['progress_pct']}%)** "
        f"(`wip` {c['wip']} · `open` {c['open']}[이 중 `ready` {len(ready_tasks_set)}] · "
        f"`waiting_gate` {c['waiting_gate']} · `blocked` {c['blocked']} · `failed` {c['failed']} · `cancelled` {c['cancelled']})"
    )
    plan_text, _plan_ok = _plan_summary(info)
    lines.append(f"- Wave 계획: {plan_text}")
    for v in info["plan"]["violations"]:
        lines.append(f"  - {v}")
    baseline = meta.get("baseline") or {}
    if baseline.get("branch") or baseline.get("commit"):
        lines.append(
            f"- 공통 기준선: `{baseline.get('branch') or '-'}` · `{baseline.get('commit') or '-'}`"
            + (f" ({baseline['notes']})" if baseline.get("notes") else "")
        )
    if info["critical_path"]:
        lines.append(
            f"- 잔여 크리티컬 패스 ({len(info['critical_path'])}단계): "
            f"`{' -> '.join(info['critical_path'][:12])}`"
            + (" ..." if len(info["critical_path"]) > 12 else "")
        )
    lines.append("")

    # Section 1: Question-driven HOTL Dashboard (only render rows for active questions!)
    gate_cell = ", ".join(f"`{x}`" for x in (info["waiting_gate"] + info["ready_gates"])) or "없음"
    stale_map = _stale_by_id(info)
    wip_cell = ", ".join(
        f"`{x}`" + (f"({_stale_text(stale_map[x])})" if x in stale_map else "") for x in info["wip"]
    ) or "없음"
    ready_items = []
    for x in info["ready_tasks"]:
        pipe = info["pipelined_ready"].get(x)
        ready_items.append(f"`{x}`(겹침:{','.join(pipe)})" if pipe else f"`{x}`")
    ready_cell = ", ".join(ready_items) or "없음"

    lines += [
        "## 1. 실시간 HOTL 대시보드",
        "",
        "| 구분 | 현재 상태 |",
        "| --- | --- |",
        f"| 진행 중 (`wip`) | {wip_cell} |",
        f"| 즉시 착수 가능 (`ready`) | {ready_cell} |",
    ]
    if stale_map:
        stale_cell = ", ".join(f"`{x}`({_stale_text(r)})" for x, r in stale_map.items())
        lines.append(f"| 정체 의심 (`wip`, `>= {info['stale_hours']:g}h`) | {stale_cell} |")
    if qa["Q5_trust"] or info["waiting_gate"] or info["ready_gates"]:
        lines.append(f"| 승인/결정 대기 (`waiting_gate` / `ready_gate`) | {gate_cell} |")
    if info["ready_waiting_resource"]:
        rw_cell = ", ".join(f"`{x['id']}`({', '.join(x['conflicts'])})" for x in info["ready_waiting_resource"])
        lines.append(f"| 배타 자원 점유 대기 | {rw_cell} |")
    if qa["Q4_star_waits"]:
        star_cell = ", ".join(
            f"`{s['id']}`({s['age_hours']:.1f}h, 대기자 {len(s['waiters'])})" for s in info["star_wait_warnings"]
        ) or "없음"
        lines.append(f"| 별 모양 대기 경보 (`>= {info['warn_hours']:g}h`) | {star_cell} |")
    if qa["Q3_areas"]:
        clash_cell = ", ".join(
            f"`{cl['a']}`↔`{cl['b']}`({','.join(cl['areas'])})" for cl in info["clashes"][:8]
        ) or "없음"
        if len(info["clashes"]) > 8:
            clash_cell += f" 외 {len(info['clashes']) - 8}쌍"
        lines.append(f"| 코드 영역 겹침 (`area` clash) | {clash_cell} |")
    if info["troubled"]:
        trouble_cell = ", ".join(f"`{t['id']}`[{t['status']}]" for t in info["troubled"])
        lines.append(f"| 차단/실패 (`blocked` / `failed`) | {trouble_cell} |")
    lines.append("")

    if meta.get("axis"):
        lines += ["### 기준 축", ""] + [f"- {a}" for a in meta["axis"]] + [""]
    if meta.get("unknowns"):
        lines += ["### 미확인 전제 (Unknowns)", ""] + [f"- {u}" for u in meta["unknowns"]] + [""]

    # Section 2: Mermaid DAG
    order = info["order"]
    if len(order) > 45:
        active_lids = [
            nid for nid in order
            if wbs.normalize_status(by_id[nid].get("status") or "open") not in wbs.FINISHED_STATUSES
        ]
        keep = set(active_lids)
        for nid in active_lids:
            for e in wbs.normalize_edges(by_id[nid]):
                if e["id"] in lids:
                    keep.add(e["id"])
        dag_ids = [nid for nid in order if nid in keep]
        dag_note = f"> 잎 노드가 {len(order)}개로 많아 활성 노드 및 직접 선행 {len(dag_ids)}개만 표시합니다. 전체 트리는 아래 표와 `WBS.html`을 참조하세요."
    else:
        dag_ids = list(order)
        dag_note = ""

    dag_set = set(dag_ids)
    has_dag_edges = any(
        e["id"] in dag_set for nid in dag_ids for e in wbs.normalize_edges(by_id[nid])
    )
    lines += ["## 2. 선결조건 DAG", ""]
    if dag_note:
        lines += [dag_note, ""]
    if dag_ids and (has_dag_edges or len(dag_ids) <= 20):
        lines += [
            "```mermaid",
            "flowchart TD",
            *_mermaid_classdefs(),
        ]
        grouped: dict[str, list[str]] = defaultdict(list)
        root_singles: list[str] = []
        for nid in dag_ids:
            grp = _top_group(nid, pmap)
            if grp:
                grouped[grp].append(nid)
            else:
                root_singles.append(nid)

        def emit_node(nid: str, indent: str) -> None:
            n = by_id[nid]
            st = wbs.normalize_status(n.get("status") or "open")
            if st == "open" and nid in ready_tasks_set:
                tag = "READY"
            elif st == "open" and nid in ready_gates_set:
                tag = "READY_GATE"
            elif st == "wip" and nid in stale_map:
                tag = "WIP STALE"
            else:
                tag = st.upper()
            label = _mermaid_node_label(nid, n["title"], tag)
            mid = _mermaid_id("N", nid)
            if n.get("kind") == "gate":
                lines.append(f'{indent}{mid}{{"{label}"}}')
            else:
                lines.append(f'{indent}{mid}["{label}"]')

        for grp, nids in grouped.items():
            sg_id = _mermaid_id("SG", grp)
            sg_title = _mermaid_clean(by_id[grp]["title"] if grp in by_id else grp)
            lines.append(f'    subgraph {sg_id}["{sg_title}"]')
            for nid in nids:
                emit_node(nid, "        ")
            lines.append("    end")
        for nid in root_singles:
            emit_node(nid, "    ")

        for nid in dag_ids:
            dst = _mermaid_id("N", nid)
            for e in wbs.normalize_edges(by_id[nid]):
                if e["id"] in dag_set:
                    src = _mermaid_id("N", e["id"])
                    if e["type"] != "requires-done":
                        lines.append(f"    {src} -->|{e['type']}| {dst}")
                    else:
                        lines.append(f"    {src} --> {dst}")

        for nid in dag_ids:
            st = wbs.normalize_status(by_id[nid].get("status") or "open")
            if st == "done":
                cls = "done"
            elif st in ("blocked", "failed"):
                cls = st
            elif st == "wip":
                cls = "active"
            elif st == "waiting_gate" or nid in ready_gates_set:
                cls = "gate"
            elif st == "cancelled":
                cls = "cancelled"
            elif nid in ready_tasks_set:
                cls = "ready"
            else:
                cls = "pending"
            lines.append(f"    class {_mermaid_id('N', nid)} {cls};")
        lines += ["```", ""]
    elif dag_ids:
        lines += [f"> 현재 활성 노드 {len(dag_ids)}개 사이에 열린 `after` 간선이 없어 Mermaid 그래프를 생략했습니다. 전체 목록은 아래 표와 `WBS.html`을 참조하세요.", ""]
    else:
        lines += ["(표시할 활성 노드가 없습니다.)", ""]

    # Wave layout of the remaining work
    plan = info["plan"]
    if plan["by_wave"] or plan["hold"] or plan["unplanned"]:
        lines += ["### Wave 배치 (남은 작업)", "", "| Wave | 카드 |", "| --- | --- |"]
        for wave, ids in plan["by_wave"].items():
            lines.append(f"| {_wave_title(wave, plan['current'])} | " + ", ".join(f"`{x}`" for x in ids) + " |")
        if plan["unplanned"]:
            lines.append("| 계획 미배정 | " + ", ".join(f"`{x}`" for x in plan["unplanned"]) + " |")
        if plan["hold"]:
            lines.append(
                f"| 보류: {_hold_label(data, info)} ({len(plan['hold'])}장) | "
                + ", ".join(f"`{x}`" for x in plan["hold"]) + " |"
            )
        lines.append("")

    # Section 3: staircase WBS (Gantt-like)
    lines += ["## 3. WBS 간트 (Wave 축)", ""] + _gantt_markdown(data, info) + [""]

    # Section 4: Dynamic-column Hierarchical WBS Table (omit completely empty optional columns!)
    has_people = any(n.get("owner") or n.get("verifier") or n.get("cross_verify") for n in nodes)
    has_ar = any(n.get("area") or n.get("exclusive_resources") or n.get("workspace") for n in nodes)
    has_tail = any(
        n.get("waits_on") or n.get("bundle_group") or n.get("approved_by") or n.get("commit")
        or n.get("evidence") or n.get("notes") or n.get("pr") or n.get("acceptance") or n.get("risk")
        for n in nodes
    )

    headers = ["코드", "작업명", "상태 / 진척", "선행 (`after`)"]
    if has_people:
        headers.append("담당 · 검증")
    if has_ar:
        headers.append("영역 / 자원")
    if has_tail:
        headers.append("상세 · 대기 · 증거")

    lines += [
        "## 4. WBS 계층 트리 및 상태",
        "",
        "| " + " | ".join(headers) + " |",
        "| " + " | ".join(["---"] * len(headers)) + " |",
    ]
    for n in nodes:
        nid = n["id"]
        depth = _node_depth(nid, pmap)
        indent = "&nbsp;&nbsp;" * depth
        is_grp = nid not in lids
        if is_grp:
            ru = info["group_rollup"].get(nid, {"done": 0, "total": 0, "wip": 0})
            row = [
                f"`{nid}`",
                f"{indent}**{_md_cell(n['title'])}**",
                f"**{ru['done']}/{ru['total']}** (wip {ru['wip']})",
                "-",
            ]
            if has_people:
                row.append(_md_cell(n.get("owner") or "-"))
            if has_ar:
                row.append("-")
            if has_tail:
                row.append(_md_cell(n.get("notes") or "-"))
        else:
            st = wbs.normalize_status(n.get("status") or "open")
            st_tag = "`ready`" if (st == "open" and nid in ready_tasks_set) else ("`ready_gate`" if (st == "open" and nid in ready_gates_set) else "")
            st_cell = f"`{st}`" + (f" ({st_tag})" if st_tag else "")
            dyn = " *(동적)*" if n.get("added_dynamically") else ""
            badges = []
            if n.get("queue"):
                badges.append(f"`[Q:{n['queue']}]`")
            if n.get("pr"):
                badges.append(f"`{n['pr']}`")
            b_str = (" " + " ".join(badges)) if badges else ""
            title_cell = f"{indent}{_md_cell(n['title'])}{b_str}{dyn}"
            elist = wbs.normalize_edges(n)
            after_cell = ", ".join(
                f"`{e['id']}`" + (f"({e['type']})" if e["type"] != "requires-done" else "")
                for e in elist
            ) or "-"
            row = [f"`{nid}`", title_cell, st_cell, after_cell]
            if has_people:
                owner = n.get("owner") or "-"
                ver = n.get("verifier") or ("미지정" if n.get("cross_verify") else "")
                row.append(_md_cell(f"{owner} / 검증:{ver}" if ver else owner))
            if has_ar:
                parts_ar = []
                if n.get("area"):
                    parts_ar.append(f"area:{n['area']}")
                if n.get("exclusive_resources"):
                    parts_ar.append("res:" + ",".join(n["exclusive_resources"]))
                if n.get("workspace"):
                    parts_ar.append(f"ws:{n['workspace']}")
                row.append(_md_cell(" · ".join(parts_ar) or "-"))
            if has_tail:
                tails = []
                if n.get("waits_on"):
                    w = n["waits_on"]
                    tails.append(f"**대기({w['kind']}):** {w['what']} ({w['since']}~)")
                if n.get("bundle_group"):
                    tails.append(f"묶음:{n['bundle_group']}")
                if n.get("approved_by"):
                    tails.append(f"승인:{n['approved_by']}")
                if n.get("commit"):
                    tails.append(f"`{n['commit']}`")
                evs = [str(x).strip() for x in (n.get("evidence") or []) if str(x).strip()]
                if evs:
                    tails.append("증거: " + "; ".join(evs[:2]))
                if n.get("acceptance") and not evs:
                    tails.append(f"기준: {n['acceptance']}")
                if n.get("notes"):
                    tails.append(str(n["notes"]))
                row.append(_md_cell(" / ".join(tails) or "-"))
        lines.append("| " + " | ".join(row) + " |")
    lines.append("")

    # Section 5: Optional conflict / resource / bundle details
    ex_res = meta.get("exclusive_resources") or {}
    all_res = list(ex_res.keys()) + sorted(
        {r.strip() for nid in order for r in (by_id[nid].get("exclusive_resources") or [])} - set(ex_res.keys())
    )
    if all_res or info["clashes"] or info["bundles"]:
        lines += ["## 5. 충돌 · 배타 자원 · 묶음 상세", ""]
        if all_res:
            lines += [
                "### 배타 공유 자원 (동시 `wip` 금지)",
                "",
                "| 자원 ID | 설명 | 현재 점유 | 사용 노드 |",
                "| --- | --- | --- | --- |",
            ]
            for r in all_res:
                holder = f"`{info['held_resources'][r]}`" if r in info["held_resources"] else "비어 있음"
                users = ", ".join(
                    f"`{nid}`" for nid in order
                    if r in [x.strip() for x in (by_id[nid].get("exclusive_resources") or [])]
                ) or "-"
                lines.append(f"| `{r}` | {_md_cell(ex_res.get(r, '-'))} | {holder} | {users} |")
            lines.append("")
        if info["clashes"]:
            lines += [
                "### 코드 영역 겹침 (`clash`)",
                "",
                "| 노드 A | 노드 B | 공유 영역 |",
                "| --- | --- | --- |",
            ]
            for cl in info["clashes"]:
                lines.append(f"| `{cl['a']}` | `{cl['b']}` | `{', '.join(cl['areas'])}` |")
            lines.append("")
        if info["bundles"]:
            lines += ["### 동시 병합 묶음 (`bundle_group`)", ""]
            for bg, nids in info["bundles"].items():
                lines.append(f"- `{bg}`: {', '.join(f'`{x}`' for x in nids)}")
            lines.append("")

    return "\n".join(lines)


def render_html(data: dict[str, Any], info: dict[str, Any], source_label: str = "wbs.json") -> str:
    """Render a zero-dependency, standalone offline interactive HOTL WBS+DAG dashboard."""
    meta = wbs.get_meta(data)
    raw_nodes = data.get("nodes") or []
    pmap = wbs.compute_parent_map(raw_nodes)
    nodes = wbs.tree_order(raw_nodes, pmap)
    lids = set(info["leaf_ids"])
    ready_tasks_set = set(info["ready_tasks"])
    ready_gates_set = set(info["ready_gates"])
    qa = info["active_questions"]
    c = info["counts"]

    has_people = any(n.get("owner") or n.get("verifier") or n.get("cross_verify") for n in nodes)
    has_ar = any(n.get("area") or n.get("exclusive_resources") or n.get("workspace") for n in nodes)
    has_tail = any(
        n.get("waits_on") or n.get("bundle_group") or n.get("approved_by") or n.get("commit")
        or n.get("evidence") or n.get("notes") or n.get("pr") or n.get("acceptance") or n.get("risk")
        for n in nodes
    )

    plan = info["plan"]
    stale_map = _stale_by_id(info)
    hold_set = set(plan["hold"])
    unplanned_set = set(plan["unplanned"])
    payload_nodes = []
    for idx, n in enumerate(nodes):
        nid = n["id"]
        is_grp = nid not in lids
        st = "" if is_grp else wbs.normalize_status(n.get("status") or "open")
        elist = wbs.normalize_edges(n) if not is_grp else []
        if is_grp:
            col = ""
        elif st in wbs.FINISHED_STATUSES:
            col = "done"
        elif nid in hold_set:
            col = "hold"
        elif nid in unplanned_set:
            col = "unplanned"
        else:
            col = "wave"
        stale_row = stale_map.get(nid)
        payload_nodes.append({
            "id": nid,
            "title": n.get("title", ""),
            "parent": pmap.get(nid) or "",
            "depth": _node_depth(nid, pmap),
            "isGroup": is_grp,
            "kind": n.get("kind") or ("group" if is_grp else "task"),
            "status": st,
            "ready": (not is_grp) and st == "open" and (nid in ready_tasks_set),
            "readyGate": (not is_grp) and st == "open" and (nid in ready_gates_set),
            "pipelined": info["pipelined_ready"].get(nid, []),
            "wave": plan["wave_of"].get(nid),
            "col": col,
            "state": "" if is_grp else _dag_state(
                st, n.get("kind") or "task", st == "open" and nid in ready_tasks_set, st == "open" and nid in ready_gates_set
            ),
            "order": idx,
            "rank": 6 if is_grp else _card_rank(st, nid, ready_tasks_set, ready_gates_set),
            "stale": None if stale_row is None else _stale_text(stale_row),
            "after": elist,
            "owner": n.get("owner") or "",
            "verifier": n.get("verifier") or "",
            "crossVerify": bool(n.get("cross_verify")),
            "area": n.get("area") or "",
            "queue": n.get("queue") or "",
            "pr": n.get("pr") or "",
            "server": n.get("server") or "",
            "branch": n.get("branch") or "",
            "workspace": n.get("workspace") or "",
            "resources": list(n.get("exclusive_resources") or []),
            "waitsOn": n.get("waits_on") or None,
            "bundleGroup": n.get("bundle_group") or "",
            "artifact": n.get("artifact") or "",
            "acceptance": n.get("acceptance") or "",
            "evidence": list(n.get("evidence") or []),
            "approvedBy": n.get("approved_by") or "",
            "commit": n.get("commit") or "",
            "notes": n.get("notes") or "",
            "risk": n.get("risk") or "",
            "dynamic": bool(n.get("added_dynamically")),
            "rollup": info["group_rollup"].get(nid) if is_grp else None,
        })

    payload = {
        "nodes": payload_nodes,
        "order": info["order"],
        "criticalPath": info["critical_path"],
        "starWaits": info["star_wait_warnings"],
        "clashes": info["clashes"],
        "troubled": info["troubled"],
        "waitingResource": info["ready_waiting_resource"],
        "cols": {"people": has_people, "ar": has_ar, "tail": has_tail},
        "style": {k: {"fill": v[0], "border": v[1], "label": v[2], "dash": v[3]} for k, v in STATUS_STYLE.items()},
        "accent": ACCENT,
        "ui": UI_TEXT,
        "plan": {
            "stored": plan["stored"],
            "current": plan["current"],
            "holdLabel": _hold_label(data, info),
        },
    }
    safe_json = _safe_json_for_script(payload)

    # Alert blocks (honors warn_hours via star_wait_warnings!)
    alert_items: list[str] = []
    for s in info["star_wait_warnings"]:
        via = f" ({_esc(s['via'])} 경유)" if s.get("via") else ""
        alert_items.append(
            f'<div class="alert warn"><b>별 모양 대기:</b> <code>{_esc(s["id"])}</code> '
            f'{s["age_hours"]:.1f}h{via} — 대기자 {len(s["waiters"])}개({_esc(", ".join(s["waiters"]))}) · '
            f'{_esc(s["kind"])}: {_esc(s["what"])}</div>'
        )
    for sid, row in stale_map.items():
        alert_items.append(
            f'<div class="alert warn"><b>정체 의심 wip:</b> <code>{_esc(sid)}</code> '
            f'{_esc(_stale_text(row))} · 담당 {_esc(row["owner"])}</div>'
        )
    for t in info["troubled"]:
        ds = ", ".join(t["downstream"]) if t["downstream"] else "없음"
        alert_items.append(
            f'<div class="alert err"><b>{_esc(t["status"].upper())}:</b> <code>{_esc(t["id"])}</code> '
            f'— 하위 영향: {_esc(ds)}</div>'
        )
    for rw in info["ready_waiting_resource"]:
        alert_items.append(
            f'<div class="alert warn"><b>배타 자원 점유 대기:</b> <code>{_esc(rw["id"])}</code> '
            f'— {_esc(", ".join(rw["conflicts"]))}</div>'
        )
    for mc in info["ready_mutual_conflicts"]:
        alert_items.append(
            f'<div class="alert warn"><b>배타 자원 동시 착수 주의:</b> <code>{_esc(mc["resource"])}</code> '
            f'({", ".join(_esc(x) for x in mc["nodes"])})</div>'
        )
    alerts_html = "".join(alert_items)

    # Question-driven KPI cards (only show Q3/Q4/Q5 KPIs when active!)
    kpi_cards = [
        f'<div class="kpi"><div class="lbl">전체 진척률 (잎 기준)</div><div class="val">{c["done"]}/{info["active_total"]} ({info["progress_pct"]}%)</div><div class="pbar"><span></span></div></div>',
        f'<div class="kpi"><div class="lbl">진행 중 (wip)</div><div class="val" style="color:var(--wip)">{c["wip"]}</div></div>',
        f'<div class="kpi"><div class="lbl">즉시 착수 가능 (ready)</div><div class="val" style="color:var(--ready)">{len(info["ready_tasks"])}</div></div>',
    ]
    if c["wip"] and info.get("stale_hours") is not None:
        stale_color = "var(--err)" if stale_map else "var(--done)"
        kpi_cards.append(
            f'<div class="kpi"><div class="lbl">정체 의심 (wip &ge;{info["stale_hours"]:g}h)</div>'
            f'<div class="val" style="color:{stale_color}">{len(stale_map)}/{c["wip"]}</div></div>'
        )
    if qa["Q5_trust"] or info["waiting_gate"] or info["ready_gates"]:
        kpi_cards.append(
            f'<div class="kpi"><div class="lbl">승인/결정 대기</div><div class="val" style="color:var(--gate)">{len(info["waiting_gate"]) + len(info["ready_gates"])}</div></div>'
        )
    if qa["Q4_star_waits"]:
        kpi_cards.append(
            f'<div class="kpi"><div class="lbl">별 모양 대기 (&ge;{info["warn_hours"]:g}h)</div><div class="val" style="color:var(--warn)">{len(info["star_wait_warnings"])}</div></div>'
        )
    if qa["Q3_areas"]:
        kpi_cards.append(
            f'<div class="kpi"><div class="lbl">코드 영역 겹침 (clash)</div><div class="val" style="color:var(--err)">{len(info["clashes"])}</div></div>'
        )

    axis_html = ""
    if meta.get("axis") or meta.get("unknowns"):
        lists = "".join(
            f'<div><h3>{title}</h3><ul>' + "".join(f"<li>{_esc(x)}</li>" for x in items) + "</ul></div>"
            for title, items in (("기준 축", meta.get("axis") or []), ("미확인 전제", meta.get("unknowns") or []))
            if items
        )
        axis_html = f'<section class="meta-box mb-grid" id="metaBox">{lists}</section>'

    baseline = meta.get("baseline") or {}
    base_chip = ""
    if baseline.get("branch") or baseline.get("commit"):
        base_chip = (
            f'<span class="chip-meta">기준선: <code>{_esc(baseline.get("branch") or "-")}</code> '
            f'<code>{_esc(baseline.get("commit") or "-")}</code></span>'
        )
    cp_chip = ""
    if info["critical_path"]:
        cp_text = " → ".join(info["critical_path"][:8]) + (" …" if len(info["critical_path"]) > 8 else "")
        cp_chip = f'<span class="chip-meta">잔여 크리티컬 패스({len(info["critical_path"])}): <code>{_esc(cp_text)}</code></span>'

    th_cells = ["<th>코드</th>", "<th>작업명</th>", "<th>상태 / 진척</th>", "<th>선행 (after)</th>"]
    if has_people:
        th_cells.append("<th>담당 · 검증</th>")
    if has_ar:
        th_cells.append("<th>영역 · 자원</th>")
    if has_tail:
        th_cells.append("<th>상세 · 대기 · 증거</th>")

    wave_box = _wave_box_html(info)
    gantt_html = _gantt_html(data, info)
    default_active_only = "true" if len(info["order"]) > 36 else "false"
    title_esc = _esc(meta.get("title") or "DAG Manager WBS")
    goal_esc = _esc(meta.get("goal") or "")
    updated_esc = _esc(meta.get("updated_at") or meta.get("as_of") or wbs.now_iso())

    return f"""<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title_esc}</title>
<style>
:root {{
  --bg: #f8fafc; --card: #ffffff; --ink: #0f172a; --muted: #475569; --line: #e2e8f0;
  {_ROOT_STATUS_VARS}
}}
* {{ box-sizing: border-box; }}
body {{ margin: 0; font-family: -apple-system, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif; background: var(--bg); color: var(--ink); line-height: 1.45; }}
.wrap {{ max-width: 1480px; margin: 0 auto; padding: 20px 18px 40px; }}
header {{ display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 14px; }}
h1 {{ margin: 0; font-size: 22px; }}
.sub {{ color: var(--muted); font-size: 13px; margin-top: 4px; }}
.chips {{ display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }}
.chip-meta {{ font-size: 12px; background: #eef2f7; border: 1px solid var(--line); border-radius: 6px; padding: 3px 8px; color: #334155; }}
.kpis {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-bottom: 14px; }}
.kpi {{ background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 12px 14px; }}
.kpi .lbl {{ font-size: 12px; color: var(--muted); }}
.kpi .val {{ font-size: 22px; font-weight: 700; margin-top: 2px; }}
.pbar {{ height: 7px; background: #e2e8f0; border-radius: 99px; overflow: hidden; margin-top: 8px; }}
.pbar > span {{ display: block; height: 100%; background: {_fill_accent('@border_done@')}; width: {info['progress_pct']}%; }}
.alerts {{ display: flex; flex-direction: column; gap: 6px; margin-bottom: 14px; }}
.alert {{ padding: 8px 12px; border-radius: 8px; font-size: 13px; border: 1px solid transparent; }}
.alert.warn {{ background: var(--warn-bg); border-color: #eab308; color: #713f12; }}
.alert.err {{ background: var(--err-bg); border-color: #f87171; color: var(--err); }}
.meta-box {{ background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 10px 14px; font-size: 12.5px; color: #334155; margin-bottom: 14px; display: flex; flex-direction: column; gap: 4px; }}
.panel {{ background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 14px; margin-bottom: 14px; }}
.panel-head {{ display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 10px; }}
.panel-head h2 {{ margin: 0; font-size: 16px; }}
.controls {{ display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }}
.btn {{ border: 1px solid var(--line); background: #fff; color: var(--ink); border-radius: 7px; padding: 5px 10px; font-size: 12.5px; cursor: pointer; }}
.btn:hover {{ background: #f1f5f9; }}
.btn.active {{ background: #1e3a5f; color: #fff; border-color: #1e3a5f; }}
input.search {{ border: 1px solid var(--line); border-radius: 7px; padding: 5px 10px; font-size: 12.5px; min-width: 190px; }}
.dag-wrap {{ overflow-x: auto; border: 1px solid #eef2f6; border-radius: 8px; background: #fbfdff; min-height: 150px; }}
svg.dag {{ display: block; }}
.node-g {{ cursor: pointer; transition: opacity .15s; }}
.node-g.dim {{ opacity: 0.22; }}
.node-g.sel rect, .node-g.sel polygon {{ stroke: #0f172a !important; stroke-width: 3px !important; }}
.node-g.up rect, .node-g.up polygon {{ stroke: #d97706 !important; stroke-width: 2.6px !important; }}
.node-g.down rect, .node-g.down polygon {{ stroke: #0284c7 !important; stroke-width: 2.6px !important; }}
.edge-p {{ fill: none; stroke: #94a3b8; stroke-width: 1.5; transition: opacity .15s; }}
.edge-p.dim {{ opacity: 0.14; }}
.edge-p.up {{ stroke: #d97706; stroke-width: 2.3; }}
.edge-p.down {{ stroke: #0284c7; stroke-width: 2.3; }}
.inspector {{ margin-top: 10px; padding: 10px 12px; border: 1px solid #cbd5e1; border-radius: 8px; background: #f8fafc; font-size: 13px; display: none; }}
.inspector.show {{ display: block; }}
.table-wrap {{ overflow-x: auto; }}
table {{ width: 100%; border-collapse: collapse; font-size: 13px; min-width: 560px; }}
th {{ text-align: left; padding: 8px; border-bottom: 2px solid #cbd5e1; background: #f8fafc; font-size: 12px; color: #334155; position: sticky; top: 0; }}
td {{ padding: 7px 8px; border-bottom: 1px solid #eef2f6; vertical-align: top; }}
tr.grp td {{ background: #f1f5f9; font-weight: 700; cursor: pointer; }}
tr.leaf {{ cursor: pointer; }}
tr.leaf:hover td {{ background: #f8fafc; }}
tr.leaf.sel td {{ background: #eef4ff; }}
tr.leaf.up td {{ background: #fffbeb; }}
tr.leaf.down td {{ background: #f0f9ff; }}
tr.hidden {{ display: none; }}
.badge {{ display: inline-block; font-size: 11px; font-weight: 700; border-radius: 99px; padding: 1px 7px; white-space: nowrap; }}
.b-done {{ background: var(--done-bg); color: var(--done); }}
.b-wip {{ background: var(--wip-bg); color: var(--wip); }}
.b-open {{ background: #f1f5f9; color: #475569; }}
.b-ready {{ background: var(--ready-bg); color: var(--ready); border: 1px dashed var(--ready); }}
.b-waiting_gate {{ background: var(--gate-bg); color: var(--gate); }}
.b-blocked {{ background: var(--warn-bg); color: var(--warn); }}
.b-failed {{ background: var(--err-bg); color: var(--err); }}
.b-cancelled {{ background: #f8fafc; color: #94a3b8; text-decoration: line-through; }}
.tag {{ display: inline-block; font-size: 11px; background: #eef2f7; color: #334155; border-radius: 4px; padding: 0 5px; margin-right: 4px; }}
.tag.clash {{ background: var(--err-bg); color: var(--err); }}
code {{ font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }}
.legend {{ font-size: 12px; color: var(--muted); display: flex; flex-wrap: wrap; gap: 10px; }}
{_fill_accent(_EXTRA_CSS)}
@media (max-width: 640px) {{
  .wrap {{ padding: 12px 10px 28px; }}
  h1 {{ font-size: 18px; }}
  .kpi .val {{ font-size: 18px; }}
}}
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div>
      <h1>{title_esc}</h1>
      <div class="sub">{goal_esc + " · " if goal_esc else ""}갱신 {updated_esc} · 정본 <code>{_esc(source_label)}</code></div>
      <div class="chips">{base_chip}{cp_chip}</div>
    </div>
  </header>

  <section class="kpis" id="kpis">{''.join(kpi_cards)}</section>

  <details class="panel" id="dagPanel" open>
    <summary><h2>선결조건 DAG (노드 클릭 시 선행·후속 체인 강조)</h2></summary>
    {wave_box}
    <div class="controls dag-controls">
      <button class="btn" id="btnDagScope" type="button"></button>
      <button class="btn" id="btnClearSel" type="button">선택 해제</button>
    </div>
    <div class="legend" style="margin-bottom:8px">
{_legend_html()}
    </div>
    <div class="dag-topscroll" id="dagTopScroll"><div></div></div>
    <div class="dag-wrap" id="dagWrap"></div>
    <div class="inspector" id="inspector"></div>
  </details>

  {gantt_html}

  <section class="panel" id="wbsTree">
    <div class="panel-head">
      <h2>WBS 계층 트리</h2>
      <div class="controls">
        <input class="search" id="searchBox" type="search" placeholder="코드·제목·담당·영역 검색">
        <button class="btn active" data-filter="all" type="button">전체</button>
        <button class="btn" data-filter="ready" type="button">즉시 가능</button>
        <button class="btn" data-filter="wip" type="button">진행 중</button>
        <button class="btn" data-filter="gate" type="button">게이트/대기</button>
        <button class="btn" data-filter="trouble" type="button">차단/실패</button>
        <button class="btn" data-filter="done" type="button">완료</button>
      </div>
    </div>
    <div class="table-wrap">
      <table>
        <thead><tr>{''.join(th_cells)}</tr></thead>
        <tbody id="wbsBody"></tbody>
      </table>
    </div>
  </section>

  {axis_html}
  {f'<section class="alerts" id="alerts">{alerts_html}</section>' if alerts_html else ''}
</div>

<script>
const DATA = {safe_json};
const BY_ID = Object.fromEntries(DATA.nodes.map(n => [n.id, n]));
const LEAVES = DATA.nodes.filter(n => !n.isGroup);
const UP = {{}}, DOWN = {{}};
for (const n of LEAVES) {{ UP[n.id] = []; DOWN[n.id] = []; }}
for (const n of LEAVES) {{
  for (const e of n.after) {{
    if (BY_ID[e.id]) {{
      UP[n.id].push(e.id);
      if (DOWN[e.id]) DOWN[e.id].push(n.id);
    }}
  }}
}}
const CLASH_BY = {{}};
for (const c of DATA.clashes) {{
  (CLASH_BY[c.a] ||= []).push(c.b + "(" + c.areas.join(",") + ")");
  (CLASH_BY[c.b] ||= []).push(c.a + "(" + c.areas.join(",") + ")");
}}

let selectedId = null;
let filterMode = "all";
let searchQuery = "";
let dagActiveOnly = {default_active_only};
const collapsedGroups = new Set();

function collectReach(start, adj) {{
  const res = new Set();
  const stack = [...(adj[start] || [])];
  while (stack.length) {{
    const u = stack.pop();
    if (res.has(u)) continue;
    res.add(u);
    for (const v of (adj[u] || [])) stack.push(v);
  }}
  return res;
}}

function esc(s) {{
  return String(s ?? "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
}}

function statusLabel(n) {{
  if (n.ready) return [DATA.style.ready.label, 'b-ready'];
  if (n.readyGate) return [DATA.style.ready_gate.label, 'b-waiting_gate'];
  const st = DATA.style[n.status];
  return st ? [st.label, 'b-' + n.status] : [n.status, 'b-open'];
}}

{_JS_RENDER_DAG}
function leafMatches(n) {{
  let matchFilter = true;
  if (filterMode === "ready") matchFilter = n.ready;
  else if (filterMode === "wip") matchFilter = n.status === "wip";
  else if (filterMode === "gate") matchFilter = n.status === "waiting_gate" || n.readyGate || n.kind === "gate" || !!n.waitsOn;
  else if (filterMode === "trouble") matchFilter = n.status === "blocked" || n.status === "failed";
  else if (filterMode === "done") matchFilter = n.status === "done";
  const q = searchQuery.trim().toLowerCase();
  if (!q) return matchFilter;
  const hay = [n.id, n.title, n.owner, n.verifier, n.area, n.workspace, n.resources.join(" "), n.notes, n.pr].join(" ").toLowerCase();
  return matchFilter && hay.includes(q);
}}

function renderTable() {{
  const tbody = document.getElementById("wbsBody");
  const filtering = filterMode !== "all" || searchQuery.trim() !== "";
  const matchedLeaves = new Set(LEAVES.filter(leafMatches).map(n => n.id));
  const visibleGroups = new Set();
  if (filtering) {{
    for (const nid of matchedLeaves) {{
      let p = BY_ID[nid]?.parent || "";
      while (p) {{ visibleGroups.add(p); p = BY_ID[p]?.parent || ""; }}
    }}
  }}

  const rows = [];
  for (const n of DATA.nodes) {{
    let hiddenByParent = false;
    let curP = n.parent;
    while (curP) {{
      if (collapsedGroups.has(curP)) {{ hiddenByParent = true; break; }}
      curP = BY_ID[curP]?.parent || "";
    }}

    if (n.isGroup) {{
      const ru = n.rollup || {{ done: 0, total: 0, wip: 0 }};
      const caret = collapsedGroups.has(n.id) ? "▸" : "▾";
      const hideGrp = hiddenByParent || (filtering && !visibleGroups.has(n.id));
      let cells = `<td><code>${{esc(n.id)}}</code></td><td style="padding-left:${{8 + n.depth * 16}}px">${{caret}} ${{esc(n.title)}}</td><td><b>${{ru.done}}/${{ru.total}}</b> (wip ${{ru.wip}})</td><td>-</td>`;
      if (DATA.cols.people) cells += `<td>${{esc(n.owner || "-")}}</td>`;
      if (DATA.cols.ar) cells += `<td>-</td>`;
      if (DATA.cols.tail) cells += `<td>${{esc(n.notes || "-")}}</td>`;
      rows.push(`<tr class="grp${{hideGrp ? " hidden" : ""}}" data-group="${{esc(n.id)}}">${{cells}}</tr>`);
      continue;
    }}

    const hide = hiddenByParent || !matchedLeaves.has(n.id);
    const [lbl, bcls] = statusLabel(n);
    const afterTxt = n.after.map(e => e.type !== "requires-done" ? `${{e.id}}(${{e.type}})` : e.id).join(", ") || "-";
    const badges = [n.queue ? `<span class="tag">Q:${{esc(n.queue)}}</span>` : "", n.pr ? `<span class="tag">${{esc(n.pr)}}</span>` : ""].filter(Boolean).join(" ");
    let cells = `<td><code>${{esc(n.id)}}</code></td><td style="padding-left:${{8 + n.depth * 16}}px">${{esc(n.title)}}${{badges ? " " + badges : ""}}</td><td><span class="badge ${{bcls}}">${{lbl}}</span>${{n.stale ? ` <span class="b-stale">${{esc(n.stale)}}</span>` : ""}}</td><td><code>${{esc(afterTxt)}}</code></td>`;
    if (DATA.cols.people) {{
      cells += `<td>${{esc(n.owner || "-")}}${{n.verifier ? " / " + esc(n.verifier) : ""}}</td>`;
    }}
    if (DATA.cols.ar) {{
      const ar = [n.area ? `<span class="tag">area:${{esc(n.area)}}</span>` : "", ...n.resources.map(r => `<span class="tag">res:${{esc(r)}}</span>`), ...(CLASH_BY[n.id] ? [`<span class="tag clash">겹침:${{esc(CLASH_BY[n.id].slice(0,2).join(", "))}}</span>`] : [])].filter(Boolean).join(" ") || "-";
      cells += `<td>${{ar}}</td>`;
    }}
    if (DATA.cols.tail) {{
      const tails = [];
      if (n.waitsOn) tails.push(`<b>대기(${{esc(n.waitsOn.kind)}}):</b> ${{esc(n.waitsOn.what)}}`);
      if (n.bundleGroup) tails.push(`묶음:${{esc(n.bundleGroup)}}`);
      if (n.commit) tails.push(`<code>${{esc(n.commit)}}</code>`);
      if (n.evidence.length) tails.push(esc(n.evidence.slice(0,2).join("; ")));
      else if (n.acceptance) tails.push("기준: " + esc(n.acceptance));
      if (n.notes) tails.push(esc(n.notes));
      cells += `<td>${{tails.join(" · ") || "-"}}</td>`;
    }}
    rows.push(`<tr class="leaf${{hide ? " hidden" : ""}}" data-id="${{esc(n.id)}}">${{cells}}</tr>`);
  }}
  tbody.innerHTML = rows.join("");
  tbody.querySelectorAll("tr.grp").forEach(tr => {{
    tr.addEventListener("click", () => {{
      const g = tr.dataset.group;
      if (collapsedGroups.has(g)) collapsedGroups.delete(g); else collapsedGroups.add(g);
      renderTable();
    }});
  }});
  tbody.querySelectorAll("tr.leaf").forEach(tr => {{
    tr.addEventListener("click", () => selectNode(tr.dataset.id));
  }});
  applySelectionHighlight();
}}

function selectNode(id) {{
  selectedId = (selectedId === id) ? null : id;
  applySelectionHighlight();
}}

function applySelectionHighlight() {{
  const insp = document.getElementById("inspector");
  const ups = selectedId ? collectReach(selectedId, UP) : new Set();
  const downs = selectedId ? collectReach(selectedId, DOWN) : new Set();

  document.querySelectorAll(".node-g").forEach(el => {{
    const id = el.dataset.id;
    el.classList.remove("sel", "up", "down", "dim");
    if (!selectedId) return;
    if (id === selectedId) el.classList.add("sel");
    else if (ups.has(id)) el.classList.add("up");
    else if (downs.has(id)) el.classList.add("down");
    else el.classList.add("dim");
  }});
  document.querySelectorAll(".edge-p").forEach(el => {{
    const fr = el.dataset.from, to = el.dataset.to;
    el.classList.remove("up", "down", "dim");
    if (!selectedId) return;
    const isUp = (to === selectedId || ups.has(to)) && (ups.has(fr) || fr === selectedId);
    const isDown = (fr === selectedId || downs.has(fr)) && (downs.has(to) || to === selectedId);
    if (isUp) el.classList.add("up");
    else if (isDown) el.classList.add("down");
    else el.classList.add("dim");
  }});
  document.querySelectorAll("tr.leaf").forEach(tr => {{
    const id = tr.dataset.id;
    tr.classList.remove("sel", "up", "down");
    if (!selectedId) return;
    if (id === selectedId) tr.classList.add("sel");
    else if (ups.has(id)) tr.classList.add("up");
    else if (downs.has(id)) tr.classList.add("down");
  }});

  if (!selectedId || !BY_ID[selectedId]) {{
    insp.classList.remove("show");
    insp.innerHTML = "";
    return;
  }}
  const n = BY_ID[selectedId];
  const [lbl, bcls] = statusLabel(n);
  const metaParts = [
    n.owner ? `담당: <b>${{esc(n.owner)}}</b>` : "",
    n.verifier ? `검증자: <b>${{esc(n.verifier)}}</b>` : "",
    n.area ? `영역: <code>${{esc(n.area)}}</code>` : "",
    n.resources.length ? `배타 자원: <code>${{esc(n.resources.join(", "))}}</code>` : "",
    n.workspace ? `워크스페이스: <code>${{esc(n.workspace)}}</code>` : "",
    n.branch ? `브랜치: <code>${{esc(n.branch)}}</code>` : "",
    n.pr ? `PR: <code>${{esc(n.pr)}}</code>` : "",
    n.server ? `서버: <code>${{esc(n.server)}}</code>` : "",
    n.bundleGroup ? `묶음: <code>${{esc(n.bundleGroup)}}</code>` : "",
  ].filter(Boolean);
  insp.classList.add("show");
  insp.innerHTML = `
    <div><b><code>${{esc(n.id)}}</code> ${{esc(n.title)}}</b> <span class="badge ${{bcls}}">${{lbl}}</span></div>
    ${{metaParts.length ? `<div style="margin-top:6px;color:#334155">${{metaParts.join(" · ")}}</div>` : ""}}
    <div style="margin-top:4px;color:#334155">선행 체인(${{ups.size}}): <code>${{esc([...ups].join(", ") || "없음")}}</code> · 후속 체인(${{downs.size}}): <code>${{esc([...downs].join(", ") || "없음")}}</code></div>
    ${{n.waitsOn ? `<div style="margin-top:4px;color:#9a3412"><b>대기(${{esc(n.waitsOn.kind)}}):</b> ${{esc(n.waitsOn.what)}} (${{esc(n.waitsOn.since)}}~)</div>` : ""}}
    ${{CLASH_BY[n.id] ? `<div style="margin-top:4px;color:#991b1b"><b>코드 영역 겹침:</b> ${{esc(CLASH_BY[n.id].join(", "))}}</div>` : ""}}
    ${{n.acceptance ? `<div style="margin-top:4px"><b>완료 기준:</b> ${{esc(n.acceptance)}}</div>` : ""}}
    ${{n.evidence.length ? `<div style="margin-top:4px"><b>증거:</b> ${{esc(n.evidence.join(" | "))}}</div>` : ""}}
    ${{n.risk ? `<div style="margin-top:4px;color:#854d0e"><b>위험:</b> ${{esc(n.risk)}}</div>` : ""}}
    ${{n.notes ? `<div style="margin-top:4px;color:#475569"><b>비고:</b> ${{esc(n.notes)}}</div>` : ""}}
  `;
}}

document.getElementById("btnDagScope").addEventListener("click", () => {{ dagActiveOnly = !dagActiveOnly; renderDag(); }});
document.getElementById("btnClearSel").addEventListener("click", () => {{ selectedId = null; applySelectionHighlight(); }});
document.getElementById("searchBox").addEventListener("input", (e) => {{ searchQuery = e.target.value; renderTable(); }});
document.querySelectorAll("[data-filter]").forEach(btn => {{
  btn.addEventListener("click", () => {{
    document.querySelectorAll("[data-filter]").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    filterMode = btn.dataset.filter;
    renderTable();
  }});
}});

renderDag();
renderTable();
{_JS_FOCUS}
</script>
</body>
</html>
"""
