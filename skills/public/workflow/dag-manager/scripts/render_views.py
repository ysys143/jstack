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
    "waiting_gate": ("#fff6e6", "#b86214", "승인 대기", ""),
    "blocked": ("#fef9c3", "#ca8a04", "막힘", ""),
    "failed": ("#fef2f2", "#dc2626", "실패", ""),
    "cancelled": ("#f8fafc", "#94a3b8", "취소", "4,4"),
}

# Accents that are not a status: current-wave column, held work, selection.
ACCENT: dict[str, str] = {
    "current_fill": "#eff6ff",
    "current_group_fill": "#dbeafe",
    "current_text": "#1d4ed8",
    "current_header": "#2454a3",
    "selected": "#4f46e5",
    "selected_fill": "#eef2ff",
    "header_from": "#102b2a",
    "header_to": "#17453a",
    "header_mark": "#a8e5ba",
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
    "stale_badge_fill": "#fee2e2",
    "stale_badge_text": "#991b1b",
}

# Every static label of the views. `{k}` wave number, `{n}` count, `{h}` idle hours, `{label}` hold kind.
UI_TEXT: dict[str, str] = {
    "wave_ok": "현재 Wave {k} · 불변식 통과",
    "wave_bad": "현재 Wave {k} · 불변식 위반 {n}건:",
    "wave_none": "계획 미저장 · 화면용 배치(폭 {w})",
    "dag_wbs_col": "WBS",
    "dag_done_col": "완료된 선행",
    "dag_wave": "Wave {k}",
    "dag_wave_current": "Wave {k} · 현재",
    "dag_wave_past": "Wave {k} (지남)",
    "dag_wave_after": "이후",
    "dag_scope_active": "DAG: 활성 노드만 (전체 보기)",
    "dag_scope_all": "DAG: 전체 보기 (활성만 보기)",
    "dag_hint": "카드를 누르면 앞 줄기는 주황, 뒤 줄기는 파랑",
    "dag_hint_keys": "화살표 키로 열·레인 이동",
    "dag_legend_open": "남은 선행",
    "dag_legend_block": "멈춘 일이 막는 일",
    "dag_count_ready": "즉시 {n}",
    "dag_count_wip": "진행 {n}",
    "dag_count_stuck": "막힘 {n}",
    "dag_count_hold": "보류 {n}",
    "dag_count_waiting": "대기 {n}",
    "dag_lane_all_done": "전체 완료 {n}",
    "dag_lane_loose": "그룹 없는 작업",
    "dag_wave_before": "Wave {k} 전",
    "dag_standalone": "단독 완료 {n}",
    "dag_indirect": "간접 선행 {n}",
    "state_done": "✓ 끝난 일이에요",
    "state_failed": "✕ 실패했어요",
    "state_blocked": "⏸ 막혀 있어요",
    "state_decision": "⏸ 결정을 기다려요",
    "state_schedule": "⏸ 일정을 기다려요",
    "state_code": "⏸ 다른 코드가 반영되길 기다려요",
    "state_hold": "⏸ 일부러 멈춰 두었어요",
    "state_wip": "● 진행 중이에요",
    "state_ready": "▶ 지금 시작할 수 있어요",
    "state_ready_gate": "◆ 승인을 올릴 수 있어요",
    "state_waits": "앞선 일 {n}개가 끝나야 시작할 수 있어요",
    "state_idle": "대기 중이에요",
    "detail_close": "닫기",
    "detail_waits_for": "기다리는 것",
    "detail_open_before": "앞선 일",
    "detail_frees": "끝내면 바로 시작할 수 있는 일",
    "detail_from": "앞에서 오는 일",
    "detail_to": "뒤로 이어지는 일",
    "detail_none": "없음",
    "detail_only_this": "이것만 남음",
    "detail_acceptance": "완료 기준",
    "detail_notes": "메모",
    "detail_decisions": "결정",
    "decisions_title": "결정 기록",
    "dec_col_id": "번호",
    "dec_col_at": "시각",
    "dec_col_q": "질문",
    "dec_col_pick": "선택",
    "dec_col_aff": "영향 카드",
    "dec_withdrawn": "철회",
    "dec_supersedes": "{id} 대체",
    "dec_superseded": "대체됨: {id}",
    "detail_evidence": "증거",
    "detail_risk": "위험",
    "detail_learn": "이해",
    "learn_title": "이해 확인",
    "learn_unchecked": "미확인",
    "learn_recheck": "재확인 대상",
    "learn_confirmed": "확인",
    "learn_skipped": "건너뜀",
    "learn_all_done": "확인할 카드가 없어요",
    "learn_right": "맞음",
    "learn_wrong": "틀림",
    "learn_what": "무엇을",
    "learn_why": "왜",
    "learn_else": "언제 다르게",
    "learn_said": "원래 말",
    "learn_again": "재확인",
    "learn_fix": "재설명",
    "detail_facts": "정보",
    "fact_verifier": "검증자",
    "fact_pr": "PR",
    "fact_branch": "브랜치",
    "fact_workspace": "작업 공간",
    "fact_resources": "배타 자원",
    "fact_area": "영역",
    "fact_artifact": "산출물",
    "fact_commit": "커밋",
    "fact_approved": "승인",
    "kind_verify": "검증",
    "kind_gate": "게이트",
    "kind_merge": "병합",
    "kind_decision": "결정",
    "wait_decision": "결정 대기",
    "wait_schedule": "일정 대기",
    "wait_code": "코드 반영 대기",
    "wait_stuck": "막힘",
    "wait_hold": "보류",
    "wait_days": "{n}일째",
    "wait_today": "오늘부터",
    "kpi_failed": "실패",
    "queue_title": "지금 착수할 일",
    "queue_empty": "지금 바로 시작할 수 있는 일이 없어요",
    "queue_current": "현재 Wave",
    "queue_gate": "◆ 승인 올리기",
    "queue_overlap": "앞 일과 겹쳐 착수",
    "queue_clash": "같이 하면 자원 겹침: {r}",
    "queue_chain": "뒤 사슬 {n}",
    "queue_unblock": "먼저 풀어야 할 막힘",
    "queue_next": "풀리면 → {ids}",
    "queue_held": "→ {id} 남은 조건: {what}",
    "queue_res": "{r}({by} 사용 중)",
    "stale_tag": "정체 {h}h",
    "kpi_progress": "전체 진척률 (잎 기준)",
    "kpi_ready": "즉시 착수 가능",
    "kpi_wip": "진행 중",
    "kpi_stale": "정체 의심",
    "kpi_clash": "영역 겹침",
    "kpi_gate": "승인 대기",
    "kpi_blocked": "막힌 일",
    "kpi_star": "별 모양 대기",
    "kpi_decision": "결정",
    "kpi_schedule": "일정",
    "kpi_code": "코드 반영",
    "kpi_stuck": "막힘",
    "kpi_hold": "보류",
    "stale_unknown": "활동 시각 없음",
    "gantt_title": "WBS",
    "gantt_done": "완료",
    "gantt_wave": "W{k}",
    "gantt_wave_current": "W{k} · 현재",
    "gantt_hold": "Wave 미배정",
    "gantt_hide_done": "완료 항목 숨기기",
    "hero_title": "WBS 진행 보드",
    "hero_snapshot": "계획 기준",
    "nav_label": "보기",
    "nav_board": "진행 보드",
    "nav_dag": "DAG·상세",
}
GANTT_FIXED_HEAD = ("WBS", "항목", "담당", "상태 · 진척")
# Why a `blocked` card waits. `hold` wins; otherwise `waits_on.kind` picks the reason, and no record means "stuck".
# Order is the display order of the KPI cards and the lane-head counts.
WAIT_REASON_OF_KIND: dict[str, str] = {
    "decision": "decision", "bundle": "decision", "schedule": "schedule", "embargo": "schedule", "code": "code",
}
WAIT_REASON_ORDER = ("decision", "schedule", "code", "stuck", "hold")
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


def _dag_state(st: str, kind: str, is_ready: bool, is_ready_gate: bool) -> str:
    """Colour key of a DAG card (a gate-kind card uses the gate colours even while `open`)."""
    if st in ("done", "failed", "blocked", "wip"):
        return st
    if st == "waiting_gate" or is_ready_gate or kind == "gate":
        return "waiting_gate"
    if is_ready:
        return "ready"
    return st if st == "cancelled" else "open"


def _wait_reason(node: dict[str, Any]) -> str:
    """Why a `blocked` card waits (`wait_<reason>` label): held on purpose, a decision, a schedule, code, or unrecorded."""
    if node.get("hold"):
        return "hold"
    return WAIT_REASON_OF_KIND.get((node.get("waits_on") or {}).get("kind") or "", "stuck")


def _blocked_by_reason(by_id: dict[str, dict[str, Any]], info: dict[str, Any]) -> dict[str, list[str]]:
    """Blocked leaves grouped by wait reason, in `WAIT_REASON_ORDER`, reasons with no card left out."""
    groups: dict[str, list[str]] = {r: [] for r in WAIT_REASON_ORDER}
    for t in info["troubled"]:
        if t["status"] == "blocked":
            groups[_wait_reason(by_id[t["id"]])].append(t["id"])
    return {r: ids for r, ids in groups.items() if ids}


def _wait_age(days: int | None) -> str:
    """How long a card has waited on its `waits_on`, in whole KST days: "6일째", or "오늘부터" (W3)."""
    if days is None:
        return ""
    return _t("wait_today") if days == 0 else _t("wait_days", n=days)


def _status_word(node: dict[str, Any], status: str, ready: bool) -> str:
    """The status label a leaf shows in the Gantt and the Markdown: the wait reason for `blocked` cards."""
    if status == "blocked":
        return _t("wait_" + _wait_reason(node))
    return STATUS_STYLE["ready" if ready else status][2] if (ready or status in STATUS_STYLE) else status


def _snapshot_time(value: str) -> str:
    """Plan time in the header, in KST like the project boards: 2026.12.08 19:56 KST."""
    try:
        return wbs.parse_timestamp(value).astimezone(wbs.KST).strftime("%Y.%m.%d %H:%M") + " KST"
    except ValueError:
        return value


def _text(value: Any) -> str:
    """A display string for a free-text field that the file may hold as a number or leave out."""
    return "" if value is None else str(value)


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
        return _t("wave_none", w=plan["width"]), None
    bad = plan["violations"]
    if bad:
        return _t("wave_bad", k=plan["current"], n=len(bad)), False
    return _t("wave_ok", k=plan["current"]), True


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
    stale = _stale_by_id(info)
    ready = set(info["ready_tasks"])
    wait_days = info.get("wait_days") or {}

    waves = sorted(set(wave_of.values()))
    if plan["stored"] and cur is not None:
        lo, hi = min(waves + [cur]), max(waves + [cur])
        wave_cols: list[Any] = list(range(lo, hi + 1))
    else:
        wave_cols = list(range(0, waves[-1] + 1)) if waves else []
    cols: list[Any] = ["done", *wave_cols]
    cols.append("hold")

    def col_of(nid: str) -> Any:
        st = wbs.normalize_status(by_id[nid].get("status") or "open")
        if st in wbs.FINISHED_STATUSES:
            return "done"
        if nid in hold:
            return "hold"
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
            closed = st in wbs.FINISHED_STATUSES
            w = n.get("waits_on")
            rows.append({
                "id": nid, "title": n.get("title", ""), "depth": depth, "group": False,
                "owner": n.get("owner") or "", "status": st, "bar": key,
                "word": _status_word(n, st, key == "ready"),
                "col": cols.index(col_of(nid)), "closed": closed,
                "stale": stale.get(nid),
                "wait": _text(w.get("what")) if isinstance(w, dict) and not closed else "",
                "days": None if closed else wait_days.get(nid),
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


def _ready_queue_html(nodes: list[dict[str, Any]], pmap: dict[str, str | None], info: dict[str, Any]) -> str:
    """"지금 착수할 일" (R1): startable cards and gates that can be raised, free ones first, then by
    the longest remaining chain, then the earlier wave, then topological + WBS order (the `ready` ranking)."""
    by_id = {n["id"]: n for n in nodes}
    lids = set(info["leaf_ids"])
    if all(wbs.normalize_status(by_id[x].get("status") or "open") in wbs.FINISHED_STATUSES for x in lids if x in by_id):
        return ""
    plan = info["plan"]
    order = {nid: i for i, nid in enumerate(info["order"])}
    chain = info["ready_chain"]
    gates = set(info["ready_gates"])
    clash: dict[str, list[str]] = defaultdict(list)
    for mc in info["ready_mutual_conflicts"]:
        for x in mc["nodes"]:
            clash[x].append(mc["resource"])

    def top_title(nid: str) -> str:
        root = nid
        while pmap.get(root) and pmap[root] in by_id:
            root = pmap[root]
        return _t("dag_lane_loose") if root == nid else _text(by_id[root].get("title")) or root

    def sort_key(nid: str) -> tuple[int, int, int, int]:
        wave = plan["wave_of"].get(nid)
        return (1 if by_id[nid].get("waits_on") else 0, -chain.get(nid, 0), 10**9 if wave is None else wave, order.get(nid, 0))

    items: list[str] = []
    for nid in sorted([*info["ready_tasks"], *info["ready_gates"]], key=sort_key):
        n = by_id[nid]
        wave = plan["wave_of"].get(nid)
        is_cur = plan["stored"] and wave is not None and wave == plan["current"]
        if nid in gates:
            tag = _t("queue_gate")
        elif is_cur:
            tag = _t("queue_current")
        else:
            tag = _t("dag_wave", k=wave) if wave is not None else ""
        notes: list[str] = []
        w = n.get("waits_on") or {}
        if w:
            reason = WAIT_REASON_OF_KIND.get(w.get("kind") or "", "stuck")
            notes.append(_t("wait_" + reason) + (f" · {_text(w.get('what'))}" if w.get("what") else ""))
        piped = info["pipelined_ready"].get(nid)
        if piped:
            notes.append(_t("queue_overlap") + " · " + ", ".join(x.split("(")[0] for x in piped))
        for r in clash.get(nid, []):
            notes.append(_t("queue_clash", r=r))
        note_html = "".join(f'<span class="rq-note">{_esc(x)}</span>' for x in notes)
        owner = _text(n.get("owner"))
        items.append(
            f'<li><a class="rq-item{" wait" if w else ""}" href="#dagPanel" data-go="{_esc(nid)}">'
            f'<span class="rq-meta"><b>{_esc(top_title(nid))}</b>'
            f'<span class="rq-tag{" cur" if is_cur and nid not in gates else ""}">{_esc(tag)}</span></span>'
            f'<span class="rq-title"><code>{_esc(nid)}</code> {_esc(_text(n.get("title")))}</span>'
            + (f'<span class="rq-owner">{_esc(owner)}</span>' if owner else "")
            + f'<span class="rq-chain">{_esc(_t("queue_chain", n=chain.get(nid, 0)))}</span>'
            + f"{note_html}</a></li>"
        )
    if items:
        body = f'<ul class="rq-grid">{"".join(items)}</ul>'
    else:
        body = f'<p class="rq-empty">{_esc(_t("queue_empty"))}</p>'
        blockers: list[str] = []
        for row in info.get("unblock") or []:
            nid = row["id"]
            n = by_id[nid]
            tag = _t("wait_" + _wait_reason(n)) if row["status"] == "blocked" else STATUS_STYLE["failed"][2]
            age = _wait_age(row["days"])
            w = n.get("waits_on") if isinstance(n.get("waits_on"), dict) else {}
            notes = [_text(w.get("what"))]
            if row["opens"]:
                notes.append(_t("queue_next", ids=", ".join(row["opens"])))
            for held in row["held"]:
                parts = [", ".join(held["after"])] if held["after"] else []
                if held["self"]:
                    blocked = held["self"] == "blocked"
                    parts.append(_t("wait_" + _wait_reason(by_id[held["id"]])) if blocked else STATUS_STYLE["failed"][2])
                parts += [_t("queue_res", r=x["name"], by=x["by"]) for x in held["resources"]]
                if parts:
                    notes.append(_t("queue_held", id=held["id"], what=" · ".join(parts)))
            owner = _text(n.get("owner"))
            blockers.append(
                f'<li><a class="rq-item wait" href="#dagPanel" data-go="{_esc(nid)}">'
                f'<span class="rq-meta"><b>{_esc(top_title(nid))}</b><span class="rq-tag">{_esc(tag + (" · " + age if age else ""))}</span></span>'
                f'<span class="rq-title"><code>{_esc(nid)}</code> {_esc(_text(n.get("title")))}</span>'
                + (f'<span class="rq-owner">{_esc(owner)}</span>' if owner else "")
                + f'<span class="rq-chain">{_esc(_t("queue_chain", n=row["chain"]))}</span>'
                + "".join(f'<span class="rq-note">{_esc(x)}</span>' for x in notes if x)
                + "</a></li>"
            )
        if blockers:
            body += (
                f'<h3 class="rq-sub" id="rqUnblock">{_esc(_t("queue_unblock"))} <span class="rq-n">{len(blockers)}</span></h3>'
                f'<ul class="rq-grid">{"".join(blockers)}</ul>'
            )
    count = f' <span class="rq-n">{len(items)}</span>' if items else ""
    return (
        f'<section class="rq" id="readyQueue" aria-labelledby="rqTitle">'
        f'<h2 id="rqTitle">{_esc(_t("queue_title"))}{count}</h2>{body}</section>'
    )


LEARN_STATES = ("unchecked", "recheck", "confirmed", "skipped")


def _learn_html(data: dict[str, Any], info: dict[str, Any]) -> str:
    """Board section: counts of the four understanding states and the cards to check (K1)."""
    q = info.get("learning") or {}
    if not info.get("learn_on") or not any(q.get(k) for k in LEARN_STATES):
        return ""
    by_id = {n["id"]: n for n in data.get("nodes") or []}
    counts = " · ".join(f"{_t('learn_' + k)} {len(q[k])}" for k in LEARN_STATES)
    items = [
        f'<li><a class="rq-item" href="#dagPanel" data-go="{_esc(nid)}">'
        f'<span class="rq-meta"><span class="rq-tag">{_esc(_t("learn_" + k))}</span></span>'
        f'<span class="rq-title"><code>{_esc(nid)}</code> {_esc(_text(by_id[nid].get("title")))}</span></a></li>'
        for k in ("recheck", "unchecked") for nid in q[k]
    ]
    body = f'<ul class="rq-grid">{"".join(items)}</ul>' if items else f'<p class="rq-empty">{_esc(_t("learn_all_done"))}</p>'
    return (
        f'<section class="rq" id="learnBox" aria-labelledby="lbTitle">'
        f'<h2 id="lbTitle">{_esc(_t("learn_title"))}</h2><p class="lb-counts">{_esc(counts)}</p>{body}</section>'
    )


def _learn_state(n: dict[str, Any], q: dict[str, list[str]]) -> str:
    return next((k for k in LEARN_STATES if n["id"] in q.get(k, [])), "")


def _gantt_col_title(col: Any, cur: int | None) -> str:
    if col in ("done", "hold"):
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
            status = f"`{r['status']}`" + (f" ({r['word']})" if r["status"] == "blocked" else "")
            status += f" ({_stale_text(r['stale'])})" if r["stale"] else ""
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
            fill, border, _label, dash_spec = STATUS_STYLE.get(r["bar"], STATUS_STYLE["open"])
            word = r["word"]
            stale = r["stale"]
            tip = _esc(f"{r['id']} {r['title']} · {word}" + (f" · {_stale_text(stale)}" if stale else ""))
            dash = "border-style:dashed;" if dash_spec else ""
            age = _wait_age(r["days"])
            wait_html = (f'<span class="g-age"> · {_esc(age)}</span>' if age else "") + (
                f'<span class="g-wait" title="{_esc(r["wait"])}">{_esc(r["wait"])}</span>' if r["wait"] else ""
            )
            cells = "".join(
                f'<td class="{cell_cls(i)}">'
                + (f'<div class="g-bar" title="{tip}" style="background:{fill};border-color:{border};{dash}"></div>' if i == r["col"] else "")
                + "</td>"
                for i in range(len(cols))
            )
            rows.append(
                f'<tr class="g-row g-leaf" data-done="{1 if r["closed"] else 0}" data-focus="{_esc(r["id"])}">'
                f'<td class="g-id">{_esc(r["id"])}</td>'
                f'<td class="g-t" style="padding-left:{pad_left}px">{title}</td>'
                f'<td class="g-o">{_esc(r["owner"])}</td>'
                f'<td class="g-p"><span class="g-st">{_esc(word)}</span>{wait_html}</td>'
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
/* "지금 착수할 일" (R1) */
.rq { margin: 0 0 16px; }
.rq h2 { display: flex; align-items: center; gap: 8px; margin: 0 0 10px; font-size: 18px; }
.rq-n { font-size: 13px; font-weight: 700; color: #fff; background: @border_ready@; border-radius: 999px; padding: 1px 9px; }
.rq-grid { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 10px; }
.rq-item { display: block; height: 100%; box-sizing: border-box; padding: 11px 14px 12px; background: #fff; border: 1px solid #e2e8f0; border-left: 4px solid @border_ready@; border-radius: 10px; color: inherit; text-decoration: none; }
.rq-item:hover, .rq-item:focus-visible { border-color: @border_ready@; background: @fill_ready@; outline: none; }
.rq-item.wait { border-left-color: @border_blocked@; }
.rq-item.wait:hover, .rq-item.wait:focus-visible { border-color: @border_blocked@; background: @fill_blocked@; }
.rq-meta { display: flex; justify-content: space-between; gap: 8px; font-size: 12.5px; color: @muted@; }
.rq-meta b { color: #334155; font-weight: 700; }
.rq-tag { white-space: nowrap; }
.rq-tag.cur { color: @current_text@; font-weight: 700; }
.rq-title { display: block; margin: 5px 0 3px; font-weight: 700; font-size: 15px; line-height: 1.4; color: #0f172a; }
.rq-title code { font-size: 13px; color: @muted@; margin-right: 2px; }
.rq-owner { display: block; font-size: 13px; color: @muted@; }
.rq-chain { display: block; font-size: 12px; color: @muted@; opacity: .8; }
.rq-note { display: block; margin-top: 5px; font-size: 12.5px; line-height: 1.4; color: #92400e; }
.rq-empty { margin: 0; color: @muted@; font-size: 14px; }
.rq-sub { display: flex; align-items: center; gap: 8px; margin: 14px 0 10px; font-size: 15px; color: #334155; }
.rq-sub .rq-n { background: @border_blocked@; }
details.panel > summary { cursor: pointer; list-style: none; }
details.panel > summary::-webkit-details-marker { display: none; }
details.panel > summary h2 { display: inline; margin: 0; font-size: 17px; }
details.panel > summary::before { content: "▾ "; color: var(--muted); }
details.panel:not([open]) > summary::before { content: "▸ "; }
.dag-controls { margin: 8px 0; }
.wave-box { margin: 8px 0; padding: 8px 12px; border-radius: 8px; font-size: 14px; border: 1px solid; }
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
.g-toggle { display: inline-block; margin: 8px 0; font-size: 13px; color: #475569; }
.g-table { border-collapse: collapse; font-size: 13.5px; min-width: 100%; }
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
.g-bar.g-grp { background: @edge@; border-color: @muted@; height: 8px; margin: 0; border-radius: 0; }
.g-bar.g-grp.g-l { margin-left: 3px; border-top-left-radius: 4px; border-bottom-left-radius: 4px; }
.g-bar.g-grp.g-r { margin-right: 3px; border-top-right-radius: 4px; border-bottom-right-radius: 4px; }
.g-p { color: #475569; }
.g-age { color: @muted@; }
.g-wait { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; max-width: 240px; margin: 1px 0 3px; white-space: normal; word-break: keep-all; overflow-wrap: anywhere; font-size: 12px; line-height: 1.35; color: @muted@; }
.g-pb { display: inline-block; width: 46px; height: 6px; background: #e2e8f0; border-radius: 3px; margin-right: 6px; vertical-align: middle; }
.g-pb > span { display: block; height: 100%; background: @border_done@; border-radius: 3px; }
.wbs-chart:not(.g-showdone) tr[data-done="1"] { display: none; }
tr.leaf.flash td { background: #fef08a; }
.mb-grid { display: grid; grid-template-columns: 3fr 2fr; gap: 24px; }
.mb-grid h3 { font-size: 14px; margin: 0 0 6px; }
.mb-grid ul { margin: 0; padding-left: 18px; }
.mb-grid li { margin: 4px 0; line-height: 1.5; font-size: 14px; }
@media (max-width: 900px) { .mb-grid { grid-template-columns: 1fr; } }
.lane-head { position: sticky; top: 0; z-index: 6; background: #fbfdff; overflow: hidden; border: 1px solid #eef2f6; border-bottom: 0; border-radius: 8px 8px 0 0; box-shadow: 0 6px 8px -8px rgba(15,23,42,.18); }
.lane-head + .dag-wrap { border-top: 0; border-radius: 0 0 8px 8px; }
.lane-head .lh-bar { display: flex; justify-content: space-between; align-items: center; gap: 16px; padding: 10px 16px 0; font-size: 12px; color: @edge@; }
.lane-head .lh-legend { display: inline-flex; gap: 16px; white-space: nowrap; }
.lane-head .lh-legend span { display: inline-flex; align-items: center; gap: 7px; color: @subtext@; }
.lane-head .lh-legend b { display: inline-block; width: 18px; border-radius: 2px; }
.lane-head .lh-cols { overflow: hidden; }
svg.lanes .card-body { filter: drop-shadow(0 1px 2px rgba(15,23,42,.07)); transition: stroke .12s; }
svg.lanes .node-g:hover .card-body { stroke: #cbd5e1; }
svg.lanes .node-g:hover rect.done-card { stroke: #7fbf9a; }
svg.lanes .edge-halo { fill: none; stroke: #fff; stroke-width: 6; stroke-linecap: round; stroke-linejoin: round; opacity: .9; }
svg.lanes .edge-p { fill: none; stroke: @muted@; stroke-width: 2; marker-end: url(#laOpen); stroke-linecap: round; stroke-linejoin: round; }
svg.lanes .edge-p.sat { stroke: #7fbf9a; stroke-width: 1.75; marker-end: url(#laDone); }
svg.lanes .edge-p.block { stroke: @border_blocked@; stroke-width: 2.5; marker-end: url(#laBlock); }
svg.lanes .edge-p.xlane { opacity: .3; }
svg.lanes .edge-p.block.xlane { opacity: .5; }
svg.lanes .edge-p.up { stroke: #d97706; stroke-width: 3; opacity: 1; marker-end: url(#laUp); }
svg.lanes .edge-p.down { stroke: #0284c7; stroke-width: 3; opacity: 1; marker-end: url(#laDown); }
svg.lanes .edge-p.dim, svg.lanes .edge-p.xlane.dim { opacity: .08; }
svg.lanes .done-stub { fill: none; stroke: #7fbf9a; stroke-width: 1.75; stroke-linecap: round; transition: opacity .15s; }
svg.lanes .done-stub.up { stroke: #d97706; stroke-width: 3; }
svg.lanes .done-stub.down { stroke: #0284c7; stroke-width: 3; }
svg.lanes .done-stub.dim { opacity: .08; }
svg.lanes .fold { cursor: pointer; outline: none; }
svg.lanes .fold .fold-hit { transition: fill .12s; }
svg.lanes .fold:hover .fold-hit, svg.lanes .fold:focus-visible .fold-hit { fill: #eef7f1; }
svg.lanes .fold:focus-visible .fold-hit { stroke: #5c9c78; stroke-width: 1.5; }
svg.lanes .fold.up .fold-t { fill: #d97706; }
svg.lanes .fold.up .fold-chev { stroke: #d97706; }
svg.lanes .fold.down .fold-t { fill: #0284c7; }
svg.lanes .fold.down .fold-chev { stroke: #0284c7; }
svg.lanes .fold.dim, svg.lanes .node-g.dim { opacity: .2; }
svg.lanes .node-g.sel rect.card-body, svg.lanes .node-g.sel rect.done-card { stroke: @selected@ !important; stroke-width: 2.5px !important; filter: drop-shadow(0 0 1px @selected@) drop-shadow(0 0 8px @selected@73); }
svg.lanes .node-g.sel rect.card-body { fill: @selected_fill@; }
svg.lanes .node-g.up rect.card-body, svg.lanes .node-g.up rect.done-card { stroke: #d97706 !important; stroke-width: 1.5px !important; }
svg.lanes .node-g.down rect.card-body, svg.lanes .node-g.down rect.done-card { stroke: #0284c7 !important; stroke-width: 1.5px !important; }
svg.lanes .node-g rect.stripe, svg.lanes .node-g rect.badge, svg.lanes .node-g rect.wait-mark { stroke-width: 0 !important; }
#laneFrozen .fz-edge, #laneFrozenHead .fz-edge { opacity: 0; transition: opacity .15s; }
.dag-wrap.scrolled #laneFrozen .fz-edge, .lane-head.scrolled #laneFrozenHead .fz-edge { opacity: 1; }
.dag-wrap.scrolled #laneFrozen > rect:first-child, .lane-head.scrolled #laneFrozenHead > rect:first-child { filter: drop-shadow(6px 0 6px rgba(15,23,42,.07)); }
.dag-wrap.can-pan { cursor: grab; }
.dag-wrap.grabbing { cursor: grabbing; user-select: none; }
body.lane-detail-open { padding-right: 360px; }
.lane-detail { position: fixed; top: 0; right: 0; bottom: 0; width: 360px; overflow-y: auto; background: #fff; border-left: 1px solid #e2e8f0; box-shadow: -12px 0 32px rgba(15,23,42,.08); z-index: 40; padding: 18px 20px 28px; font-size: 14px; line-height: 1.55; color: #0f172a; }
.lane-detail[hidden] { display: none; }
.lane-detail i { display: inline-block; width: 8px; height: 8px; border-radius: 50%; flex: none; }
.lane-detail .ld-top { display: flex; align-items: center; gap: 8px; }
.lane-detail .ld-id { font-weight: 700; color: @muted@; font-variant-numeric: tabular-nums; }
.lane-detail .ld-st { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: @subtext@; background: @row_hover@; border: 1px solid #e2e8f0; border-radius: 999px; padding: 1px 9px; }
.lane-detail .ld-x { margin-left: auto; border: 0; background: transparent; font-size: 22px; line-height: 1; color: @edge@; cursor: pointer; padding: 0 2px; }
.lane-detail .ld-x:hover { color: #0f172a; }
.lane-detail .ld-title { font-size: 17px; font-weight: 700; margin: 8px 0 12px; line-height: 1.4; }
.lane-detail .ld-meta { color: @muted@; font-size: 13.5px; margin: -6px 0 14px; }
.lane-detail .ld-dot { margin: 0 6px; color: #cbd5e1; }
.lane-detail .ld-state { border: 1px solid #e2e8f0; background: @row_hover@; border-radius: 10px; padding: 10px 12px; margin-bottom: 14px; }
.lane-detail .ld-head { font-weight: 700; font-size: 14.5px; color: #334155; }
.lane-detail .ld-state.stuck { background: @hold_fill@; border-color: @hold_border@; }
.lane-detail .ld-state.stuck .ld-head { color: #92400e; }
.lane-detail .ld-state.ready, .lane-detail .ld-state.done { background: @fill_ready@; border-color: #bbf7d0; }
.lane-detail .ld-state.ready .ld-head, .lane-detail .ld-state.done .ld-head { color: @box_ok_text@; }
.lane-detail .ld-state.wip { background: @fill_wip@; border-color: #bfdbfe; }
.lane-detail .ld-state.wip .ld-head { color: #1e40af; }
.lane-detail .ld-body { margin-top: 6px; color: @subtext@; }
.lane-detail .ld-lbl { display: block; font-size: 12.5px; color: @edge@; font-weight: 600; margin-bottom: 1px; }
.lane-detail .ld-free { margin-top: 9px; padding-top: 9px; border-top: 1px dashed rgba(15,23,42,.14); }
.lane-detail .ld-chip { display: inline-block; border: 1px solid #cbd5e1; background: #fff; border-radius: 999px; padding: 1px 10px; margin: 4px 6px 0 0; font: 600 13px system-ui, -apple-system, sans-serif; color: #334155; cursor: pointer; font-variant-numeric: tabular-nums; }
.lane-detail .ld-chip:hover { border-color: @muted@; color: #0f172a; }
.lane-detail .ld-flow { background: @row_hover@; border: 1px solid #eef2f6; border-radius: 12px; padding: 12px; margin-bottom: 14px; }
.lane-detail .ld-sec { font-size: 13px; font-weight: 700; color: @muted@; margin: 2px 2px 6px; }
.lane-detail .ld-sec span { color: @edge@; font-weight: 600; margin-left: 4px; }
.lane-detail .ld-item { display: grid; grid-template-columns: 10px auto 1fr auto; gap: 8px; align-items: baseline; width: 100%; text-align: left; border: 1px solid #e2e8f0; background: #fff; border-radius: 8px; padding: 7px 10px; margin: 0 0 6px; cursor: pointer; font: inherit; color: #334155; }
.lane-detail .ld-item:hover { border-color: @edge@; }
.lane-detail .ld-item.done { background: #f6fbf8; border-color: #e3f1e8; color: @muted@; }
.lane-detail .ld-ck { color: @border_done@; font-size: 13px; line-height: 1; }
.lane-detail .ld-iid { font-weight: 700; color: @muted@; font-variant-numeric: tabular-nums; }
.lane-detail .ld-it { min-width: 0; }
.lane-detail .ld-it em { display: inline-block; margin-left: 6px; font-style: normal; font-size: 12px; font-weight: 700; color: @box_ok_text@; background: #dcfce7; border-radius: 999px; padding: 0 7px; }
.lane-detail .ld-is { font-size: 12.5px; color: @edge@; white-space: nowrap; }
.lane-detail .ld-arrow { text-align: center; color: @edge@; font-size: 14px; line-height: 1; margin: 2px 0 6px; }
.lane-detail .ld-self { display: grid; grid-template-columns: 8px auto 1fr; gap: 8px; align-items: baseline; background: #0f172a; color: #fff; border-radius: 8px; padding: 8px 10px; margin-bottom: 6px; font-weight: 600; }
.lane-detail .ld-self .ld-iid { color: #cbd5e1; }
.lane-detail .ld-none { color: @edge@; font-size: 13px; padding: 2px 2px 8px; }
.lane-detail .ld-sec2 { padding: 12px 0; border-top: 1px solid #f1f5f9; }
.lane-detail .ld-sec2 h4 { margin: 0 0 6px; font-size: 13px; color: @edge@; font-weight: 700; }
.lane-detail .ld-sec2 p { margin: 0; color: #334155; white-space: pre-wrap; }
.lane-detail .ld-sec2 ul { margin: 0; padding-left: 18px; color: #334155; }
.lane-detail .ld-sec2 li { margin: 3px 0; }
.lane-detail .ld-sec2 dl { display: grid; grid-template-columns: 78px 1fr; gap: 6px 10px; margin: 0; }
.lane-detail .ld-sec2 dt { color: @edge@; font-size: 13px; }
.lane-detail .ld-sec2 dd { margin: 0; color: #334155; word-break: break-all; }
"""

_ROOT_STATUS_VARS = _fill_accent(
    "--done: #1d6b46; --done-bg: @fill_done@; --wip: #1d468a; --wip-bg: @fill_wip@;\n"
    "  --ready: @border_ready@; --ready-bg: @fill_ready@; --gate: #9a3412; --gate-bg: @fill_waiting_gate@;\n"
    "  --err: #991b1b; --err-bg: @fill_failed@; --warn: #854d0e; --warn-bg: @fill_blocked@;"
)

_JS_RENDER_DAG = r"""
const UI = DATA.ui, STYLE = DATA.style, ACCENT = DATA.accent;
const T = (key, vars = {}) => UI[key].replace(/\{(\w+)\}/g, (_, name) => vars[name]);
// A blocked card says why it waits (W1); other cards use the status table label.
const stateLabel = n => n.state === "blocked" && n.reason ? T("wait_" + n.reason) : (STYLE[n.state] || STYLE.open).label;

// Lane board. One lane per top-level WBS group; columns run 완료된 선행 → Wave 0 → Wave 1 …
// Status colours come from the status table (STYLE); the rest are neutral inks and the finished-work greens below.
const INK = { strong: "#0f172a", body: ACCENT.subtext, soft: ACCENT.muted, faint: ACCENT.edge, hair: "#e2e8f0", hairSoft: "#eef2f6", board: "#fbfdff", chip: "#f1f5f9" };
const EDGE = { open: ACCENT.muted, done: "#7fbf9a", block: STYLE.blocked.border, up: "#d97706", down: "#0284c7" };
const DONE_INK = { line: "#a9d6bb", ink: "#1f3b2d", fill2: "#f2f9f5", line2: "#d2eadb", id2: "#5c9c78", ink2: "#4b6355" };
const LANE_FONT = 'system-ui, -apple-system, "Segoe UI", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';

const laneIsWide = ch => /[\u1100-\u11FF\u2E80-\u303F\u3040-\u30FF\u3130-\u318F\u3400-\u4DBF\u4E00-\u9FFF\uA960-\uA97F\uAC00-\uD7AF\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]/.test(ch);
const laneGuessW = (ch, fs) => /[\u200D\uFE0E\uFE0F]/.test(ch) ? 0 : laneIsWide(ch) ? fs * 0.98 : /\p{Extended_Pictographic}/u.test(ch) ? fs * 1.25
  : /[WM@%&]/.test(ch) ? fs * 0.95 : /[A-Z#]/.test(ch) ? fs * 0.7 : /[\s.,·:]/.test(ch) ? fs * 0.32 : fs * 0.58;
// In a browser every character is measured once (bold, the widest weight used) so any script fits; elsewhere the guess above.
const laneCtx = (() => { try { const c = document.createElement("canvas").getContext("2d"); return c && c.measureText ? c : null; } catch (_) { return null; } })();
const laneWidths = new Map();
const laneCharW = (ch, fs) => {
  if (!laneCtx) return laneGuessW(ch, fs);
  const key = fs + "|" + ch;
  let w = laneWidths.get(key);
  if (w === undefined) { laneCtx.font = `700 ${fs}px ${LANE_FONT}`; w = laneCtx.measureText(ch).width; laneWidths.set(key, w); }
  return w;
};
const textW = (s, fs) => [...String(s ?? "")].reduce((w, ch) => w + laneCharW(ch, fs), 0);
function fitText(s, maxPx, fs) {
  let w = 0;
  s = String(s ?? "");
  const chars = [...s];
  for (let i = 0; i < chars.length; i++) {
    w += laneCharW(chars[i], fs);
    if (w > maxPx) return [chars.slice(0, i).join(""), chars.slice(i).join("")];
  }
  return [s, ""];
}
// Ids are the one thing shortened: a long id ends in "…" and the tooltip keeps it whole.
const clipText = (s, maxPx, fs) => {
  s = String(s ?? "");
  return textW(s, fs) <= maxPx ? s : fitText(s, Math.max(0, maxPx - textW("…", fs)), fs)[0] + "…";
};
// Wrap without ever cutting text: break after a space or separator, never inside a Latin word or number when a break exists.
function wrapLines(text, firstMax, restMax, fs) {
  const out = [];
  let rest = String(text ?? ""), max = firstMax;
  while (rest) {
    let [line, r] = fitText(rest, max, fs);
    if (!line) { line = [...rest][0]; r = rest.slice(line.length); }
    if (r) {
      let cut = -1;
      for (let i = line.length - 1; i > 0; i--) if (/[\s·\/,\-]/.test(line[i - 1])) { cut = i; break; }
      const midWord = /[A-Za-z0-9]/.test(line[line.length - 1]) && /[A-Za-z0-9]/.test(r[0]);
      if (cut > 0 && (cut > line.length * 0.4 || midWord)) { r = line.slice(cut) + r; line = line.slice(0, cut).trimEnd(); }
    }
    out.push(line);
    rest = r.trimStart();
    max = restMax;
  }
  return out.length ? out : [""];
}
const waitWhat = n => String((n.waitsOn && typeof n.waitsOn === "object" && n.waitsOn.what) || "");
const laneTop = id => { let top = id, p = BY_ID[id].parent; while (p) { top = p; p = BY_ID[p] ? BY_ID[p].parent : ""; } return top; };
// Lane of a card: its top-level group; top-level tasks outside any group share the lane "".
const laneKey = id => { const t = laneTop(id); return BY_ID[t] && BY_ID[t].isGroup ? t : ""; };
const laneName = g => (g === "" ? T("dag_lane_loose") : BY_ID[g] && BY_ID[g].isGroup ? BY_ID[g].title : g);
const detailOpen = () => !!(document.body && document.body.classList && document.body.classList.contains("lane-detail-open"));

function renderDag() {
  const btn = document.getElementById("btnDagScope");
  btn.textContent = T(dagActiveOnly ? "dag_scope_active" : "dag_scope_all");
  laneFoldOf = {};
  const PLAN = DATA.plan;
  const wrap = document.getElementById("dagWrap");
  const FS = { title: 13, tlh: 17, id: 11, owner: 11, lane: 15, head: 13, row: 12.5 };

  const laneIds = [], laneOf = {};
  for (const n of LEAVES.slice().sort((a, b) => a.order - b.order)) {
    const g = laneKey(n.id);
    laneOf[n.id] = g;
    if (!laneIds.includes(g)) laneIds.push(g);
  }

  // Columns: every wave from the first to the last (the current one included). A blocked card sits one column after
  // its latest unfinished predecessor; when that is not before the earliest card waiting on it, it gets a column of
  // its own just before that card's wave ("Wave k 전"). Positions are wave indexes, fractional for those columns.
  const waveSet = new Set(LEAVES.filter(n => n.col === "wave").map(n => n.wave));
  if (PLAN.stored && Number.isInteger(PLAN.current)) waveSet.add(PLAN.current);
  const wk = [...waveSet].sort((a, b) => a - b);
  const waveKeys = wk.length ? Array.from({ length: wk[wk.length - 1] - wk[0] + 1 }, (_, i) => wk[0] + i) : [];
  const at = {}, waitAt = {};
  for (const n of LEAVES) if (n.col === "wave") at[n.id] = waveKeys.indexOf(n.wave);
  const firstWaiter = id => {
    if (waitAt[id] !== undefined) return waitAt[id];
    waitAt[id] = Infinity;
    let m = Infinity;
    for (const sid of DOWN[id] || []) {
      const q = BY_ID[sid];
      if (q && q.col === "wave") m = Math.min(m, at[sid]);
      else if (q && q.col === "hold") m = Math.min(m, firstWaiter(sid));
    }
    return (waitAt[id] = m);
  };
  const holdAt = id => {
    if (at[id] !== undefined) return at[id];
    at[id] = 0;
    let lo = -1;
    for (const e of BY_ID[id].after) {
      const q = BY_ID[e.id];
      if (q && !q.isGroup && q.col !== "done") lo = Math.max(lo, holdAt(e.id));
    }
    const next = Math.floor(lo) + 1, hi = firstWaiter(id);
    return (at[id] = next < hi || hi <= lo ? next : (lo + hi) / 2);
  };
  const posSet = new Set(waveKeys.map((_, i) => i));
  for (const n of LEAVES) if (n.col === "hold") posSet.add(holdAt(n.id));
  const colPos = [...posSet].sort((a, b) => a - b);
  const colIdx = {};
  for (const n of LEAVES) if (n.col !== "done") colIdx[n.id] = colPos.indexOf(at[n.id]);
  const nCols = Math.max(1, colPos.length);

  // With the detail panel open the board uses a tighter grid so every column stays on screen.
  const NARROW = detailOpen();
  const pad = 16, headW = NARROW ? 132 : 176, doneW = NARROW ? 212 : 236, colGap = NARROW ? 32 : 40, rowGap = 16, lanePadY = 24;
  const avail = Math.max(900, (wrap.clientWidth || 1400) - 28);
  const fixed = pad * 2 + headW + doneW + colGap + 8;
  // Cards fill the view when every wave fits at 160px or more; otherwise they keep a readable width and the board scrolls.
  const fit = Math.floor((avail - fixed + colGap) / nCols) - colGap;
  const cardW = Math.min(244, fit >= 160 ? fit : NARROW ? 168 : 190);
  const doneX = pad + headW;
  const colX = i => doneX + doneW + colGap + i * (cardW + colGap);
  // A board narrower than the view still spans it, so lane rules run to the edge.
  const svgW = Math.max(colX(nCols) - colGap + pad + 8, wrap.clientWidth || 0);
  // Only the WBS column stays put; the finished column scrolls with the waves.
  const FROZEN_W = doneX;

  // Card layout: id and status, title, what it waits for, cards in other groups, owner. Nothing is cut.
  // Card measurements: side padding, header row, first title baseline, wait note, links, owner.
  const CM = { px: 12, idY: 20, badgeY: 7, badgeH: 18, badgeFs: 11, titleY: 42, waitFs: 11.5, waitLh: 15.5, refFs: 11, refLh: 15, ownerLh: 14.5, minH: 66 };
  const info = {};
  for (const n of LEAVES) {
    if (n.col === "done") continue;
    const st = STYLE[n.state] || STYLE.open;
    const inner = cardW - 2 * CM.px;
    const titleLines = wrapLines(n.title, inner, inner, FS.title);
    let bottom = CM.titleY + (titleLines.length - 1) * FS.tlh;
    let wait = null;
    if (waitWhat(n)) {
      const whatLines = wrapLines(waitWhat(n), inner - 8, inner - 8, CM.waitFs);
      wait = { whatLines, top: bottom + 6 };
      bottom = wait.top + 7 + (whatLines.length - 1) * CM.waitLh;
    }
    const other = id => BY_ID[id] && !BY_ID[id].isGroup && laneOf[id] !== laneOf[n.id];
    const refs = [
      ...n.after.map(e => e.id).filter(other).map(id => ({ id, dir: "in", block: BY_ID[id].col === "hold", done: BY_ID[id].col === "done" })),
      ...(DOWN[n.id] || []).filter(id => other(id) && BY_ID[id].col !== "done").map(id => ({ id, dir: "out", block: n.col === "hold" })),
    ];
    const refLines = [];
    if (refs.length) bottom += 4;
    for (const r of refs) {
      const lead = (r.dir === "in" ? "← " : "→ ") + r.id + "  ", leadW = textW(lead, CM.refFs), name = laneName(laneOf[r.id]);
      if (inner - leadW >= 56) {
        wrapLines(name, inner - leadW, inner - leadW, CM.refFs).forEach((line, i) => {
          bottom += CM.refLh; refLines.push({ r, lead: i ? "" : lead, indent: i ? leadW : 0, line, y: bottom });
        });
      } else {
        bottom += CM.refLh; refLines.push({ r, lead: clipText(lead.trimEnd(), inner, CM.refFs) + "  ", indent: 0, line: "", y: bottom });
        wrapLines(name, inner - 12, inner - 12, CM.refFs).forEach(line => { bottom += CM.refLh; refLines.push({ r, lead: "", indent: 12, line, y: bottom }); });
      }
    }
    const ownerLines = n.owner ? wrapLines(n.owner, inner, inner, FS.owner) : [];
    const h = Math.max(CM.minH, bottom + 10 + ownerLines.length * CM.ownerLh + 6);
    info[n.id] = { st, titleLines, wait, refLines, ownerLines, h };
  }

  // Lane geometry: rows inside each lane, so a chain of work reads along one row.
  const ANCHOR = 32, GROUP_ANCHOR = 20;
  const lanes = [];
  let y = 8;
  for (const g of laneIds) {
    const members = LEAVES.filter(n => laneOf[n.id] === g);
    const done = members.filter(n => n.col === "done").sort((a, b) => a.order - b.order);
    const live = members.filter(n => n.col !== "done");
    const crossTargets = d => (DOWN[d.id] || []).filter(t => BY_ID[t] && !BY_ID[t].isGroup && BY_ID[t].col !== "done" && laneOf[t] !== g)
      .sort((a, b) => BY_ID[a].order - BY_ID[b].order);
    if (dagActiveOnly && !live.length && !done.some(d => crossTargets(d).length)) continue;
    const counts = { ready: 0, wip: 0, stuck: 0, hold: 0, waiting: 0 };
    for (const n of live) {
      if (n.state === "blocked" && n.reason === "hold") counts.hold++;
      else if (n.state === "blocked" || n.state === "failed") counts.stuck++;
      else if (n.state === "wip") counts.wip++;
      else if (n.ready || n.readyGate) counts.ready++;
      else counts.waiting++;
    }
    const countParts = [["ready", STYLE.ready.border], ["wip", STYLE.wip.border], ["stuck", STYLE.blocked.border], ["hold", INK.soft], ["waiting", INK.faint]]
      .filter(([k]) => counts[k]).map(([k, color]) => ({ txt: T("dag_count_" + k, { n: counts[k] }), color }));
    { let cx = 0, line = 0; for (const c of countParts) { const w = 12 + textW(c.txt, 12.5); if (cx && cx + w > headW - 26) { cx = 0; line++; } c.dx = cx; c.line = line; cx += w + 10; } }
    const countLines = countParts.length ? countParts[countParts.length - 1].line + 1 : 0;
    const headMax = headW - 24, gW = g ? textW(g + "  ", FS.lane) : 0;
    const headLines = gW > headMax / 2 ? ["", ...wrapLines(laneName(g), headMax, headMax, FS.lane)] : wrapLines(laneName(g), headMax - gW, headMax, FS.lane);

    const rows = [], rowObj = {};
    const free = (row, c0, c1) => { for (let c = c0 + 1; c < c1; c++) if (row.cards[c]) return false; return true; };
    const byCol = {};
    for (const n of live) (byCol[colIdx[n.id]] ||= []).push(n);
    for (let c = 0; c < nCols; c++) {
      for (const n of (byCol[c] || []).sort((a, b) => (a.rank - b.rank) || (a.order - b.order))) {
        // Continue the row of the latest predecessor in this lane when the path to it is clear.
        const preds = n.after.map(e => BY_ID[e.id]).filter(q => q && rowObj[q.id] && laneOf[q.id] === g)
          .sort((a, b) => colIdx[b.id] - colIdx[a.id]);
        let row = null;
        for (const q of preds) {
          const r = rowObj[q.id];
          if (!r.cards[c] && free(r, colIdx[q.id], c)) { row = r; break; }
        }
        if (!row) row = rows.find(r => !r.cards[c] && !r.cards[c - 1]) || null;
        if (!row) { row = { cards: {}, groups: [] }; rows.push(row); }
        row.cards[c] = n;
        rowObj[n.id] = row;
      }
    }
    // Finished prerequisites: items that unlock the same set of cards share one box beside the first of them.
    const used = new Set(), feeders = new Map(), byKey = new Map();
    const place = t => [colIdx[t], rows.indexOf(rowObj[t])];
    for (const d of done) {
      const near = (DOWN[d.id] || []).filter(t => BY_ID[t] && BY_ID[t].col !== "done" && laneOf[t] === g && rowObj[t])
        .sort((a, b) => (place(a)[0] - place(b)[0]) || (place(a)[1] - place(b)[1]));
      const targets = [...near, ...crossTargets(d)];
      if (!targets.length) continue;
      used.add(d.id);
      const key = targets.join(",");
      if (!byKey.has(key)) byKey.set(key, { targets, items: [] });
      byKey.get(key).items.push(d);
    }
    let crossRow = null;
    for (const grp of [...byKey.values()].sort((a, b) => (place(a.targets[0])[1] - place(b.targets[0])[1]) || (a.items[0].order - b.items[0].order))) {
      const t = grp.targets[0], r = rowObj[t];
      if (!r) (crossRow ||= { cards: {}, groups: [] }).groups.push(grp);  // only cards in other groups
      else if (free(r, -1, colIdx[t])) r.groups.push(grp);
      else {
        const k = "f" + t;
        if (!feeders.has(k)) feeders.set(k, { cards: {}, groups: [], after: r });
        feeders.get(k).groups.push(grp);
      }
    }
    const rowList = [];
    for (const r of rows) { rowList.push(r); for (const f of feeders.values()) if (f.after === r) rowList.push(f); }
    if (crossRow) rowList.push(crossRow);
    // Indirect prerequisites: each finished ancestor once per lane, indented under the first box that reaches it.
    const shownAnc = new Set();
    const ancOf = (node, depth, out) => {
      const pre = node.after.map(e => BY_ID[e.id]).filter(q => q && q.col === "done" && laneOf[q.id] === g).sort((a, b) => a.order - b.order);
      for (const q of pre) {
        if (used.has(q.id) || shownAnc.has(q.id)) continue;
        shownAnc.add(q.id);
        out.push({ n: q, depth });
        ancOf(q, depth + 1, out);
      }
    };
    // Indirect prerequisites and standalone work each fold into one line until it is opened (D14).
    const fold = (key, kind, label, list, depth) => {
      const open = laneOpen.has(key);
      for (const e of list) laneFoldOf[e.n.id] = key;
      return [{ fold: { key, kind, label, open, ids: list.map(e => e.n.id) }, depth }, ...(open ? list : [])];
    };
    for (const r of rowList) for (const grp of r.groups) {
      grp.entries = [];
      grp.ids = [];
      for (const d of grp.items) {
        grp.entries.push({ n: d, depth: 0 });
        grp.ids.push(d.id);
        if (dagActiveOnly) continue;
        const anc = [];
        ancOf(d, 1, anc);
        grp.ids.push(...anc.map(e => e.n.id));
        if (anc.length) grp.entries.push(...fold(`anc:${g}:${d.id}`, "anc", T("dag_indirect", { n: anc.length }), anc, 1));
      }
    }
    const rest = done.filter(d => !used.has(d.id) && !shownAnc.has(d.id));
    if (rest.length && !dagActiveOnly) {
      const list = rest.map(n => ({ n, depth: 0 }));
      rowList.push({ cards: {}, groups: [{ targets: [], items: rest, ids: rest.map(n => n.id), rest: true,
        entries: fold(`rest:${g}`, "rest", T("dag_standalone", { n: rest.length }), list, 0) }], rest: true });
    }
    const miniW = doneW - 40;
    for (const r of rowList) {
      let gy = 0;
      r.groups.forEach((grp, gi) => {
        let iy = 0;
        grp.rows = grp.entries.map(({ n: d, depth, fold: f }) => {
          const ind = depth * 18, gapY = depth ? 4 : 6;
          if (f) {
            const row = { fold: f, depth, ind, rh: 22, y: iy, w: miniW - ind };
            iy += row.rh + gapY;
            return row;
          }
          // A finished card takes one line: a long title ends in "…" and the tooltip keeps it whole.
          // A long id gets at most 40% of the row and ends in "…" too, so part of the title always shows.
          const w = miniW - ind - 22, fs = depth ? 12 : FS.row, idLine = clipText(d.id, Math.round(w * 0.4), 12);
          const idW = textW(idLine + "  ", 12);
          const row = { n: d, depth, ind, idLine, line: clipText(d.title, Math.max(0, w - idW), fs), fs, rh: depth ? 28 : 31, y: iy, w: miniW - ind };
          iy += row.rh + gapY;
          return row;
        });
        const last = grp.rows[grp.rows.length - 1];
        grp.h = iy - (last ? (last.depth ? 4 : 6) : 0);
        grp.first = !gi && !grp.rest && Object.keys(r.cards).length > 0;
        if (grp.first) gy = Math.max(0, ANCHOR + 4 - Math.min(GROUP_ANCHOR, grp.h / 2));
        grp.y = gy;
        gy += grp.h + 12;
      });
      const cardsH = Math.max(0, ...Object.values(r.cards).map(n => info[n.id].h));
      r.h = Math.max(cardsH, gy ? gy - 12 : 0);
    }
    let ry = 0;
    for (const r of rowList) { r.y = ry; ry += r.h + rowGap; }
    const laneHeadH = 15 + (headLines.length - 1) * 19.5 + 26 + countLines * 17.5;
    const padY = live.length ? lanePadY : 14;
    const h = Math.max(rowList.length ? ry - rowGap : 0, laneHeadH, 24) + 2 * padY;
    lanes.push({ g, done, live, rows: rowList, headLines, countParts, top: y, h, padY });
    y += h;
  }
  const svgH = y + pad;
  const headH = 44;

  const pos = {};
  for (const L of lanes) for (const r of L.rows) {
    r.top = L.top + L.padY + r.y;
    for (const c in r.cards) { const n = r.cards[c]; pos[n.id] = { x: colX(+c), y: r.top, h: info[n.id].h, row: r }; }
    for (const grp of r.groups) grp.pos = { x: doneX, y: r.top + grp.y, h: grp.h, w: doneW - 22, row: r, group: true, first: grp.first };
  }

  let hsvg = `<svg class="lanes-head" xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${headH}" viewBox="0 0 ${svgW} ${headH}" style="font-family:${LANE_FONT};display:block">`;
  let svg = `<svg class="dag lanes" xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}" style="font-family:${LANE_FONT}">`;
  const arrow = (id, color) => `<marker id="${id}" viewBox="0 0 10 10" refX="8.5" refY="5" markerUnits="userSpaceOnUse" markerWidth="10" markerHeight="10" orient="auto"><path d="M1,1.5 L9,5 L1,8.5 Q2.6,5 1,1.5 z" fill="${color}"/></marker>`;
  svg += `<defs>${arrow("laOpen", EDGE.open)}${arrow("laDone", EDGE.done)}${arrow("laBlock", EDGE.block)}${arrow("laUp", EDGE.up)}${arrow("laDown", EDGE.down)}</defs>`;

  // Current wave: a wash without a frame, in the header and the body.
  const curIdx = PLAN.stored && waveKeys.includes(PLAN.current) ? colPos.indexOf(waveKeys.indexOf(PLAN.current)) : -1;
  if (curIdx >= 0) {
    hsvg += `<rect class="cur-col" x="${colX(curIdx) - 16}" y="6" width="${cardW + 32}" height="${headH}" rx="12" fill="${ACCENT.current_fill}"/>`;
    svg += `<rect class="cur-col" x="${colX(curIdx) - 16}" y="0" width="${cardW + 32}" height="${svgH - pad + 4}" rx="12" fill="${ACCENT.current_fill}"/>`;
  }

  // Header: wave names scroll with the board; the two left labels stay put (frozen group).
  const hy = 28;
  const head = (x, label) => `<text class="col-head" x="${x}" y="${hy}" font-size="${FS.head}" font-weight="700" fill="#334155" letter-spacing=".3">${esc(label)}</text>`;
  for (let i = 0; i < nCols; i++) {
    const cp = colPos[i], k = waveKeys[cp];
    if (!Number.isInteger(cp)) {
      // A column of blocked work before a wave; a run of them is labelled once.
      const prev = colPos[i - 1];
      if (!(i && !Number.isInteger(prev) && Math.ceil(prev) === Math.ceil(cp))) hsvg += head(colX(i), T("dag_wave_before", { k: waveKeys[Math.ceil(cp)] }));
    } else if (i === curIdx) {
      const label = T("dag_wave_current", { k }), w = Math.round(22 + textW(label, 13));
      hsvg += `<rect x="${colX(i) - 2}" y="${hy - 16}" width="${w}" height="22" rx="11" fill="${ACCENT.current_text}"/>`;
      hsvg += `<text class="col-head" x="${colX(i) - 2 + w / 2}" y="${hy}" font-size="13" font-weight="700" fill="#fff" text-anchor="middle">${esc(label)}</text>`;
    } else if (k === undefined) hsvg += head(colX(i), T("dag_wave_after"));
    else if (PLAN.stored && k < PLAN.current) hsvg += head(colX(i), T("dag_wave_past", { k }));
    else hsvg += head(colX(i), T("dag_wave", { k }));
  }
  hsvg += head(doneX, T("dag_done_col"));
  hsvg += `<g id="laneFrozenHead"><rect x="0" y="0" width="${FROZEN_W}" height="${headH}" fill="${INK.board}"/>`;
  hsvg += head(pad + 4, T("dag_wbs_col"));
  hsvg += `<line class="fz-edge" x1="${FROZEN_W}" y1="0" x2="${FROZEN_W}" y2="${headH}" stroke="${INK.hair}"/></g>`;
  hsvg += `<line x1="${pad}" y1="${headH - 0.5}" x2="${svgW - pad}" y2="${headH - 0.5}" stroke="${INK.hair}"/></svg>`;
  const legendHtml = [["dag_done_col", EDGE.done, 1.75], ["dag_legend_open", EDGE.open, 2], ["dag_legend_block", EDGE.block, 2.5]]
    .map(([key, color, w]) => `<span><b style="background:${color};height:${w}px"></b>${esc(T(key))}</span>`).join("");

  // Lane headers (frozen layer) and separators (both layers).
  let fz = "";
  for (const L of lanes) {
    const total = L.done.length + L.live.length;
    const ty = L.top + L.padY;
    L.headLines.forEach((line, i) => {
      const lead = i || !L.g ? "" : `<tspan fill="${INK.faint}" font-weight="600">${esc(clipText(L.g, headW - 24, FS.lane))}</tspan>  `;
      fz += `<text class="lane-title"${i ? "" : ` data-lane="${esc(L.g)}"`} x="${pad + 4}" y="${ty + 15 + i * 19.5}" font-size="${FS.lane}" font-weight="700" fill="${INK.strong}">${lead}${esc(line)}</text>`;
    });
    const by = ty + 15 + (L.headLines.length - 1) * 19.5 + 14;
    if (L.live.length) {
      fz += `<rect x="${pad + 4}" y="${by}" width="72" height="4" rx="2" fill="${INK.hair}"/>`;
      fz += `<rect x="${pad + 4}" y="${by}" width="${Math.round(72 * L.done.length / total)}" height="4" rx="2" fill="${STYLE.done.border}"/>`;
      fz += `<text x="${pad + 84}" y="${by + 5}" font-size="13" font-weight="600" fill="${INK.body}" style="font-variant-numeric:tabular-nums">${L.done.length}/${total}</text>`;
      for (const c of L.countParts) {
        const cx = pad + 4 + c.dx, cy = by + 24 + c.line * 17.5;
        fz += `<circle cx="${cx + 3.5}" cy="${cy - 4.5}" r="3.5" fill="${c.color}"/>`;
        fz += `<text x="${cx + 11}" y="${cy}" font-size="12.5" fill="${INK.body}">${esc(c.txt)}</text>`;
      }
    } else {
      fz += `<text x="${pad + 4}" y="${by + 4}" font-size="12" fill="${INK.body}">${esc(T("dag_lane_all_done", { n: total }))}</text>`;
    }
    svg += `<line x1="${pad}" y1="${L.top + L.h - 0.5}" x2="${svgW - pad}" y2="${L.top + L.h - 0.5}" stroke="${INK.hairSoft}"/>`;
    fz += `<line x1="${pad}" y1="${L.top + L.h - 0.5}" x2="${FROZEN_W}" y2="${L.top + L.h - 0.5}" stroke="${INK.hairSoft}"/>`;
  }

  // Edges: straight along a row; when the row changes, one rounded bend in a column gap on its own track.
  const anchorY = q => q.group ? q.y + Math.min(GROUP_ANCHOR, q.h / 2) : q.y + ANCHOR;
  const freeRow = (row, c0, c1) => { for (let c = c0 + 1; c < c1; c++) if (row.cards[c]) return false; return true; };
  const colOf = id => (BY_ID[id].col === "done" ? -1 : colIdx[id]);
  const gapAfter = c => (c < 0 ? [doneX + doneW, colX(0)] : [colX(c) + cardW, colX(c + 1)]);
  const gapBefore = c => (c === 0 ? [doneX + doneW, colX(0)] : [colX(c - 1) + cardW, colX(c)]);
  const edges = [];
  for (const n of LEAVES) {
    if (n.col === "done" || !pos[n.id]) continue;
    for (const e of n.after) {
      const A = pos[e.id], B = pos[n.id];
      if (!A) continue;
      const cls = [BY_ID[e.id].col === "hold" ? "block" : "", laneOf[e.id] !== laneOf[n.id] ? "xlane" : ""].filter(Boolean).join(" ");
      edges.push({ from: e.id, to: n.id, type: e.type, A, B, ca: colOf(e.id), cb: colIdx[n.id], cls });
    }
  }
  for (const L of lanes) for (const r of L.rows) for (const grp of r.groups) {
    for (const t of grp.targets) {
      if (!pos[t]) continue;
      edges.push({ from: t, to: t, type: "requires-done", A: grp.pos, B: pos[t], ca: -1, cb: colIdx[t], cls: laneOf[t] === L.g ? "sat" : "sat xlane", grp,
                   items: grp.ids.join(" ") });
    }
  }
  // Ports: a card's incoming (and outgoing) edges meet it at different heights, ordered by the other end.
  const PORT = 9;
  const ins = {}, outs = {};
  for (const ed of edges) { (ins[ed.to] ||= []).push(ed); if (!ed.A.group) (outs[ed.from] ||= []).push(ed); }
  const level = ed => ed.cb > ed.ca && ed.A.row === ed.B.row && (!ed.A.group || ed.A.first) && freeRow(ed.B.row, ed.ca, ed.cb);
  const spread = (list, self, other, set) => {
    list.sort((a, b) => (anchorY(other(a)) - anchorY(other(b))) || (other(a).x - other(b).x));
    const mid = list.find(level);
    if (!mid) { list.forEach((ed, i) => set(ed, (i - (list.length - 1) / 2) * PORT)); return; }
    const above = list.filter(ed => ed !== mid && anchorY(other(ed)) < anchorY(self)), below = list.filter(ed => ed !== mid && !above.includes(ed));
    set(mid, 0);
    above.forEach((ed, i) => set(ed, (i - above.length) * PORT));
    below.forEach((ed, i) => set(ed, (i + 1) * PORT));
  };
  for (const id in ins) spread(ins[id], ins[id][0].B, ed => ed.A, (ed, o) => { ed.bo = o; });
  for (const id in outs) spread(outs[id], outs[id][0].A, ed => ed.B, (ed, o) => { ed.ao = o; });
  const portY = (q, o) => q.group ? anchorY(q) : Math.min(q.y + q.h - 11, Math.max(q.y + 11, anchorY(q) + 4 + (o || 0)));

  const bends = {};
  const addBend = (ed, gap, y0, y1) => {
    const b = { ed, g0: gap[0], g1: gap[1], y0, y1 };
    (bends[Math.round(gap[0])] ||= []).push(b);
    ed.bends.push(b);
  };
  for (const ed of edges) {
    const { A, B, ca, cb } = ed;
    ed.sy = portY(A, ed.ao); ed.ey = portY(B, ed.bo);
    ed.sx = A.group ? A.x + A.w : A.x + cardW;
    ed.ex = B.x - 1;
    ed.bends = [];
    if (cb <= ca) { ed.back = true; continue; }
    if (Math.abs(ed.sy - ed.ey) < 0.5 && freeRow(B.row, ca, cb)) continue;
    if (freeRow(B.row, ca, cb)) addBend(ed, gapAfter(ca), ed.sy, ed.ey);
    else if (freeRow(A.row, ca, cb)) addBend(ed, gapBefore(cb), ed.sy, ed.ey);
    else {
      const cy = A.row.top + A.row.h + rowGap / 2;
      addBend(ed, gapAfter(ca), ed.sy, cy);
      addBend(ed, gapBefore(cb), cy, ed.ey);
    }
  }
  // Tracks: every bend in a gap gets its own vertical line, ordered so neighbours do not cross.
  for (const key in bends) {
    const list = bends[key];
    const tall = list.filter(b => Math.abs(b.y1 - b.y0) >= 16);
    const upward = tall.filter(b => b.y1 < b.y0).sort((a, b) => b.y0 - a.y0 || b.y1 - a.y1);
    const downward = tall.filter(b => b.y1 > b.y0).sort((a, b) => a.y0 - b.y0 || a.y1 - b.y1);
    const n = tall.length, g0 = list[0].g0, g1 = list[0].g1, step = (g1 - g0) / (n + 1);
    upward.forEach((b, i) => { b.x = g0 + (upward.length - i) * step; });
    downward.forEach((b, i) => { b.x = g0 + (n - i) * step; });
  }
  const pathOf = ed => {
    if (ed.back) {
      const { A, B } = ed;
      return `M${A.x},${ed.sy} C${A.x - 70},${ed.sy} ${B.x + cardW + 70},${ed.ey} ${B.x + cardW + 1},${ed.ey}`;
    }
    let d = `M${ed.sx},${ed.sy}`;
    for (const b of ed.bends) {
      const dy = b.y1 - b.y0, dir = Math.sign(dy);
      if (b.x === undefined) {
        const m = (b.g1 - b.g0) * 0.5;
        d += ` L${b.g0},${b.y0} C${b.g0 + m},${b.y0} ${b.g1 - m},${b.y1} ${b.g1},${b.y1}`;
        continue;
      }
      const r = Math.max(4, Math.min(12, Math.abs(dy) / 2, b.x - b.g0, b.g1 - b.x));
      d += ` L${b.x - r},${b.y0} Q${b.x},${b.y0} ${b.x},${b.y0 + dir * r} L${b.x},${b.y1 - dir * r} Q${b.x},${b.y1} ${b.x + r},${b.y1}`;
    }
    return d + ` L${ed.ex},${ed.ey}`;
  };
  // Quiet lines first, blocking lines on top; every line sits on a white casing so crossings stay legible.
  const layer = ed => (ed.cls === "sat" ? 0 : ed.cls.includes("block") ? 2 : 1);
  for (const ed of edges.sort((a, b) => layer(a) - layer(b))) {
    const d = pathOf(ed);
    const dash = ed.type !== "requires-done" ? ' stroke-dasharray="6,4"' : "";
    const grpAttr = ed.items !== undefined ? ` data-group="1" data-items="${esc(ed.items)}"` : "";
    svg += `<path class="edge-halo" d="${d}"/>`;
    svg += `<path class="edge-p${ed.cls ? " " + ed.cls : ""}" data-from="${esc(ed.from)}" data-to="${esc(ed.to)}"${grpAttr} d="${d}"${dash}/>`;
  }

  // Finished prerequisites: green mini cards; direct ones join a spine that leads to the cards they unlock.
  for (const L of lanes) for (const r of L.rows) for (const grp of r.groups) {
    const P = grp.pos, rest = !!grp.rest, spineX = P.x + P.w;
    const stubs = [];
    for (const it of grp.rows) {
      const x = P.x + 4 + it.ind, yy = P.y + it.y, light = rest || it.depth;
      if (it.depth) svg += `<path d="M${x - 10},${yy - 4} v${it.rh / 2 + 4} h8" fill="none" stroke="${DONE_INK.line2}" stroke-width="1.5" stroke-linecap="round"/>`;
      if (it.fold) {
        // One line stands for the folded cards: a chevron and their count; it opens and closes in place.
        const f = it.fold;
        svg += `<g class="fold" data-fold="${esc(f.key)}" data-items="${esc(f.ids.join(" "))}" data-kind="${f.kind}" role="button" tabindex="0" aria-expanded="${f.open}" transform="translate(${x},${yy})">`;
        svg += `<rect class="fold-hit" width="${it.w}" height="${it.rh}" rx="6" fill="transparent"/>`;
        svg += `<path class="fold-chev" d="${f.open ? "M5,8.5 l4,4 l4,-4" : "M7,6.5 l4,4.5 l-4,4.5"}" fill="none" stroke="${DONE_INK.id2}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`;
        svg += `<text class="fold-t" x="20" y="${it.rh / 2 + 4.5}" font-size="12" font-weight="600" fill="${DONE_INK.id2}">${esc(f.label)}</text></g>`;
        continue;
      }
      const fill = light ? DONE_INK.fill2 : STYLE.done.fill, line = light ? DONE_INK.line2 : DONE_INK.line;
      const idc = light ? DONE_INK.id2 : STYLE.done.border, ink = light ? DONE_INK.ink2 : DONE_INK.ink;
      svg += `<g class="node-g" data-id="${esc(it.n.id)}" data-state="done" data-col="done" transform="translate(${x},${yy})"><title>${esc(it.n.id + " " + it.n.title)}</title>`;
      svg += `<rect class="done-card" width="${it.w}" height="${it.rh}" rx="${it.depth ? 6 : 8}" fill="${fill}" stroke="${line}"/>`;
      svg += `<path d="M9,${it.depth ? 12.5 : 14} l2.6,2.6 l5,-5.6" fill="none" stroke="${idc}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`;
      const lead = `<tspan font-size="12" font-weight="700" fill="${idc}" style="font-variant-numeric:tabular-nums">${esc(it.idLine)}</tspan>  `;
      svg += `<text x="23" y="${it.depth ? 17 : 19}" font-size="${it.fs}" fill="${ink}">${lead}${esc(it.line)}</text>`;
      svg += `</g>`;
      if (!rest && !it.depth) stubs.push({ x0: x + it.w, y: yy + Math.min(it.rh / 2, 15) });
    }
    if (stubs.length) {
      const sy = P.y + Math.min(GROUP_ANCHOR, P.h / 2);
      const attrs = `data-group="1" data-to="${esc(grp.targets.join(" "))}" data-items="${esc(grp.ids.join(" "))}"`;
      for (const sb of stubs) svg += `<path class="done-stub" ${attrs} d="M${sb.x0},${sb.y} H${spineX}"/>`;
      const ys = [...stubs.map(sb => sb.y), sy];
      if (Math.max(...ys) - Math.min(...ys) > 0.5) svg += `<path class="done-stub" ${attrs} d="M${spineX},${Math.min(...ys)} V${Math.max(...ys)}"/>`;
    }
  }

  // Cards: white body, a status stripe and badge, title, what it waits for, cards in other groups, owner.
  let cardIdx = 0;
  for (const L of lanes) for (const n of L.live) {
    const at = pos[n.id];
    if (!at) continue;
    const { st, titleLines, wait, refLines, ownerLines, h } = info[n.id];
    svg += `<g class="node-g" data-id="${esc(n.id)}" data-state="${esc(n.state)}" data-col="${esc(n.col)}" transform="translate(${at.x},${at.y})"><title>${esc(n.id + " " + n.title + (n.stale ? " · " + n.stale : ""))}</title>`;
    const { px } = CM;
    svg += `<rect class="card-body" width="${cardW}" height="${h}" rx="7" fill="#fff" stroke="${INK.hair}" stroke-width="1"/>`;
    const cid = `lc${cardIdx++}`;
    svg += `<clipPath id="${cid}"><rect width="${cardW}" height="${h}" rx="7"/></clipPath>`;
    svg += `<rect class="stripe" x="0" y="0" width="3" height="${h}" fill="${n.state === "open" ? INK.hair : st.border}" clip-path="url(#${cid})"/>`;
    // One status badge at the right of the id row; a stalled wip card adds its idle hours just left of it (D8).
    const badge = (cls, x, w, fill, stroke, ink, label) =>
      `<rect class="${cls}" x="${x}" y="${CM.badgeY}" width="${w}" height="${CM.badgeH}" rx="${CM.badgeH / 2}" fill="${fill}"${stroke ? ` stroke="${stroke}"` : ""}/>` +
      `<text class="${cls}-text" x="${x + w / 2}" y="${CM.badgeY + CM.badgeH - 4.5}" font-size="${CM.badgeFs}" font-weight="700" fill="${ink}" text-anchor="middle">${esc(label)}</text>`;
    const plain = n.state === "open" || n.state === "cancelled";
    const label = stateLabel(n), bw = Math.round(16 + textW(label, CM.badgeFs)), bx = cardW - 9 - bw;
    svg += badge("badge", bx, bw, plain ? INK.chip : st.border, plain ? INK.hair : "", plain ? INK.body : "#fff", label);
    let tagX = bx;
    if (n.stale) {
      const sw = Math.round(16 + textW(n.stale, CM.badgeFs));
      tagX = bx - 5 - sw;
      svg += badge("stale-tag", tagX, sw, ACCENT.stale_badge_fill, STYLE.failed.border, ACCENT.stale_badge_text, n.stale);
    }
    const gate = n.kind === "gate", idLead = n.kind === "gate" ? `<tspan fill="${STYLE.waiting_gate.border}">◆ </tspan>` : "";
    const idRoom = tagX - 6 - px - (gate ? textW("◆ ", FS.id) : 0);
    svg += `<text x="${px}" y="${CM.idY}" font-size="${FS.id}" font-weight="700" fill="${INK.soft}" style="font-variant-numeric:tabular-nums">${idLead}${esc(clipText(n.id, idRoom, FS.id))}</text>`;
    titleLines.forEach((t, i) => {
      svg += `<text x="${px}" y="${CM.titleY + i * FS.tlh}" font-size="${FS.title}" font-weight="700" fill="${INK.strong}">${esc(t)}</text>`;
    });
    if (wait) {
      svg += `<rect class="wait-mark" x="${px}" y="${wait.top}" width="2" height="${(wait.whatLines.length - 1) * CM.waitLh + 13}" rx="1" fill="${ACCENT.hold_label}"/>`;
      wait.whatLines.forEach((t, i) => {
        svg += `<text x="${px + 7}" y="${wait.top + 11 + i * CM.waitLh}" font-size="${CM.waitFs}" fill="${INK.body}">${esc(t)}</text>`;
      });
    }
    for (const rl of refLines) {
      if (rl.lead) {
        const [mark, ...restLead] = rl.lead.split(" ");
        svg += `<text class="xref" x="${px}" y="${rl.y}" font-size="${CM.refFs}" fill="${INK.body}"><tspan fill="${rl.r.block ? EDGE.block : rl.r.done ? EDGE.done : INK.faint}" font-weight="700">${mark}</tspan> <tspan font-weight="600">${esc(restLead.join(" ").trim())}</tspan>  <tspan fill="${INK.faint}">${esc(rl.line)}</tspan></text>`;
      } else {
        svg += `<text class="xref" x="${px + rl.indent}" y="${rl.y}" font-size="${CM.refFs}" fill="${INK.faint}">${esc(rl.line)}</text>`;
      }
    }
    ownerLines.forEach((o, i) => {
      svg += `<text x="${px}" y="${h - 10 - (ownerLines.length - 1 - i) * CM.ownerLh}" font-size="${FS.owner}" fill="${INK.soft}">${esc(o)}</text>`;
    });
    svg += `</g>`;
  }
  svg += `<g id="laneFrozen"><rect x="0" y="0" width="${FROZEN_W}" height="${svgH}" fill="${INK.board}"/>${fz}`;
  svg += `<line class="fz-edge" x1="${FROZEN_W}" y1="0" x2="${FROZEN_W}" y2="${svgH}" stroke="${INK.hair}"/></g>`;
  svg += `</svg>`;

  // Mount: header strip with hint and legend, the board, scroll sync, drag to pan, selection.
  const strip = document.getElementById("dagHead");
  strip.innerHTML = `<div class="lh-bar"><span class="lh-hint">${esc(T("dag_hint"))} · ${esc(T("dag_hint_keys"))}</span><span class="lh-legend">${legendHtml}</span></div><div class="lh-cols">${hsvg}</div>`;
  const keepLeft = wrap.scrollLeft || 0;
  wrap.innerHTML = svg;
  wrap.dataset.frozen = FROZEN_W;
  laneCols = [doneX, ...Array.from({ length: nCols }, (_, i) => colX(i))];
  laneTops = lanes.map(L => L.top);
  const cols = strip.querySelector(".lh-cols");
  const topBar = document.getElementById("dagTopScroll");
  topBar.firstElementChild.style.width = svgW + "px";
  const fzBody = wrap.querySelector("#laneFrozen"), fzHead = strip.querySelector("#laneFrozenHead");
  // The board and the top bar mirror each other. Each ignores, once, the echo of a position it was given,
  // so neither pulls back a smooth scroll the other is still running.
  let echoTop = null, echoWrap = null;
  const mirror = (to, left) => {
    const before = to.scrollLeft;
    if (before === left) return null;
    to.scrollLeft = left;
    return to.scrollLeft !== before ? to.scrollLeft : null;
  };
  const place = () => {
    const left = wrap.scrollLeft || 0;
    if (cols) cols.scrollLeft = left;
    const t = `translate(${left},0)`;
    for (const g of [fzBody, fzHead]) if (g) g.setAttribute("transform", t);
    wrap.classList.toggle("scrolled", left > 0);
    strip.classList.toggle("scrolled", left > 0);
  };
  wrap.onscroll = () => {
    const left = wrap.scrollLeft || 0;
    if (left === echoWrap) echoWrap = null;
    else echoTop = mirror(topBar, left);
    place();
  };
  topBar.onscroll = () => {
    const left = topBar.scrollLeft;
    if (left === echoTop) { echoTop = null; return; }
    echoWrap = mirror(wrap, left);
  };
  wrap.scrollLeft = keepLeft;
  topBar.scrollLeft = wrap.scrollLeft || 0;
  place();
  const canPan = wrap.scrollWidth > wrap.clientWidth + 1;
  wrap.classList.toggle("can-pan", canPan);
  // Drag the empty board sideways. The board captures the pointer, so a release anywhere ends the drag;
  // touch keeps the browser's own scrolling.
  const endDrag = () => {
    if (!laneDrag) return;
    laneDragMoved = laneDrag.moved;
    laneDrag = null;
    wrap.classList.remove("grabbing");
    setTimeout(() => { laneDragMoved = false; }, 0);
  };
  wrap.onpointerdown = ev => {
    if (ev.pointerType === "touch" || ev.button !== 0 || ev.target.closest(".node-g, .fold")) return;
    if (wrap.scrollWidth <= wrap.clientWidth + 1) return;
    laneDrag = { id: ev.pointerId, x: ev.clientX, left: wrap.scrollLeft, moved: false };
    try { wrap.setPointerCapture(ev.pointerId); } catch (_) { /* a synthetic pointer cannot be captured */ }
    wrap.classList.add("grabbing");
    if (!selectedId) laneMark(null);
    ev.preventDefault();
  };
  wrap.onpointermove = ev => {
    if (!laneDrag || ev.pointerId !== laneDrag.id) return;
    if (!(ev.buttons & 1)) { endDrag(); return; }
    const dx = ev.clientX - laneDrag.x;
    if (Math.abs(dx) > 3) laneDrag.moved = true;
    wrap.scrollLeft = laneDrag.left - dx;
  };
  wrap.onpointerup = endDrag;
  wrap.onpointercancel = endDrag;
  wrap.onlostpointercapture = endDrag;
  wrap.querySelectorAll(".node-g").forEach(el => {
    el.addEventListener("click", ev => { ev.stopPropagation(); if (!laneDragMoved) selectNode(el.dataset.id); });
    el.addEventListener("mouseenter", () => { if (!selectedId && !laneDrag) laneMark(el.dataset.id); });
    el.addEventListener("mouseleave", () => { if (!selectedId && !laneDrag) laneMark(null); });
  });
  wrap.querySelectorAll(".fold").forEach(el => {
    el.addEventListener("click", ev => { ev.stopPropagation(); if (!laneDragMoved) laneFold(el.dataset.fold, true); });
    el.addEventListener("keydown", ev => {
      if (ev.key !== "Enter" && ev.key !== " ") return;
      ev.preventDefault();
      ev.stopPropagation();
      laneFold(el.dataset.fold, true);
    });
  });
  wrap.onclick = ev => {
    if (laneDragMoved || !selectedId) return;
    if (!(ev.target.closest && ev.target.closest(".node-g"))) clearSelection();
  };
  laneLaidW = wrap.clientWidth || 0;
  // 12. A selected card that this scope no longer draws (e.g. "active only" hid it) is deselected; a folded one stays.
  if (selectedId && BY_ID[selectedId] && !BY_ID[selectedId].isGroup && !laneFoldOf[selectedId] && wrap.querySelector
      && !wrap.querySelector(`.node-g[data-id="${CSS.escape(selectedId)}"]`) && wrap.querySelector(".node-g")) {
    clearSelection();
    return;
  }
  applySelectionHighlight();
  // The panel shows only while it is open; a selection alone (tree row, other view) keeps it shut.
  laneDetailFill(detailOpen() ? selectedId : null);
}

// Drag state of the board (see renderDag); where each column and each lane starts.
let laneDrag = null, laneDragMoved = false, laneCols = [], laneTops = [];
// Folds of finished work (D14): the ones opened, and which fold holds each folded card in the last drawing.
const laneOpen = new Set();
let laneFoldOf = {};
function laneFold(key, refocus) {
  if (laneOpen.has(key)) laneOpen.delete(key); else laneOpen.add(key);
  renderDag();
  if (!refocus) return;
  const el = document.querySelector(`#dagWrap .fold[data-fold="${CSS.escape(key)}"]`);
  if (el && el.focus) el.focus({ preventScroll: true });
}
// A finished card picked on the board or in the detail panel opens the fold that holds it.
function laneReveal(id) {
  const key = laneFoldOf[id];
  if (!key || laneOpen.has(key)) return false;
  laneOpen.add(key);
  return true;
}
// Keys: Escape closes the selection. Arrow keys move the view, a column or a lane at a time, only after the DAG or its
// detail panel was last clicked and while the board is on screen; the selection stays. The tree, the search box and
// the rest of the page keep their own keys.
let laneKeysOn = false, laneAim = { x: null, y: null, t: 0 };
if (document.addEventListener) {
  document.addEventListener("pointerdown", ev => { laneKeysOn = !!(ev.target && ev.target.closest && ev.target.closest("#dagPanel, #laneDetail")); }, true);
  document.addEventListener("keydown", laneKeydown);
}
function laneKeydown(ev) {
  if (ev.key === "Escape") { if (selectedId) clearSelection(); return; }
  if (!laneKeysOn || ev.defaultPrevented || ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
  const t = ev.target;
  if (t && t.closest && t.closest("input, textarea, select, [contenteditable]")) return;
  if (document.getElementById("dagPanel").open === false) return;
  const moved = ev.key === "ArrowRight" ? laneScrollCol(1) : ev.key === "ArrowLeft" ? laneScrollCol(-1)
    : ev.key === "ArrowDown" ? laneScrollLane(1) : ev.key === "ArrowUp" ? laneScrollLane(-1) : false;
  if (moved) ev.preventDefault();
}
// While a smooth scroll is still running, the next key steps on from where it is going, not from where it is.
function laneFrom(axis, now) {
  return Date.now() - laneAim.t < 700 && laneAim[axis] !== null ? laneAim[axis] : now;
}
function laneAimAt(axis, value) {
  laneAim = { x: axis === "x" ? value : null, y: axis === "y" ? value : null, t: Date.now() };
}
// The board on screen: some of it between the sticky header and the bottom of the window.
function laneOnScreen(wrap) {
  if (!wrap.getBoundingClientRect || typeof window === "undefined") return false;
  const r = wrap.getBoundingClientRect();
  return r.bottom > 80 && r.top < (window.innerHeight || 0) - 80;
}
// Left and right: the next column start beside the frozen WBS column.
function laneScrollCol(dir) {
  const wrap = document.getElementById("dagWrap");
  if (!wrap || !(wrap.scrollWidth > wrap.clientWidth + 1) || !laneOnScreen(wrap)) return false;
  const frozen = +(wrap.dataset.frozen || 0), left = laneFrom("x", wrap.scrollLeft || 0), max = wrap.scrollWidth - wrap.clientWidth;
  const stops = laneCols.map(x => Math.max(0, Math.min(max, x - frozen - 12)));
  const next = dir > 0 ? stops.find(s => s > left + 2) : stops.slice().reverse().find(s => s < left - 2);
  if (next === undefined) return false;
  laneAimAt("x", next);
  if (wrap.scrollTo) wrap.scrollTo({ left: next, behavior: "smooth" }); else wrap.scrollLeft = next;
  return true;
}
// Up and down: the next lane top just under the sticky header. Past the first or last lane the page scrolls as usual.
function laneScrollLane(dir) {
  const wrap = document.getElementById("dagWrap");
  if (!wrap || !laneTops.length || !laneOnScreen(wrap)) return false;
  const head = document.getElementById("dagHead").offsetHeight || 0;
  const base = wrap.getBoundingClientRect().top + window.scrollY - head - 4;
  const y = laneFrom("y", window.scrollY);
  const stops = laneTops.map(top => Math.max(0, Math.round(base + top)));
  const next = dir > 0 ? stops.find(s => s > y + 2) : stops.slice().reverse().find(s => s < y - 2);
  if (next === undefined) return false;
  laneAimAt("y", next);
  window.scrollTo({ top: next, behavior: "smooth" });
  return true;
}
// Cards are sized for the width the board had when drawn; draw again once that width changes
// (a window resize, or reopening a panel that was closed while something redrew the board).
let laneLaidW = 0, laneRefitQueued = false;
function laneRefit() {
  if (laneRefitQueued) return;
  laneRefitQueued = true;
  const run = () => {
    laneRefitQueued = false;
    const wrap = document.getElementById("dagWrap");
    if (wrap && wrap.clientWidth && wrap.clientWidth !== laneLaidW) renderDag();
  };
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(run); else run();
}
if (typeof window !== "undefined" && window.addEventListener) window.addEventListener("resize", laneRefit);
document.getElementById("dagPanel").addEventListener("toggle", laneRefit);

function clearSelection() {
  selectedId = null;
  applySelectionHighlight();
  laneDetail(null);
}

// A finished-work connector belongs to a chain when a card it unlocks is upstream, or one of its items is downstream.
function laneFixGroups(id) {
  const ups = id ? collectReach(id, UP) : new Set(), downs = id ? collectReach(id, DOWN) : new Set();
  document.querySelectorAll('#dagWrap [data-group="1"]').forEach(el => {
    el.classList.remove("up", "down", "dim");
    if (!id) return;
    const tos = (el.dataset.to || "").split(" "), items = (el.dataset.items || "").split(" ");
    if (tos.some(t => t === id || ups.has(t))) el.classList.add("up");
    else if (items.some(x => x === id || downs.has(x))) el.classList.add("down");
    else el.classList.add("dim");
  });
  // A folded line takes the mark of the cards it stands for.
  document.querySelectorAll("#dagWrap .fold").forEach(el => {
    el.classList.remove("up", "down", "dim");
    if (!id) return;
    const items = (el.dataset.items || "").split(" ");
    el.classList.add(items.some(x => ups.has(x)) ? "up" : items.some(x => x === id || downs.has(x)) ? "down" : "dim");
  });
}

// Hover preview: the same marks as a selection, without opening the panel.
function laneMark(id) {
  const ups = id ? collectReach(id, UP) : new Set(), downs = id ? collectReach(id, DOWN) : new Set();
  document.querySelectorAll("#dagWrap .node-g").forEach(el => {
    const x = el.dataset.id;
    el.classList.remove("sel", "up", "down", "dim");
    if (id) el.classList.add(x === id ? "sel" : ups.has(x) ? "up" : downs.has(x) ? "down" : "dim");
  });
  document.querySelectorAll("#dagWrap .edge-p").forEach(el => {
    const fr = el.dataset.from, to = el.dataset.to;
    el.classList.remove("up", "down", "dim");
    if (!id) return;
    const isUp = (to === id || ups.has(to)) && (ups.has(fr) || fr === id);
    const isDown = (fr === id || downs.has(fr)) && (downs.has(to) || to === id);
    el.classList.add(isUp ? "up" : isDown ? "down" : "dim");
  });
  laneFixGroups(id);
}

// Detail panel docked on the right; the board narrows so nothing is covered.
function laneDetail(id) {
  const open = !!(id && BY_ID[id]);
  const was = detailOpen();
  if (document.body && document.body.classList) document.body.classList.toggle("lane-detail-open", open);
  if (detailOpen() !== was) renderDag(); else laneDetailFill(open ? id : null);
  if (open) laneCenter(id);
}
// Bring the selected card to the middle of what is visible below the sticky header.
function laneCenter(id) {
  const el = document.querySelector(`#dagWrap .node-g[data-id="${CSS.escape(id)}"]`);
  if (!el || !el.getBoundingClientRect) return;
  const wrap = document.getElementById("dagWrap"), r = el.getBoundingClientRect(), w = wrap.getBoundingClientRect();
  const frozen = +(wrap.dataset.frozen || 0);
  if (wrap.scrollWidth > wrap.clientWidth) wrap.scrollLeft += (r.left + r.width / 2) - (w.left + frozen + (w.width - frozen) / 2);
  const top = document.getElementById("dagHead").offsetHeight || 0;
  window.scrollTo({ top: Math.max(0, window.scrollY + (r.top + r.height / 2) - (top + (window.innerHeight - top) / 2)), behavior: "smooth" });
}
function laneDetailFill(id) {
  const panel = document.getElementById("laneDetail");
  if (!panel) return;
  if (!id || !BY_ID[id]) { panel.hidden = true; panel.innerHTML = ""; panel.dataset.id = ""; return; }
  const n = BY_ID[id];
  const isDone = m => m.status === "done" || m.status === "cancelled";
  const styleOf = m => isDone(m) ? STYLE.done : (STYLE[m.state] || STYLE.open);
  const st = styleOf(n);
  const where = isDone(n) ? T("gantt_done") : n.col === "hold" ? T("gantt_hold") : (n.wave !== null && n.wave !== undefined ? T("dag_wave", { k: n.wave }) : "");
  const kind = UI["kind_" + n.kind] || "";
  const meta = [BY_ID[laneTop(id)] && BY_ID[laneTop(id)].isGroup ? BY_ID[laneTop(id)].title : "", where, kind, n.owner].filter(Boolean);
  const ups = UP[id] || [], downs = DOWN[id] || [];
  const openUps = ups.filter(x => BY_ID[x] && !isDone(BY_ID[x]));
  const doneUps = ups.filter(x => BY_ID[x] && isDone(BY_ID[x]));
  // Cards that finishing this one makes startable: `wbs.py unblocks`, the same judgment as the R2 list.
  const frees = n.frees || [];
  const chip = x => `<button class="ld-chip" type="button" data-go="${esc(x)}">${esc(x)}</button>`;
  let tone = "wait", headTxt = "", body = "";
  if (isDone(n)) { tone = "done"; headTxt = T("state_done"); }
  else if (n.state === "blocked" || n.state === "failed") {
    tone = "stuck"; headTxt = T(n.state === "failed" ? "state_failed" : n.reason && n.reason !== "stuck" ? "state_" + n.reason : "state_blocked");
    if (waitWhat(n)) body = `<span class="ld-lbl">${esc(T("detail_waits_for"))}</span>${esc(waitWhat(n))}`;
    else if (openUps.length) body = `<span class="ld-lbl">${esc(T("detail_open_before"))}</span>${openUps.map(chip).join("")}`;
  } else if (n.state === "wip") { tone = "wip"; headTxt = T("state_wip"); }
  else if (n.ready || n.readyGate) { tone = "ready"; headTxt = T(n.readyGate ? "state_ready_gate" : "state_ready"); }
  else if (openUps.length) { headTxt = T("state_waits", { n: openUps.length }); body = openUps.map(chip).join(""); }
  else headTxt = T("state_idle");
  const freeLine = !isDone(n) && frees.length ? `<div class="ld-free"><span class="ld-lbl">${esc(T("detail_frees"))}</span>${frees.map(chip).join("")}</div>` : "";
  const item = (x, note) => {
    const m = BY_ID[x];
    if (!m) return "";
    const ms = styleOf(m), done = isDone(m);
    const mark = done ? `<b class="ld-ck">✓</b>` : `<i style="background:${ms.border}"></i>`;
    return `<button class="ld-item${done ? " done" : ""}" type="button" data-go="${esc(x)}">${mark}<span class="ld-iid">${esc(x)}</span><span class="ld-it">${esc(m.title)}${note ? `<em>${esc(note)}</em>` : ""}</span><span class="ld-is">${esc(done ? ms.label : stateLabel(m))}</span></button>`;
  };
  const learnHtml = l => {
    if (!l) return "";
    const chk = (c, lbl) => c ? `<p>${lbl ? `<b>${esc(T(lbl))}</b> ` : ""}${esc(c.q)} → ${esc(c.pick)} (${esc(T(c.ok ? "learn_right" : "learn_wrong"))})${c.fix ? ` · ${esc(T("learn_fix"))}: ${esc(c.fix)}` : ""}</p>` : "";
    const notes = l.notes.map(([k, t, s]) => `<dt>${esc(k)}</dt><dd>${esc(t)}<small> ${esc(T("learn_said"))}: ${esc(s)}</small></dd>`).join("");
    return `<p><b>${esc(l.state)}</b></p>${chk(l.check, "")}${chk(l.recheck, "learn_again")}${notes ? `<dl>${notes}</dl>` : ""}`;
  };
  const section = (key, html) => html ? `<section class="ld-sec2"><h4>${esc(T(key))}</h4>${html}</section>` : "";
  const text = v => v ? `<p>${esc(v)}</p>` : "";
  const list = arr => (arr && arr.length) ? `<ul>${arr.map(v => `<li>${esc(v)}</li>`).join("")}</ul>` : "";
  const facts = [["fact_verifier", n.verifier], ["fact_pr", n.pr], ["fact_branch", n.branch], ["fact_workspace", n.workspace],
    ["fact_resources", (n.resources || []).join(", ")], ["fact_area", n.area], ["fact_artifact", n.artifact], ["fact_commit", n.commit],
    ["fact_approved", n.approvedBy]].filter(([, v]) => v);
  const none = `<div class="ld-none">${esc(T("detail_none"))}</div>`;
  const html = `
    <div class="ld-top"><span class="ld-id">${esc(id)}</span><span class="ld-st"><i style="background:${st.border}"></i>${esc(isDone(n) ? st.label : stateLabel(n))}</span><button class="ld-x" type="button" aria-label="${esc(T("detail_close"))}">×</button></div>
    <div class="ld-title">${esc(n.title)}</div>
    ${meta.length ? `<div class="ld-meta">${meta.map(esc).join('<span class="ld-dot">·</span>')}</div>` : ""}
    <div class="ld-state ${tone}"><div class="ld-head">${esc(headTxt)}</div>${body ? `<div class="ld-body">${body}</div>` : ""}${freeLine}</div>
    <div class="ld-flow">
      <div class="ld-sec">${esc(T("detail_from"))} <span>${ups.length}</span></div>
      ${ups.length ? openUps.map(x => item(x)).join("") + doneUps.map(x => item(x)).join("") : none}
      <div class="ld-arrow">↓</div>
      <div class="ld-self"><i style="background:${st.border}"></i><span class="ld-iid">${esc(id)}</span><span class="ld-it">${esc(n.title)}</span></div>
      <div class="ld-arrow">↓</div>
      <div class="ld-sec">${esc(T("detail_to"))} <span>${downs.length}</span></div>
      ${downs.length ? downs.map(x => item(x, frees.includes(x) ? T("detail_only_this") : "")).join("") : none}
    </div>
    ${section("detail_acceptance", text(n.acceptance))}
    ${section("detail_notes", text(n.notes))}
    ${section("detail_decisions", list((n.decisions || []).map(d => d.id + " " + d.pick)))}
    ${section("detail_evidence", list(n.evidence))}
    ${section("detail_risk", text(n.risk))}
    ${section("detail_learn", learnHtml(n.learn))}
    ${facts.length ? `<section class="ld-sec2"><h4>${esc(T("detail_facts"))}</h4><dl>${facts.map(([k, v]) => `<dt>${esc(T(k))}</dt><dd>${esc(v)}</dd>`).join("")}</dl></section>` : ""}`;
  const keep = panel.dataset.id === id ? panel.scrollTop : 0;
  panel.dataset.id = id;
  panel.innerHTML = html;
  panel.hidden = false;
  panel.scrollTop = keep;
  const close = panel.querySelector(".ld-x");
  if (close) close.onclick = clearSelection;
  panel.querySelectorAll("[data-go]").forEach(b => { b.onclick = () => selectNode(b.dataset.go); });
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
  if (detailOpen()) laneDetailFill(id);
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
  tr.addEventListener("click", () => { goView("dag"); focusNode(tr.dataset.focus); });
});
"""

_JS_VIEWS = r"""
// Two views (V1): 진행 보드 (summary, ready queue, Gantt) and DAG·상세 (board, detail panel, tree, alerts).
let viewShown = "";
// Inside another page's frame (a project board with its own menu), open DAG·상세 without this header.
const viewEmbedded = (() => {
  try { return typeof window !== "undefined" && window.top !== undefined && window.self !== window.top; } catch (e) { return true; }
})();
if (viewEmbedded) document.getElementById("pageHead").hidden = true;
function hashView() { return viewEmbedded || (typeof location !== "undefined" && location.hash === "#dag") ? "dag" : "board"; }
function showView(name) {
  const dag = name === "dag", changed = viewShown !== name;
  viewShown = name;
  document.getElementById("boardView").hidden = dag;
  document.getElementById("dagView").hidden = !dag;
  document.getElementById("boardHero").hidden = dag;
  document.querySelectorAll("#viewNav a").forEach(a => {
    if (a.dataset.view === name) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
  if (!dag && detailOpen()) laneDetail(null);
  // The board was drawn while hidden; fit it to the width it has now.
  if (dag) laneRefit();
  return changed;
}
// Switch without a hashchange round trip, so a caller can scroll to what it shows next.
function goView(name) {
  if (typeof history !== "undefined" && history.pushState && hashView() !== name) history.pushState(null, "", name === "dag" ? "#dag" : "#board");
  showView(name);
}
if (typeof window !== "undefined" && window.addEventListener) {
  window.addEventListener("hashchange", () => { if (showView(hashView())) window.scrollTo(0, 0); });
  window.addEventListener("popstate", () => showView(hashView()));
}
showView(hashView());
"""


def _decision_log(meta: dict[str, Any]) -> list[dict[str, Any]]:
    """Show decision history, including withdrawals, without changing the canonical records."""
    entries = [d for d in (meta.get("user_decisions") or [])
               if isinstance(d, dict) and (d.get("schema_version") == 1 or "chosen" in d)]
    successors = {d["supersedes"]: d.get("id") for d in entries if d.get("supersedes")}
    return [{**d, "_superseded_by": successors.get(d.get("id"))} for d in entries]


def _decision_pick(d: dict[str, Any]) -> str:
    if d.get("action") == "withdraw":
        pick = _t("dec_withdrawn")
    else:
        key = str(d.get("chosen"))
        label = next((str(o.get("label")) for o in d.get("options") or [] if isinstance(o, dict) and o.get("key") == key), key)
        pick = key if label == key else f"{key}. {label}"
    if d.get("comment"):
        pick = f"{pick} ({d['comment']})"
    if d.get("supersedes"):
        pick += " · " + _t("dec_supersedes", id=d["supersedes"])
    if d.get("_superseded_by"):
        pick += " · " + _t("dec_superseded", id=d["_superseded_by"])
    return pick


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
        extra = f"뒤 사슬 {info['ready_chain'][x]}" + (f", 겹침:{','.join(pipe)}" if pipe else "")
        ready_items.append(f"`{x}`({extra})")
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
        lines.append(f"| 승인 대기 (`waiting_gate` / `ready_gate`) | {gate_cell} |")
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
    for reason, ids in _blocked_by_reason(by_id, info).items():
        lines.append(f"| {_t('wait_' + reason)} (`blocked`) | " + ", ".join(f"`{x}`" for x in ids) + " |")
    failed_ids = [t["id"] for t in info["troubled"] if t["status"] == "failed"]
    if failed_ids:
        lines.append(f"| {_t('kpi_failed')} (`failed`) | " + ", ".join(f"`{x}`" for x in failed_ids) + " |")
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
    if plan["by_wave"] or plan["hold"]:
        lines += ["### Wave 배치 (남은 작업)", "", "| Wave | 카드 |", "| --- | --- |"]
        for wave, ids in plan["by_wave"].items():
            lines.append(f"| {_wave_title(wave, plan['current'])} | " + ", ".join(f"`{x}`" for x in ids) + " |")
        if plan["hold"]:
            lines.append(
                f"| {_t('gantt_hold')} ({len(plan['hold'])}장) | " + ", ".join(f"`{x}`" for x in plan["hold"]) + " |"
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

    log = _decision_log(meta)
    if log:
        lines += ["## 6. 결정 기록", "", "| 번호 | 시각 | 질문 | 선택 | 영향 카드 |", "| --- | --- | --- | --- | --- |"]
        for d in log:
            aff = ", ".join(f"`{x}`" for x in d.get("affects") or []) or "-"
            lines.append(f"| `{d.get('id')}` | {d.get('at') or '-'} | {_md_cell(d.get('question'))} | {_md_cell(_decision_pick(d))} | {aff} |")
        lines.append("")

    # Section 7: understanding checks on done cards (K3)
    learning = info.get("learning") or {}
    if info.get("learn_on") and any(learning.get(k) for k in LEARN_STATES):
        counts = " · ".join(f"{_t('learn_' + k)} {len(learning[k])}" for k in LEARN_STATES)
        lines += [f"## 7. {_t('learn_title')}", "", counts, "",
                  f"| 카드 | 상태 | {_t('learn_what')} | {_t('learn_why')} |", "| --- | --- | --- | --- |"]
        for nid in order:
            n = by_id[nid]
            state = _learn_state(n, learning)
            if not state:
                continue
            notes = (n.get("learn") or {}).get("notes") or {}
            cell = lambda f: _md_cell(notes[f].get("text", "")) if isinstance(notes.get(f), dict) else "-"
            lines.append(f"| `{nid}` {_md_cell(_text(n.get('title')))} | {_t('learn_' + state)} | {cell('what')} | {cell('why')} |")
        lines.append("")

    return "\n".join(lines)


def _learn_payload(n: dict[str, Any], info: dict[str, Any]) -> dict[str, Any] | None:
    """Detail-panel data for a done leaf (K2); None when the feature is off or the card is not done."""
    state = _learn_state(n, info.get("learning") or {})
    if not info.get("learn_on") or not state:
        return None
    learn = n.get("learn") or {}
    out: dict[str, Any] = {"state": _t("learn_" + state)}
    for key in ("check", "recheck"):
        c = learn.get(key)
        if isinstance(c, dict):
            out[key] = {"q": c.get("question", ""), "pick": (c.get("options") or {}).get(c.get("chosen"), ""),
                        "ok": bool(c.get("correct")), "fix": c.get("correction", "")}
    notes = learn.get("notes") or {}
    out["notes"] = [[_t("learn_" + f), notes[f].get("text", ""), notes[f].get("said", "")] for f in ("what", "why", "else") if isinstance(notes.get(f), dict)]
    return out


def render_html(data: dict[str, Any], info: dict[str, Any], source_label: str = "wbs.json") -> str:
    """Render a zero-dependency, standalone offline interactive HOTL WBS+DAG dashboard."""
    meta = wbs.get_meta(data)
    dec_log = _decision_log(meta)
    raw_nodes = data.get("nodes") or []
    pmap = wbs.compute_parent_map(raw_nodes)
    nodes = wbs.tree_order(raw_nodes, pmap)
    lids = set(info["leaf_ids"])
    ready_tasks_set = set(info["ready_tasks"])
    ready_gates_set = set(info["ready_gates"])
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
        else:
            col = "wave"
        stale_row = stale_map.get(nid)
        payload_nodes.append({
            "id": nid,
            "title": _text(n.get("title")),
            "parent": pmap.get(nid) or "",
            "depth": _node_depth(nid, pmap),
            "isGroup": is_grp,
            "kind": n.get("kind") or ("group" if is_grp else "task"),
            "status": st,
            "ready": (not is_grp) and st == "open" and (nid in ready_tasks_set),
            "readyGate": (not is_grp) and st == "open" and (nid in ready_gates_set),
            "pipelined": info["pipelined_ready"].get(nid, []),
            "frees": [] if is_grp else info["frees"].get(nid, []),
            "wave": plan["wave_of"].get(nid),
            "col": col,
            "state": "" if is_grp else _dag_state(
                st, n.get("kind") or "task", st == "open" and nid in ready_tasks_set, st == "open" and nid in ready_gates_set
            ),
            "order": idx,
            "rank": 6 if is_grp else _card_rank(st, nid, ready_tasks_set, ready_gates_set),
            "reason": _wait_reason(n) if st == "blocked" else "",
            "stale": None if stale_row is None else _stale_text(stale_row),
            "after": elist,
            "owner": _text(n.get("owner")),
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
            "decisions": [{"id": d.get("id"), "pick": _decision_pick(d)} for d in dec_log if nid in (d.get("affects") or [])],
            "commit": n.get("commit") or "",
            "notes": n.get("notes") or "",
            "risk": n.get("risk") or "",
            "learn": _learn_payload(n, info),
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

    # At most five cards, each a big number with faint sub-lines; stalled wip is the red one (W2, D8).
    def kpi(label: str, value: str, tone: str, subs: list[str], extra: str = "") -> str:
        sub = "".join(f'<div class="sub">{x}</div>' for x in subs)
        return (f'<div class="kpi"{extra}><div class="lbl">{_esc(label)}</div>'
                f'<div class="val" style="color:{tone}">{value}</div>{sub}</div>')

    kpi_cards = [
        f'<div class="kpi kpi-progress"><div class="lbl">{_esc(_t("kpi_progress"))}</div><div class="val">{c["done"]}/{info["active_total"]} <span class="pct">({info["progress_pct"]}%)</span></div><div class="pbar"><span></span></div></div>',
        kpi(_t("kpi_ready"), str(len(info["ready_tasks"])), "var(--ready)", []),
    ]

    def pair(k: str, v: int) -> str:
        return f'<span class="nw">{_esc(k)} {v}</span>'

    wip_subs = [f'<span class="kpi-stale">{pair(_t("kpi_stale"), len(stale_map))}</span>'] if stale_map else []
    if info["clashes"]:
        wip_subs.append(pair(_t("kpi_clash"), len(info["clashes"])))
    kpi_cards.append(kpi(_t("kpi_wip"), str(c["wip"]), "var(--wip)", wip_subs, ' data-kpi="wip"'))
    gate_n = len(info["waiting_gate"]) + len(info["ready_gates"])
    if gate_n:
        kpi_cards.append(kpi(_t("kpi_gate"), str(gate_n), "var(--gate)", []))
    by_id = {n["id"]: n for n in raw_nodes}
    parts = [(_t("kpi_" + r), len(ids)) for r, ids in _blocked_by_reason(by_id, info).items()]
    failed_n = sum(1 for t in info["troubled"] if t["status"] == "failed")
    if failed_n:
        parts.append((_t("kpi_failed"), failed_n))
    if parts:
        subs = [" · ".join(pair(k, v) for k, v in parts)]
        if info["star_wait_warnings"]:
            subs.append(pair(_t("kpi_star"), len(info["star_wait_warnings"])))
        kpi_cards.append(kpi(_t("kpi_blocked"), str(sum(v for _, v in parts)), "var(--warn)", subs, ' data-kpi="blocked"'))
    queue_html = _ready_queue_html(nodes, pmap, info)

    axis_html = ""
    if meta.get("axis") or meta.get("unknowns"):
        lists = "".join(
            f'<div><h3>{title}</h3><ul>' + "".join(f"<li>{_esc(x)}</li>" for x in items) + "</ul></div>"
            for title, items in (("기준 축", meta.get("axis") or []), ("미확인 전제", meta.get("unknowns") or []))
            if items
        )
        axis_html = f'<section class="meta-box mb-grid" id="metaBox">{lists}</section>'

    decisions_html = ""
    if dec_log:
        head = "".join(f"<th>{_esc(_t(k))}</th>" for k in ("dec_col_id", "dec_col_at", "dec_col_q", "dec_col_pick", "dec_col_aff"))
        rows = "".join(
            "<tr>" + "".join(f"<td>{_esc(v)}</td>" for v in (
                d.get("id"), d.get("at") or "-", d.get("question"), _decision_pick(d), ", ".join(d.get("affects") or []) or "-",
            )) + "</tr>"
            for d in dec_log
        )
        decisions_html = (
            f'<section class="meta-box" id="decisions"><h3>{_esc(_t("decisions_title"))}</h3>'
            f'<div class="table-wrap"><table><thead><tr>{head}</tr></thead><tbody>{rows}</tbody></table></div></section>'
        )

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
    learn_html = _learn_html(data, info)
    title_esc = _esc(meta.get("title") or "DAG Manager WBS")
    goal_esc = _esc(meta.get("goal") or "")
    updated_esc = _esc(_snapshot_time(meta.get("updated_at") or meta.get("as_of") or wbs.now_iso()))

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
.hero {{ background: linear-gradient(112deg, {ACCENT["header_from"]}, {ACCENT["header_to"]}); color: #f3faf5; }}
.hero-in {{ max-width: 1480px; margin: 0 auto; padding: 0 18px; box-sizing: border-box; }}
.topline {{ display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 64px; border-bottom: 1px solid #ffffff29; }}
#pageHead:has(.hero-content[hidden]) .topline {{ border-bottom-color: transparent; }}
.product {{ display: flex; align-items: center; gap: 10px; min-width: 0; font-size: 15px; font-weight: 750; letter-spacing: .035em; }}
.product-mark {{ flex: none; width: 9px; height: 9px; border-radius: 2px; background: {ACCENT["header_mark"]}; transform: rotate(45deg); }}
.hero-content {{ display: flex; align-items: flex-end; justify-content: space-between; gap: 24px; padding: 32px 0 36px; }}
.hero-content[hidden] {{ display: none; }}
h1 {{ margin: 0; font-size: clamp(36px, 4.6vw, 66px); font-weight: 820; line-height: 1.08; letter-spacing: -.068em; }}
.scope {{ margin: 12px 0 0; color: #bfd9ca; font-size: 16px; }}
.snapshot {{ flex: none; margin: 0 0 2px; color: #c6dfd1; text-align: right; }}
.snapshot span {{ display: block; margin-bottom: 5px; font-size: 12px; }}
.snapshot strong {{ display: block; color: #f1faf3; font: 600 14px ui-monospace, SFMono-Regular, Menlo, monospace; }}
.snapshot .src {{ margin: 8px 0 0; }}
.snapshot code {{ color: #f1faf3; }}
.chips {{ display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }}
.chip-meta {{ font-size: 13px; background: #ffffff14; border: 1px solid #ffffff29; border-radius: 6px; padding: 3px 8px; color: #e2f1ea; }}
.chip-meta code {{ color: #f3faf5; }}
.kpis {{ display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 14px; }}
.kpi {{ flex: 1 1 170px; max-width: 260px; min-width: 0; background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 14px 16px; }}
.kpi .lbl {{ font-size: 14px; font-weight: 600; color: #475569; word-break: keep-all; }}
.kpi .val {{ font-size: 30px; font-weight: 700; line-height: 1.2; margin-top: 6px; font-variant-numeric: tabular-nums; }}
.kpi .val .pct {{ font-size: 16px; font-weight: 600; color: var(--muted); }}
.kpi .sub {{ font-size: 12.5px; color: #94a3b8; margin-top: 4px; word-break: keep-all; line-height: 1.45; }}
.kpi .sub .nw {{ white-space: nowrap; }}
.kpi .sub .kpi-stale {{ color: var(--err); font-weight: 600; }}
.kpi.kpi-progress {{ flex: 2 1 300px; max-width: 400px; }}
.view-nav {{ display: flex; gap: 6px; flex: none; }}
.view-nav a {{ padding: 7px 14px; border: 1px solid transparent; border-radius: 8px; color: #cfebe0; font-weight: 700; font-size: 14px; text-decoration: none; white-space: nowrap; }}
.view-nav a:hover {{ background: #ffffff1f; }}
.view-nav a[aria-current="page"] {{ border-color: #a6d8bd77; background: #ffffff1a; color: #f3faf5; }}
@media print {{ .view[hidden] {{ display: block !important; }} .view-nav {{ display: none; }} }}
.pbar {{ height: 7px; background: #e2e8f0; border-radius: 99px; overflow: hidden; margin-top: 8px; }}
.pbar > span {{ display: block; height: 100%; background: {_fill_accent('@border_done@')}; width: {info['progress_pct']}%; }}
.alerts {{ display: flex; flex-direction: column; gap: 6px; margin-bottom: 14px; }}
.alert {{ padding: 8px 12px; border-radius: 8px; font-size: 14px; border: 1px solid transparent; }}
.alert.warn {{ background: var(--warn-bg); border-color: #eab308; color: #713f12; }}
.alert.err {{ background: var(--err-bg); border-color: #f87171; color: var(--err); }}
.meta-box {{ background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 10px 14px; font-size: 13.5px; color: #334155; margin-bottom: 14px; display: flex; flex-direction: column; gap: 4px; }}
.panel {{ background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 14px; margin-bottom: 14px; }}
.panel-head {{ display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 10px; }}
.panel-head h2 {{ margin: 0; font-size: 17px; }}
.controls {{ display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }}
.btn {{ border: 1px solid var(--line); background: #fff; color: var(--ink); border-radius: 7px; padding: 5px 10px; font-size: 13.5px; cursor: pointer; }}
.btn:hover {{ background: #f1f5f9; }}
.btn.active {{ background: #1e3a5f; color: #fff; border-color: #1e3a5f; }}
input.search {{ border: 1px solid var(--line); border-radius: 7px; padding: 5px 10px; font-size: 13.5px; min-width: 200px; }}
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
.table-wrap {{ overflow-x: auto; }}
table {{ width: 100%; border-collapse: collapse; font-size: 14px; min-width: 560px; }}
th {{ text-align: left; padding: 8px; border-bottom: 2px solid #cbd5e1; background: #f8fafc; font-size: 13px; color: #334155; position: sticky; top: 0; }}
td {{ padding: 7px 8px; border-bottom: 1px solid #eef2f6; vertical-align: top; }}
tr.grp td {{ background: #f1f5f9; font-weight: 700; cursor: pointer; }}
tr.leaf {{ cursor: pointer; }}
tr.leaf:hover td {{ background: #f8fafc; }}
tr.leaf.sel td {{ background: #eef4ff; }}
tr.leaf.up td {{ background: #fffbeb; }}
tr.leaf.down td {{ background: #f0f9ff; }}
tr.hidden {{ display: none; }}
.badge {{ display: inline-block; font-size: 12px; font-weight: 700; border-radius: 99px; padding: 1px 7px; white-space: nowrap; }}
.b-done {{ background: var(--done-bg); color: var(--done); }}
.b-wip {{ background: var(--wip-bg); color: var(--wip); }}
.b-open {{ background: #f1f5f9; color: #475569; }}
.b-ready {{ background: var(--ready-bg); color: var(--ready); border: 1px dashed var(--ready); }}
.b-waiting_gate {{ background: var(--gate-bg); color: var(--gate); }}
.b-blocked {{ background: var(--warn-bg); color: var(--warn); }}
.b-failed {{ background: var(--err-bg); color: var(--err); }}
.b-cancelled {{ background: #f8fafc; color: #94a3b8; text-decoration: line-through; }}
.tag {{ display: inline-block; font-size: 12px; background: #eef2f7; color: #334155; border-radius: 4px; padding: 0 5px; margin-right: 4px; }}
.tag.clash {{ background: var(--err-bg); color: var(--err); }}
code {{ font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 13px; }}
.legend {{ font-size: 13px; color: var(--muted); display: flex; flex-wrap: wrap; gap: 10px; }}
{_fill_accent(_EXTRA_CSS)}
@media (max-width: 640px) {{
  .wrap {{ padding: 12px 10px 28px; }}
  .hero-in {{ padding: 0 10px; }}
  .topline {{ flex-wrap: wrap; padding: 10px 0; }}
  .hero-content {{ display: block; padding: 22px 0 24px; }}
  .snapshot {{ margin-top: 12px; text-align: left; }}
  h1 {{ font-size: 32px; }}
  .kpi .val {{ font-size: 24px; }}
}}
</style>
</head>
<body>
<header class="hero" id="pageHead">
  <div class="hero-in">
    <div class="topline">
      <div class="product"><span class="product-mark" aria-hidden="true"></span><span class="product-name">{title_esc}</span></div>
      <nav class="view-nav" id="viewNav" aria-label="{_esc(_t("nav_label"))}">
        <a href="#board" data-view="board" aria-current="page">{_esc(_t("nav_board"))}</a>
        <a href="#dag" data-view="dag">{_esc(_t("nav_dag"))}</a>
      </nav>
    </div>
    <div class="hero-content" id="boardHero">
      <div>
        <h1>{_esc(_t("hero_title"))}</h1>
        {f'<p class="scope">{goal_esc}</p>' if goal_esc else ''}
        {f'<div class="chips">{base_chip}{cp_chip}</div>' if base_chip or cp_chip else ''}
      </div>
      <p class="snapshot"><span>{_esc(_t("hero_snapshot"))}</span><strong>{updated_esc}</strong><span class="src">정본 <code>{_esc(source_label)}</code></span></p>
    </div>
  </div>
</header>
<div class="wrap">

  <div class="view" id="boardView">
  <section class="kpis" id="kpis">{''.join(kpi_cards)}</section>
  {queue_html}

  {gantt_html}
  {learn_html}
  </div>

  <div class="view" id="dagView">
  <details class="panel" id="dagPanel" open>
    <summary><h2>선결조건 DAG (노드 클릭 시 선행·후속 체인 강조)</h2></summary>
    {wave_box}
    <div class="controls dag-controls">
      <button class="btn" id="btnDagScope" type="button"></button>
      <button class="btn" id="btnClearSel" type="button">선택 해제</button>
    </div>
    <div class="dag-topscroll" id="dagTopScroll"><div></div></div>
    <div class="lane-head" id="dagHead"></div>
    <div class="dag-wrap" id="dagWrap"></div>
  </details>

  <section class="panel" id="wbsTree">
    <div class="panel-head">
      <h2>WBS 계층 트리</h2>
      <div class="controls">
        <input class="search" id="searchBox" type="search" placeholder="코드·제목·담당·영역 검색">
        <button class="btn active" data-filter="all" type="button">전체</button>
        <button class="btn" data-filter="ready" type="button">즉시 가능</button>
        <button class="btn" data-filter="wip" type="button">진행 중</button>
        <button class="btn" data-filter="gate" type="button">게이트/대기</button>
        <button class="btn" data-filter="trouble" type="button">막힘/실패</button>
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
  {decisions_html}
  {f'<section class="alerts" id="alerts">{alerts_html}</section>' if alerts_html else ''}
  </div>
</div>

<aside class="lane-detail" id="laneDetail" hidden></aside>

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
// The board opens on the full view; "active only" is one click away (D11).
let dagActiveOnly = false;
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
  if (n.status === "blocked" && n.reason) return [DATA.ui["wait_" + n.reason], 'b-blocked'];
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
    let cells = `<td><code>${{esc(n.id)}}</code></td><td style="padding-left:${{8 + n.depth * 16}}px">${{esc(n.title)}}${{badges ? " " + badges : ""}}</td><td><span class="badge ${{bcls}}">${{lbl}}</span></td><td><code>${{esc(afterTxt)}}</code></td>`;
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
    tr.addEventListener("click", () => selectNode(tr.dataset.id, false));
  }});
  applySelectionHighlight();
}}

function selectNode(id, fromBoard = true) {{
  const shown = (document.getElementById("laneDetail") || {{}}).dataset?.id || "";
  if (selectedId === id && (!fromBoard || shown === id)) {{ if (fromBoard) laneCenter(id); return; }}
  selectedId = id;
  if (fromBoard && laneReveal(id)) renderDag();
  applySelectionHighlight();
  if (fromBoard) laneDetail(id);
  else if (detailOpen()) laneDetailFill(id);
}}

function applySelectionHighlight() {{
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

  laneFixGroups(selectedId);
}}

document.getElementById("btnDagScope").addEventListener("click", () => {{ dagActiveOnly = !dagActiveOnly; renderDag(); }});
document.querySelectorAll("#readyQueue .rq-item, #learnBox .rq-item").forEach(a => a.addEventListener("click", ev => {{
  ev.preventDefault();
  goView("dag");
  const panel = document.getElementById("dagPanel");
  if (panel && panel.open === false) panel.open = true;
  selectNode(a.dataset.go);
}}));
document.getElementById("btnClearSel").addEventListener("click", clearSelection);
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
{_JS_VIEWS}
</script>
</body>
</html>
"""
