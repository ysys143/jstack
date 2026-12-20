#!/usr/bin/env python3
"""Comprehensive unit, mutation, determinism, and regression tests for dag-manager v2."""

from __future__ import annotations

import copy
from datetime import timedelta
from html.parser import HTMLParser
import html
import inspect
import json
from collections import defaultdict
import os
import re
import shutil
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import wbs
import render_views


def make_base() -> dict:
    return {
        "version": 2,
        "meta": {
            "title": "통합 테스트 WBS",
            "goal": "모든 6대 질문 검사 검증",
            "created_at": "2026-12-03T10:00:00+09:00",
            "updated_at": "2026-12-03T10:00:00+09:00",
            "strict_evidence": False,
            "baseline": {"branch": "exp/base", "commit": "60e3e50", "notes": "기준선"},
            "exclusive_resources": {"local-pg": "로컬 PG16", "prod": "운영 클러스터"},
            "probes": {},
        },
        "nodes": [
            {"id": "1", "title": "단기 줄기", "kind": "group"},
            {
                "id": "1.1",
                "title": "공유 리팩터링",
                "kind": "task",
                "owner": "w1",
                "status": "wip",
                "area": "CORE",
                "workspace": "wt/1.1",
                "workspace_mode": "write",
                "last_activity_at": "2026-12-03T10:00:00+09:00",
                "history": [{"at": "2026-12-03T10:00:00+09:00", "status": "wip", "by": "o", "note": "start"}],
            },
            {
                "id": "1.2",
                "title": "기능 A",
                "kind": "task",
                "owner": "w2",
                "status": "open",
                "area": "A",
                "after": ["1.1"],
                "exclusive_resources": ["local-pg"],
                "history": [{"at": "2026-12-03T10:00:00+09:00", "status": "open", "by": "o", "note": "init"}],
            },
            {
                "id": "1.3",
                "title": "기능 B",
                "kind": "task",
                "owner": "w3",
                "status": "open",
                "area": "B",
                "after": ["1.1"],
                "exclusive_resources": ["local-pg"],
                "history": [{"at": "2026-12-03T10:00:00+09:00", "status": "open", "by": "o", "note": "init"}],
            },
            {
                "id": "1.4",
                "title": "문서 및 영역 A 보강",
                "kind": "task",
                "owner": "w4",
                "status": "open",
                "area": "A",
                "after": [],
                "history": [{"at": "2026-12-03T10:00:00+09:00", "status": "open", "by": "o", "note": "init"}],
            },
            {
                "id": "1.5",
                "title": "완료 항목",
                "kind": "verify",
                "owner": "w1",
                "cross_verify": True,
                "verifier": "w2",
                "status": "done",
                "evidence": ["pytest 10/10 PASS"],
                "history": [{"at": "2026-12-03T10:00:00+09:00", "status": "done", "by": "o", "note": "done"}],
            },
        ],
    }


class UnifiedDagManagerTest(unittest.TestCase):
    # --- Q1 & Q2: Hierarchy, ready, unblocks (before & after done), clash ---
    def test_base_valid_ready_unblocks_before_and_after_done_and_clash(self) -> None:
        d = make_base()
        self.assertEqual(wbs.validate_wbs(d), [])
        r = wbs.compute_ready(d)
        self.assertEqual(r["ready_tasks"], ["1.4"])
        self.assertNotIn("1.2", r["ready_tasks"])

        # F1: unblocks works BOTH before marking 1.1 done AND right after marking 1.1 done
        self.assertEqual(wbs.compute_unblocks(d, "1.1"), ["1.2", "1.3"])
        d_after = copy.deepcopy(d)
        d_after["nodes"][1]["status"] = "done"
        d_after["nodes"][1]["history"].append({"at": "2026-12-03T10:30:00+09:00", "status": "done", "by": "o", "note": "done"})
        self.assertEqual(wbs.compute_unblocks(d_after, "1.1"), ["1.2", "1.3"])

        cl = wbs.compute_clashes(d)
        self.assertEqual(cl, [{"a": "1.2", "b": "1.4", "areas": ["A"]}])

        # Ordering 1.4 after 1.2 eliminates clash
        d2 = copy.deepcopy(d)
        n14 = next(x for x in d2["nodes"] if x["id"] == "1.4")
        n14["after"] = ["1.2"]
        self.assertEqual(wbs.compute_clashes(d2), [])

    def test_mutation_orphan_parent_dup_missing_bad_status_and_group_rules(self) -> None:
        d = make_base()
        d["nodes"].append({"id": "7.1", "title": "고아", "status": "open"})
        errs = wbs.validate_wbs(d)
        self.assertTrue(any("부모 코드 '7'" in e for e in errs), errs)

        d2 = make_base()
        d2["nodes"].append({"id": "1.4", "title": "중복", "status": "open"})
        self.assertTrue(any("중복 노드 id: 1.4" in e for e in wbs.validate_wbs(d2)))

        d3 = make_base()
        d3["nodes"][2]["after"] = ["9.9"]
        self.assertTrue(any("존재하지 않는 선결조건 after='9.9'" in e for e in wbs.validate_wbs(d3)))

        d4 = make_base()
        d4["nodes"][2]["status"] = "maybe"
        self.assertTrue(any("잘못된 status='maybe'" in e for e in wbs.validate_wbs(d4)))

        # F5: Group nodes cannot carry status, have after edges, or be after targets
        d5 = make_base()
        d5["nodes"][0]["status"] = "done"
        self.assertTrue(any("그룹 노드에 status=" in e for e in wbs.validate_wbs(d5)))

        d6 = make_base()
        d6["nodes"][0]["after"] = ["1.5"]
        self.assertTrue(any("그룹 노드는 after 선행 간선을 가질 수 없습니다" in e for e in wbs.validate_wbs(d6)))

        d7 = make_base()
        d7["nodes"][4]["after"] = ["1"]
        self.assertTrue(any("after 대상 '1'은 그룹 노드입니다" in e for e in wbs.validate_wbs(d7)))

    # --- Q2: Typed edges (builds-on upstream transitions, merge-gate, design-needs) ---
    def test_typed_edges_start_vs_finish_and_upstream_blocked(self) -> None:
        d = make_base()
        n12 = next(x for x in d["nodes"] if x["id"] == "1.2")
        n12["after"] = [{"id": "1.1", "type": "builds-on"}]
        r = wbs.compute_ready(d)
        self.assertIn("1.2", r["ready_tasks"])
        self.assertIn("1.2", r["pipelined_ready"])

        # Setting 1.2 to wip is VALID while 1.1 is wip
        n12["status"] = "wip"
        n12["history"].append({"at": "2026-12-03T10:05:00+09:00", "status": "wip", "by": "o", "note": "pipelined"})
        self.assertEqual(wbs.validate_wbs(d), [])

        # F2: If builds-on upstream 1.1 moves to waiting_gate / blocked / failed,
        # already-wip downstream 1.2 must NOT deadlock validate_wbs!
        for up_st in ("waiting_gate", "blocked", "failed"):
            d_up = copy.deepcopy(d)
            d_up["nodes"][1]["status"] = up_st
            d_up["nodes"][1]["history"].append({"at": "2026-12-03T10:06:00+09:00", "status": up_st, "by": "o", "note": up_st})
            self.assertEqual(wbs.validate_wbs(d_up), [], f"builds-on upstream {up_st} deadlocked wip child")

        # However, an OPEN builds-on child must NOT become ready while upstream is blocked/failed
        d_blk = make_base()
        d_blk["nodes"][1]["status"] = "blocked"
        d_blk["nodes"][1]["history"].append({"at": "2026-12-03T10:06:00+09:00", "status": "blocked", "by": "o", "note": "blk"})
        d_blk["nodes"][2]["after"] = [{"id": "1.1", "type": "builds-on"}]
        self.assertNotIn("1.2", wbs.compute_ready(d_blk)["ready_tasks"])

        # Setting 1.2 to done while 1.1 is still wip MUST FAIL
        d_bad = copy.deepcopy(d)
        b12 = next(x for x in d_bad["nodes"] if x["id"] == "1.2")
        b12["status"] = "done"
        b12["evidence"] = ["ok"]
        b12["history"].append({"at": "2026-12-03T10:06:00+09:00", "status": "done", "by": "o", "note": "early"})
        errs = wbs.validate_wbs(d_bad)
        self.assertTrue(any("완료/게이트 조건 미충족" in e for e in errs), errs)

        # merge-gate allows starting wip even when dependency is `open`, but blocks `done`
        d_mg = make_base()
        n13 = next(x for x in d_mg["nodes"] if x["id"] == "1.3")
        n13["after"] = [{"id": "1.4", "type": "merge-gate"}]
        n13["status"] = "wip"
        n13["history"].append({"at": "2026-12-03T10:05:00+09:00", "status": "wip", "by": "o", "note": "parallel"})
        self.assertEqual(wbs.validate_wbs(d_mg), [])

        n13["status"] = "done"
        n13["history"].append({"at": "2026-12-03T10:06:00+09:00", "status": "done", "by": "o", "note": "early"})
        self.assertTrue(any("완료/게이트 조건 미충족" in e for e in wbs.validate_wbs(d_mg)))

        # design-needs blocks wip while dependency is wip
        d_dn = make_base()
        dn12 = next(x for x in d_dn["nodes"] if x["id"] == "1.2")
        dn12["after"] = [{"id": "1.1", "type": "design-needs"}]
        dn12["status"] = "wip"
        dn12["history"].append({"at": "2026-12-03T10:05:00+09:00", "status": "wip", "by": "o", "note": "bad"})
        self.assertTrue(any("착수 조건 미충족" in e for e in wbs.validate_wbs(d_dn)))

    # --- Q2: Node cycle + Contracted artifact cycle (including unlabeled intermediate hop!) ---
    def test_node_cycle_and_contracted_artifact_cycle_across_unlabeled_hop(self) -> None:
        # F19: Cycle check still runs even when an unrelated minor error (empty meta.title) exists
        d = make_base()
        d["meta"]["title"] = ""
        d["nodes"][1]["after"] = ["1.3"]
        errs = wbs.validate_wbs(d)
        self.assertTrue(any("meta.title" in e for e in errs), errs)
        self.assertTrue(any("DAG 순환" in e for e in errs), errs)

        # F6: Contracted artifact cycle with an UNLABELED intermediate node (`MID`) MUST be caught!
        art_data = {
            "version": 2,
            "meta": {"title": "artifact cycle with unlabeled hop"},
            "nodes": [
                {"id": "204_skel", "title": "#204 skeleton", "status": "open", "artifact": "PR-204"},
                {"id": "MID", "title": "unlabeled bridge step", "status": "open", "after": ["204_skel:builds-on"]},
                {"id": "1A_plate", "title": "1A plate API", "status": "open", "artifact": "1A", "after": ["MID:builds-on"]},
                {"id": "204_merged", "title": "#204 merged", "status": "open", "artifact": "PR-204", "after": ["1A_plate:merge-gate"]},
            ],
        }
        errs = wbs.validate_wbs(art_data)
        self.assertTrue(any("산출물 단위(artifact) 순환 감지" in e for e in errs), errs)

        # Explicit allow_cycle_group acknowledges intentional co-merge unit -> allowed
        for n in art_data["nodes"]:
            n["allow_cycle_group"] = "unit-204-1A"
        self.assertEqual(wbs.validate_wbs(art_data), [])

    # --- Q3: Exclusive resources, writable workspace priority, area parsing & clash rules ---
    def test_q3_locks_area_parsing_and_clash_refinements(self) -> None:
        d = make_base()
        d["nodes"][1]["status"] = "done"
        d["nodes"][1]["history"].append({"at": "2026-12-03T10:01:00+09:00", "status": "done", "by": "o", "note": "d"})
        for idx in (2, 3):
            d["nodes"][idx]["status"] = "wip"
            d["nodes"][idx]["history"].append({"at": "2026-12-03T10:02:00+09:00", "status": "wip", "by": "o", "note": "w"})
        errs = wbs.validate_wbs(d)
        self.assertTrue(any("배타 공유 자원 충돌(local-pg)" in e for e in errs), errs)

        # F14: workspace_mode="write" overrides readonly regex in path name
        for idx in (2, 3):
            d["nodes"][idx]["exclusive_resources"] = []
            d["nodes"][idx]["workspace"] = "wt/readonly-cache-fix"
            d["nodes"][idx]["workspace_mode"] = "write"
        self.assertTrue(any("쓰기 워크스페이스 충돌(wt/readonly-cache-fix)" in e for e in wbs.validate_wbs(d)))

        for idx in (2, 3):
            d["nodes"][idx]["workspace_mode"] = "read-only"
        self.assertEqual(wbs.validate_wbs(d), [])

        # F14: parse_areas strips parenthetical notes and keeps multi-word names
        self.assertEqual(wbs.parse_areas("RLS(시험만), query planner"), {"RLS", "query planner"})
        self.assertEqual(wbs.parse_areas("전체"), {"전체"})

        # F14: clash ignores blocked/failed, treats TBD owners as clashing, supports wildcard '전체'
        dc = {
            "version": 2,
            "meta": {"title": "clash edge cases"},
            "nodes": [
                {"id": "A", "title": "A", "status": "open", "owner": "TBD", "area": "RLS(시험만)"},
                {"id": "B", "title": "B", "status": "open", "owner": "tbd", "area": "RLS"},
                {"id": "C", "title": "C", "status": "blocked", "owner": "w9", "area": "RLS"},
                {"id": "D", "title": "D", "status": "wip", "owner": "w8", "area": "전체"},
            ],
        }
        cl = wbs.compute_clashes(dc)
        pairs = {(x["a"], x["b"]) for x in cl}
        self.assertIn(("A", "B"), pairs)   # TBD owners still clash!
        self.assertIn(("A", "D"), pairs)   # '전체' clashes with RLS
        self.assertIn(("B", "D"), pairs)
        self.assertFalse(any("C" in p for p in pairs))  # blocked excluded

        # F14: waiting_resource appears in status text, WBS.md, and WBS.html
        d_wr = make_base()
        d_wr["nodes"][1]["status"] = "done"
        d_wr["nodes"][1]["history"].append({"at": "2026-12-03T10:01:00+09:00", "status": "done", "by": "o", "note": "d"})
        d_wr["nodes"][2]["status"] = "wip"
        d_wr["nodes"][2]["history"].append({"at": "2026-12-03T10:02:00+09:00", "status": "wip", "by": "o", "note": "w"})
        info = wbs.analyze_wbs(d_wr)
        self.assertEqual([x["id"] for x in info["ready_waiting_resource"]], ["1.3"])
        self.assertIn("배타 자원 점유 대기", wbs.format_status_text(d_wr, info))
        self.assertIn("배타 자원 점유 대기", render_views.render_markdown(d_wr, info))
        self.assertIn("배타 자원 점유 대기", render_views.render_html(d_wr, info))

    # --- Q4: Direct + Transitive star-wait (all edges, oldest wins, --warn-hours respected) ---
    def test_star_wait_transitive_all_edges_oldest_and_warn_hours(self) -> None:
        # F7: Transitive across requires-done AND picks oldest upstream wait over newer wait
        dt = {
            "version": 2,
            "meta": {"title": "transitive oldest star"},
            "nodes": [
                {"id": "OLD", "title": "오래된 결정", "status": "wip", "waits_on": {"kind": "decision", "what": "오래된 승인", "since": "2026-11-20 00:00"}},
                {"id": "NEW", "title": "최근 묶음", "status": "wip", "waits_on": {"kind": "bundle", "what": "최근 묶음", "since": "2026-11-22 18:00"}},
                {"id": "HUB", "title": "허브", "status": "open", "after": ["NEW:requires-done", "OLD:design-needs"]},
                {"id": "W1", "title": "대기자1", "status": "open", "after": ["HUB"]},
                {"id": "W2", "title": "대기자2", "status": "open", "after": ["HUB"]},
            ],
        }
        self.assertEqual(wbs.validate_wbs(dt), [])
        ref_now = wbs.parse_timestamp("2026-11-23 00:00")
        hits = wbs.compute_star_waits(dt, now=ref_now, transitive=True)
        self.assertEqual(len(hits), 1)
        self.assertEqual(hits[0]["id"], "HUB")
        self.assertEqual(hits[0]["via"], "OLD")  # 72h beats 6h!
        self.assertEqual(hits[0]["age_hours"], 72.0)

        # Direct-only misses transitive wait
        self.assertEqual(wbs.compute_star_waits(dt, now=ref_now, transitive=False), [])

        # Non-star wait kinds (code, embargo, schedule) -> 0 false alarms
        for kind in ("code", "embargo", "schedule"):
            dk = copy.deepcopy(dt)
            dk["nodes"][0]["waits_on"]["kind"] = kind
            dk["nodes"][1]["waits_on"]["kind"] = kind
            self.assertEqual(wbs.compute_star_waits(dk, now=ref_now), [], f"false alarm on {kind}")

        # F8: --warn-hours respected in status, WBS.md, and WBS.html
        d_wh = make_base()
        d_wh["nodes"][1]["waits_on"] = {"kind": "decision", "what": "6시간 대기", "since": "2026-12-03 06:00"}
        now_12 = wbs.parse_timestamp("2026-12-03 12:00")
        info_hi = wbs.analyze_wbs(d_wh, now=now_12, warn_hours=12.0)
        info_lo = wbs.analyze_wbs(d_wh, now=now_12, warn_hours=4.0)
        self.assertEqual(info_hi["star_wait_warnings"], [])
        self.assertEqual(len(info_lo["star_wait_warnings"]), 1)
        self.assertNotIn("별 모양 대기 경보", wbs.format_status_text(d_wh, info_hi))
        self.assertIn("별 모양 대기 경보", wbs.format_status_text(d_wh, info_lo))
        md_hi = render_views.render_markdown(d_wh, info_hi)
        md_lo = render_views.render_markdown(d_wh, info_lo)
        self.assertIn("| 별 모양 대기 경보 (`>= 12h`) | 없음 |", md_hi)
        self.assertIn("| 별 모양 대기 경보 (`>= 4h`) | `1.1`(6.0h, 대기자 2) |", md_lo)
        html_hi = render_views.render_html(d_wh, info_hi)
        html_lo = render_views.render_html(d_wh, info_lo)
        self.assertNotIn("<b>별 모양 대기:</b>", html_hi)
        self.assertIn("<b>별 모양 대기:</b>", html_lo)

    # --- Q5: Gate approval, cross-verify, progressive vs strict evidence, v1 compatibility ---
    def test_q5_trust_guards_and_v1_compat(self) -> None:
        core = {
            "version": 2,
            "meta": {"title": "경량 코어 테스트", "strict_evidence": False},
            "nodes": [{"id": "T1", "title": "간단 조사", "status": "done"}],
        }
        self.assertEqual(wbs.validate_wbs(core), [])
        core["meta"]["strict_evidence"] = True
        self.assertTrue(any("evidence" in e for e in wbs.validate_wbs(core)))

        d = make_base()
        d["nodes"][5]["verifier"] = "W1"
        self.assertTrue(any("독립 검증 위반" in e for e in wbs.validate_wbs(d)))

        d2 = make_base()
        d2["nodes"].append({
            "id": "1.6", "title": "승인 게이트", "kind": "gate", "status": "done",
            "evidence": ["결정 완료"], "approved_by": "",
        })
        self.assertTrue(any("approved_by" in e for e in wbs.validate_wbs(d2)))

        # F18: v1 JSON passes validate_wbs directly & defaults strict_evidence=False
        v1 = {
            "version": 1,
            "title": "레거시 v1 WBS",
            "nodes": [
                {"id": "W1", "title": "작업 1", "status": "done", "depends_on": []},
                {"id": "W2", "title": "작업 2", "status": "pending", "depends_on": ["W1"]},
            ],
        }
        self.assertEqual(wbs.validate_wbs(v1), [])

    # --- Q6: Stale WIP, no-timestamp reporting, shell=False probe security ---
    def test_q6_stale_wip_missing_ts_empty_probe_and_shell_false(self) -> None:
        d = make_base()
        stale = wbs.compute_stale_wip(d, hours=2.0, now=wbs.parse_timestamp("2026-12-03 13:00"))
        self.assertEqual(len(stale), 1)
        self.assertEqual(stale[0]["id"], "1.1")
        self.assertEqual(stale[0]["age_hours"], 3.0)

        # Valid argv list probe clears stale
        d["nodes"][1]["probe_cmd"] = [sys.executable, "-c", "print('2026-12-03T12:45:00+09:00')"]
        self.assertEqual(
            wbs.compute_stale_wip(d, hours=2.0, now=wbs.parse_timestamp("2026-12-03 13:00"), run_probes=True),
            [],
        )

        # F4: shell=False prevents shell metacharacter execution (no command injection!)
        with tempfile.TemporaryDirectory() as tmp:
            pwn = Path(tmp) / "pwned"
            d_inj = make_base()
            d_inj["nodes"][1]["probe_cmd"] = f"echo 2026-12-03T12:45:00+09:00; touch {pwn}"
            res_inj = wbs.compute_stale_wip(d_inj, hours=2.0, now=wbs.parse_timestamp("2026-12-03 13:00"), run_probes=True)
            self.assertFalse(pwn.exists(), "shell metacharacter executed!")
            self.assertEqual(len(res_inj), 1)  # literal `; touch ...` fails timestamp parse safely

        # F13: empty stdout with rc=0 produces clear 'empty probe output' error
        d_emp = make_base()
        d_emp["nodes"][1]["probe_cmd"] = [sys.executable, "-c", ""]
        res_emp = wbs.compute_stale_wip(d_emp, hours=2.0, now=wbs.parse_timestamp("2026-12-03 13:00"), run_probes=True)
        self.assertEqual(res_emp[0]["probe_error"], "empty probe output")

        # F13: wip node with neither last_activity_at nor history reports no_activity_timestamp
        d_nots = {
            "version": 2,
            "meta": {"title": "타임스탬프 없는 wip"},
            "nodes": [{"id": "X1", "title": "작업", "status": "wip"}],
        }
        res_nots = wbs.compute_stale_wip(d_nots, hours=2.0, now=wbs.parse_timestamp("2026-12-03 13:00"))
        self.assertEqual(len(res_nots), 1)
        self.assertEqual(res_nots[0]["probe_error"], "no_activity_timestamp")

    # --- Rendering: tree_order, core-only declutter, Mermaid safety, HTML gates & escaping ---
    def test_rendering_tree_order_core_only_mermaid_safety_and_html(self) -> None:
        # F3: dynamic child added at end renders under its true parent group in WBS.md & WBS.html
        d_tree = {
            "version": 2,
            "meta": {"title": "동적 트리 순서"},
            "nodes": [
                {"id": "1", "title": "그룹 1", "kind": "group"},
                {"id": "1.1", "title": "작업 1.1", "status": "open"},
                {"id": "2", "title": "그룹 2", "kind": "group"},
                {"id": "2.1", "title": "작업 2.1", "status": "open"},
                {"id": "1.2", "title": "동적 추가 1.2", "status": "open", "added_dynamically": True},
            ],
        }
        info_t = wbs.analyze_wbs(d_tree)
        md_t = render_views.render_markdown(d_tree, info_t)
        self.assertLess(md_t.index("`1.2`"), md_t.index("`2.1`"))
        html_t = render_views.render_html(d_tree, info_t)
        # The DAG panel is the lane board with its header strip and detail panel (F16)
        self.assertIn('id="dagHead"', html_t)
        self.assertIn('id="laneDetail"', html_t)

        # F10: Core-only non-code WBS omits unused columns, Q3/Q4 KPIs, and SG_ROOT wrapper
        d_core = {
            "version": 2,
            "meta": {"title": "비코드 코어 전용 WBS"},
            "nodes": [
                {"id": "1.2", "title": "시장 조사 {초안} 매우 긴 제목을 넣어도 상태 태그가 절대 잘리지 않아야 한다 1234567890", "status": "open"},
                {"id": "1-2", "title": "인터뷰 정리", "status": "open", "after": ["1.2"]},
                {"id": "1_2", "title": "최종 승인 {게이트}", "kind": "gate", "status": "failed", "after": ["1-2"]},
            ],
        }
        info_c = wbs.analyze_wbs(d_core)
        md_c = render_views.render_markdown(d_core, info_c)
        self.assertNotIn("SG_ROOT", md_c)
        self.assertNotIn("| 영역 / 자원 |", md_c)
        self.assertNotIn("| 담당 · 검증 |", md_c)
        # F11: no ready double-count
        self.assertIn("`open` 2[이 중 `ready` 1]", md_c)
        # F12: distinct Mermaid IDs for 1.2, 1-2, 1_2 + status tag preserved + braces escaped
        m_ids = {render_views._mermaid_id("N", x) for x in ("1.2", "1-2", "1_2")}
        self.assertEqual(len(m_ids), 3)
        self.assertIn("(READY)", md_c)
        self.assertNotIn("{{초안}}", md_c)

        # F16 & F19: gate cards carry a gate mark, error-before-gate styling, empty-group hide, <!-- escape
        d_esc = copy.deepcopy(d_core)
        d_esc["nodes"][0]["notes"] = "<!-- </script> injection check -->"
        html_c = render_views.render_html(d_esc, wbs.analyze_wbs(d_esc))
        self.assertIn('n.kind === "gate" ? `<tspan fill="${STYLE.waiting_gate.border}">◆ </tspan>`', html_c)
        # Error-before-gate styling: a failed gate-kind card keeps the failed colours.
        self.assertEqual(render_views._dag_state("failed", "gate", False, False), "failed")
        self.assertEqual(render_views._dag_state("open", "gate", False, False), "waiting_gate")
        self.assertIn("visibleGroups", html_c)
        self.assertNotIn('class="lbl">영역 겹침', html_c)  # Q3 inactive -> KPI hidden
        self.assertNotIn('class="lbl">별 모양 대기', html_c)  # Q4 inactive -> KPI hidden
        self.assertNotIn("<!-- </script>", html_c)
        self.assertIn("\\u003c!-- \\u003c/script>", html_c)

    # --- F9: Byte-for-byte determinism across PYTHONHASHSEED ---
    def test_determinism_across_pythonhashseed(self) -> None:
        cli = str(SCRIPT_DIR / "wbs.py")
        with tempfile.TemporaryDirectory() as tmp:
            wjson = Path(tmp) / "wbs.json"
            wjson.write_text(json.dumps(make_base(), ensure_ascii=False, indent=2), encoding="utf-8")
            outputs: list[tuple[str, str, str]] = []
            for seed in ("1", "42", "999"):
                env = {**os.environ, "PYTHONHASHSEED": seed}
                md_p = Path(tmp) / f"WBS_{seed}.md"
                html_p = Path(tmp) / f"WBS_{seed}.html"
                r1 = subprocess.run([sys.executable, cli, "status", str(wjson), "--json"], capture_output=True, text=True, env=env)
                self.assertEqual(r1.returncode, 0, r1.stderr)
                r2 = subprocess.run(
                    [sys.executable, cli, "render", str(wjson), "--md", str(md_p), "--html", str(html_p), "--now", "2026-12-04 10:00"],
                    capture_output=True, text=True, env=env,
                )
                self.assertEqual(r2.returncode, 0, r2.stderr)
                outputs.append((r1.stdout, md_p.read_text(encoding="utf-8"), html_p.read_text(encoding="utf-8")))
            self.assertEqual(outputs[0], outputs[1])
            self.assertEqual(outputs[1], outputs[2])

    # --- End-to-End CLI: sparse JSON, meta, update flags, default WBS.md and WBS.html, clean exit 2 ---
    def test_cli_full_lifecycle_meta_sparse_and_error_handling(self) -> None:
        cli = str(SCRIPT_DIR / "wbs.py")
        with tempfile.TemporaryDirectory() as tmp:
            wjson = Path(tmp) / "wbs.json"

            def run(*argv: str) -> subprocess.CompletedProcess[str]:
                return subprocess.run([sys.executable, cli, *argv], capture_output=True, text=True)

            # F19: Missing file returns clean exit 2 with no traceback
            r_miss = run("validate", str(Path(tmp) / "nope.json"))
            self.assertEqual(r_miss.returncode, 2)
            self.assertNotIn("Traceback", r_miss.stderr)

            # F19: Broken JSON returns clean exit 2 with no traceback
            bad_json = Path(tmp) / "broken.json"
            bad_json.write_text("{not json", encoding="utf-8")
            r_brk = run("validate", str(bad_json))
            self.assertEqual(r_brk.returncode, 2)
            self.assertNotIn("Traceback", r_brk.stderr)

            # F10: init + core add emits sparse JSON (no 22 empty keys)
            self.assertEqual(run("init", str(wjson), "--title", "CLI E2E", "--goal", "통합 검증").returncode, 0)
            self.assertEqual(run("add", str(wjson), "--id", "1", "--title", "Phase 1", "--kind", "group").returncode, 0)
            self.assertEqual(run("add", str(wjson), "--id", "1.1", "--title", "기반 작업", "--area", "CORE", "--owner", "w1").returncode, 0)
            raw_after_add = json.loads(wjson.read_text(encoding="utf-8"))
            self.assertNotIn("status", raw_after_add["nodes"][0])
            self.assertNotIn("probe_cmd", raw_after_add["nodes"][1])
            self.assertNotIn("bundle_group", raw_after_add["nodes"][1])

            # F15: meta subcommand updates baseline & resources cleanly
            self.assertEqual(
                run("meta", str(wjson), "--baseline-branch", "exp/base", "--baseline-commit", "60e3e50", "--add-resource", "prod:운영").returncode,
                0,
            )
            raw_meta = json.loads(wjson.read_text(encoding="utf-8"))["meta"]
            self.assertEqual(raw_meta["baseline"]["commit"], "60e3e50")
            self.assertEqual(raw_meta["exclusive_resources"]["prod"], "운영")

            self.assertEqual(
                run("add", str(wjson), "--id", "1.2", "--title", "후속 작업", "--after", "1.1:builds-on", "--area", "PF", "--owner", "w2", "--dynamic").returncode,
                0,
            )
            self.assertEqual(
                run("add", str(wjson), "--id", "1.3", "--title", "승인 게이트", "--kind", "gate", "--after", "1.2").returncode,
                0,
            )

            # F15: --wait-what without --wait-kind returns exit 2
            self.assertEqual(run("update", str(wjson), "--id", "1.1", "--wait-what", "실수").returncode, 2)

            # Start 1.1 with wait -> 1.2 becomes pipelined ready via builds-on!
            self.assertEqual(
                run("update", str(wjson), "--id", "1.1", "--status", "wip", "--wait-kind", "decision", "--wait-what", "검토").returncode,
                0,
            )
            # F13: updating note while wip refreshes last_activity_at
            r_note = run("update", str(wjson), "--id", "1.1", "--note", "진행 업데이트", "--acceptance", "단위 테스트 통과")
            self.assertEqual(r_note.returncode, 0)
            n11_wip = next(x for x in json.loads(wjson.read_text(encoding="utf-8"))["nodes"] if x["id"] == "1.1")
            self.assertTrue(n11_wip.get("last_activity_at"))
            self.assertEqual(n11_wip.get("acceptance"), "단위 테스트 통과")

            r_ready = run("ready", str(wjson))
            self.assertEqual(r_ready.returncode, 0)
            self.assertIn("1.2", r_ready.stdout)

            # Reject premature done on 1.2 (1.1 not done) and preserve file atomically
            snap = wjson.read_bytes()
            r_bad = run("update", str(wjson), "--id", "1.2", "--status", "done")
            self.assertEqual(r_bad.returncode, 2)
            self.assertEqual(wjson.read_bytes(), snap)

            # Complete 1.1 -> waits_on auto-cleared (F15) AND unblocks still works right after done (F1)!
            self.assertEqual(run("update", str(wjson), "--id", "1.1", "--status", "done", "--evidence", "ok").returncode, 0)
            n11_done = next(x for x in json.loads(wjson.read_text(encoding="utf-8"))["nodes"] if x["id"] == "1.1")
            self.assertNotIn("waits_on", n11_done)
            self.assertEqual(run("update", str(wjson), "--id", "1.2", "--status", "done", "--evidence", "ok").returncode, 0)
            r_ub = run("unblocks", str(wjson), "--id", "1.2")
            self.assertEqual(r_ub.returncode, 0)
            self.assertIn("1.3", r_ub.stdout)

            self.assertEqual(
                run("update", str(wjson), "--id", "1.3", "--status", "done", "--approved-by", "user", "--evidence", "approved").returncode,
                0,
            )

            # F17: default `render wbs.json` writes uppercase WBS.md & WBS.html
            r_ren = run("render", str(wjson))
            self.assertEqual(r_ren.returncode, 0, r_ren.stderr)
            wmd = Path(tmp) / "WBS.md"
            whtml = Path(tmp) / "WBS.html"
            self.assertTrue(wmd.exists(), "default WBS.md not created")
            self.assertTrue(whtml.exists(), "default WBS.html not created")
            self.assertIn("flowchart TD", wmd.read_text(encoding="utf-8"))
            self.assertIn("builds-on", wmd.read_text(encoding="utf-8"))
            html_text = whtml.read_text(encoding="utf-8")
            self.assertIn("<!DOCTYPE html>", html_text)
            self.assertIn("CLI E2E", html_text)
            self.assertIn("renderDag()", html_text)


    def test_decide_logs_answer_frees_wait_and_rejects_bad_input(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            project = Path(td)
            data = make_base()
            next(n for n in data["nodes"] if n["id"] == "1.2")["waits_on"] = {
                "kind": "decision", "what": "충돌 정책", "since": "2026-12-03 01:30",
                "question_id": "conflict-policy", "id": "policy-wait",
            }
            wjson = project / "wbs.json"
            wjson.write_text(json.dumps(data), encoding="utf-8")

            def run(*args: str) -> subprocess.CompletedProcess:
                return subprocess.run([sys.executable, "-E", str(SCRIPT_DIR / "wbs.py"), *args], cwd=project, capture_output=True, text=True)

            ok = run("decide", "wbs.json", "--question", "충돌 정책은", "--option", "A=서버 우선", "--option", "B=최신 우선",
                     "--chosen", "A", "--comment", "단순함", "--affects", "1.1", "--resolves", "1.2=policy-wait",
                     "--request-id", "answer-policy", "--question-id", "conflict-policy", "--expected-revision", "0",
                     "--render", "WBS.md", "--render-html", "WBS.html")
            self.assertEqual(ok.returncode, 0, ok.stderr)
            saved = json.loads(wjson.read_text(encoding="utf-8"))
            entry = saved["meta"]["user_decisions"][0]
            self.assertEqual((entry["id"], entry["chosen"], entry["source"]), ("D1", "A", "AskUserQuestion"))
            self.assertEqual(entry["affects"], ["1.1", "1.2"])
            self.assertEqual(entry["resolves"], [{"node_id": "1.2", "wait_id": "policy-wait", "wait": data["nodes"][2]["waits_on"]}])
            self.assertNotIn("waits_on", next(n for n in saved["nodes"] if n["id"] == "1.2"))
            md = (project / "WBS.md").read_text(encoding="utf-8")
            self.assertIn("## 6. 결정 기록", md)
            self.assertIn("A. 서버 우선 (단순함)", md)
            self.assertIn('id="decisions"', (project / "WBS.html").read_text(encoding="utf-8"))
            second = run("decide", "wbs.json", "--question", "다음 질문", "--chosen", "예")
            self.assertEqual(second.returncode, 0, second.stderr)
            self.assertEqual([d["id"] for d in json.loads(wjson.read_text(encoding="utf-8"))["meta"]["user_decisions"]], ["D1", "D2"])
            before = wjson.read_bytes()
            for bad in (["--chosen", "Z", "--option", "A=가"], ["--chosen", "A", "--affects", "9.9"]):
                refused = run("decide", "wbs.json", "--question", "q", *bad)
                self.assertEqual(refused.returncode, 2, refused.stderr)
                self.assertEqual(wjson.read_bytes(), before)  # a refused answer changes nothing

    def test_cli_render_preserves_installed_script_directory(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            project = Path(td)
            installed = project / "installed"
            installed.mkdir()
            for name in ("wbs.py", "render_views.py"):
                shutil.copyfile(SCRIPT_DIR / name, installed / name)
            (project / "wbs.json").write_text(json.dumps(make_base()), encoding="utf-8")
            run = subprocess.run(
                [sys.executable, "-E", str(installed / "wbs.py"), "render", "wbs.json"],
                cwd=project, capture_output=True, text=True,
            )
            self.assertEqual(run.returncode, 0, run.stderr)
            self.assertTrue((project / "WBS.md").is_file())
            self.assertTrue((project / "WBS.html").is_file())
            self.assertEqual(sorted(path.name for path in installed.iterdir()), ["render_views.py", "wbs.py"])

    def test_import_toml_keeps_project_records_and_ready_phase_filter(self) -> None:
        toml_text = """
[meta]
title = "t"
as_of = "2026-12-03"
custom_note = "kept"

[queue_meta]
intro = "queue intro"
rules = ["rule one"]

[[item]]
code = "1"
title = "short"

[[item]]
code = "1.1"
title = "a"
status = "open"
phase = ["S"]
backlog = ["Q-1", "D-2"]
weird = 7

[[item]]
code = "1.2"
title = "b"
status = "hold"
phase = ["L"]

[[merge]]
pr = "#1"
main = "abc"

[[user_decision]]
q = "ship?"
"""
        with tempfile.TemporaryDirectory() as td:
            src = Path(td) / "WBS.toml"
            src.write_text(toml_text, encoding="utf-8")
            data = wbs.import_pg_cuvs_toml(src)
            self.assertEqual(wbs.validate_wbs(data), [])
            by = {n["id"]: n for n in data["nodes"]}
            self.assertEqual(by["1.1"]["refs"], ["Q-1", "D-2"])
            self.assertEqual(by["1.1"]["extra"], {"weird": 7})
            self.assertTrue(by["1.2"].get("hold"))
            self.assertEqual(by["1.2"]["status"], "blocked")
            meta = data["meta"]
            self.assertEqual(meta["merges"], [{"pr": "#1", "main": "abc"}])
            self.assertEqual(meta["user_decisions"], [{"q": "ship?"}])
            self.assertEqual(meta["queue_meta"]["rules"], ["rule one"])
            self.assertEqual(meta["extra"]["custom_note"], "kept")
            out = Path(td) / "wbs.json"
            out.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
            r = subprocess.run([sys.executable, "-I", str(Path(wbs.__file__)), "ready", str(out), "--phase", "S"],
                               capture_output=True, text=True)
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertEqual(r.stdout.split(), ["1.1"])


class DecisionProtocolTest(unittest.TestCase):
    """Record identity and answer lineage without changing execution or approval policy."""

    STAMP = "2026-12-18T15:00:00+09:00"

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory(prefix="decision-protocol-")
        self.addCleanup(self.tmp.cleanup)
        self.project = Path(self.tmp.name)
        self.path = self.project / "wbs.json"

        def wait(wait_id: str) -> dict:
            return {"id": wait_id, "question_id": "Q", "kind": "decision", "what": "정책", "since": self.STAMP}

        self.write({
            "version": 2,
            "meta": {"title": "결정 전이 검증", "created_at": self.STAMP, "updated_at": self.STAMP},
            "nodes": [
                {"id": "T", "title": "정책 적용", "kind": "task", "status": "open", "waits_on": wait("WT")},
                {"id": "B", "title": "수동 차단", "kind": "task", "status": "blocked", "waits_on": wait("WB")},
                {"id": "G", "title": "승인 게이트", "kind": "gate", "status": "waiting_gate", "waits_on": wait("WG")},
                {"id": "S", "title": "승인 후 작업", "kind": "task", "status": "open", "after": ["G"]},
                {"id": "F", "title": "정책 후 작업", "kind": "task", "status": "open", "after": ["T"]},
                {"id": "U", "title": "독립 작업", "kind": "task", "status": "open"},
            ],
        })
        self.assertEqual(wbs.validate_wbs(self.read()), [])

    def write(self, data: dict) -> None:
        self.path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    def read(self) -> dict:
        return json.loads(self.path.read_text(encoding="utf-8"))

    def node(self, nid: str, data: dict | None = None) -> dict:
        return next(n for n in (self.read() if data is None else data)["nodes"] if n["id"] == nid)

    def cli(self, command: str, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, "-I", "-B", str(SCRIPT_DIR / "wbs.py"), command, str(self.path), *args],
            cwd=self.project, capture_output=True, text=True, timeout=20,
        )

    def answer_args(self, *, request: str = "request-one", question_id: str = "Q", question: str = "정책은",
                    chosen: str | None = "A", revision: int = 0, supersedes: str | None = None,
                    options: tuple[str, ...] = ("A=서버 우선", "B=최신 우선"), extra: tuple[str, ...] = ()) -> list[str]:
        args = ["--question", question, "--question-id", question_id, "--request-id", request,
                "--expected-revision", str(revision)]
        args += ["--withdraw"] if chosen is None else ["--chosen", chosen]
        if supersedes is not None:
            args += ["--supersedes", supersedes]
        for option in options:
            args += ["--option", option]
        return args + list(extra)

    def answer(self, **kwargs) -> subprocess.CompletedProcess[str]:
        return self.cli("decide", *self.answer_args(**kwargs))

    def success(self, result: subprocess.CompletedProcess[str]) -> None:
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def refused(self, command: str, *args: str) -> None:
        before = self.path.read_bytes()
        result = self.cli(command, *args)
        self.assertEqual(result.returncode, 2, result.stdout + result.stderr)
        self.assertNotIn("Traceback", result.stderr)
        self.assertEqual(self.path.read_bytes(), before)

    def test_resolution_audit_normalizes_targets_and_preserves_execution_state(self) -> None:
        before = self.read()
        ready_before = wbs.compute_ready(before)["ready_tasks"]
        releases_before = wbs.compute_unblocks(before, "T")
        self.success(self.answer(extra=("--affects", "U,T,T", "--resolves", "T=WT,B=WB,T=WT")))
        saved = self.read()
        entry = saved["meta"]["user_decisions"][0]
        self.assertEqual((entry["schema_version"], entry["action"], entry["question_id"], entry["revision"]), (1, "answer", "Q", 1))
        self.assertCountEqual(entry["affects"], ["U", "T", "B"])
        resolutions = {item["node_id"]: item for item in entry["resolves"]}
        self.assertEqual(len(entry["resolves"]), 2)
        for nid, wid in (("T", "WT"), ("B", "WB")):
            self.assertEqual(resolutions[nid], {"node_id": nid, "wait_id": wid, "wait": self.node(nid, before)["waits_on"]})
            expected = copy.deepcopy(self.node(nid, before))
            expected.pop("waits_on")
            self.assertEqual(self.node(nid, saved), expected)
        self.assertEqual(self.node("G", saved), self.node("G", before))
        self.assertEqual(set(wbs.compute_ready(saved)["ready_tasks"]), set(ready_before))
        self.assertNotIn("B", wbs.compute_ready(saved)["ready_tasks"])
        self.assertEqual(wbs.compute_unblocks(saved, "T"), releases_before)
        self.assertEqual(wbs.validate_wbs(saved), [])

    def test_exact_retry_and_reordered_sets_leave_source_bytes_unchanged(self) -> None:
        self.success(self.answer(extra=("--affects", "U,T", "--resolves", "T=WT,B=WB")))
        before = self.path.read_bytes()
        result = self.answer(options=("B=최신 우선", "A=서버 우선"), extra=("--affects", "T,U,T", "--resolves", "B=WB,T=WT,T=WT"))
        self.success(result)
        self.assertIn("D1", result.stdout)
        self.assertEqual(self.path.read_bytes(), before)

    def test_late_retry_preserves_a_new_question_wait(self) -> None:
        self.success(self.answer(extra=("--resolves", "T=WT")))
        self.success(self.cli("update", "--id", "T", "--wait-kind", "decision", "--wait-question-id", "R",
                              "--wait-id", "new-region-wait", "--wait-what", "배포 지역"))
        before = self.path.read_bytes()
        self.success(self.answer(extra=("--resolves", "T=WT")))
        self.assertEqual(self.path.read_bytes(), before)
        self.assertEqual(self.node("T")["waits_on"]["question_id"], "R")
        self.assertEqual(len(self.read()["meta"]["user_decisions"]), 1)

    def test_request_id_cannot_change_choice_comment_or_scope(self) -> None:
        self.success(self.answer(extra=("--affects", "T",)))
        variants = (
            self.answer_args(chosen="B", extra=("--affects", "T")),
            self.answer_args(extra=("--affects", "U")),
            self.answer_args(extra=("--affects", "T", "--comment", "다른 이유")),
        )
        for args in variants:
            with self.subTest(arguments=args):
                self.refused("decide", *args)

    def test_resolution_requires_explicit_request_question_revision_and_wait_identity(self) -> None:
        complete = self.answer_args(extra=("--resolves", "T=WT"))
        for flag in ("--request-id", "--question-id", "--expected-revision"):
            args = complete.copy()
            index = args.index(flag)
            del args[index:index + 2]
            with self.subTest(missing=flag):
                self.refused("decide", *args)
        self.refused("decide", *self.answer_args(extra=("--resolves", "T")))
        self.refused("decide", *self.answer_args(extra=("--resolves", "T=")))
        self.refused("decide", *self.answer_args(extra=("--resolves", "T=WT,T=another-wait")))

    def test_wrong_wait_question_kind_and_absent_wait_are_atomic_refusals(self) -> None:
        self.refused("decide", *self.answer_args(extra=("--resolves", "T=old-wait")))
        self.refused("decide", *self.answer_args(question_id="R", extra=("--resolves", "T=WT")))
        self.refused("decide", *self.answer_args(extra=("--resolves", "U=missing")))
        self.refused("decide", *self.answer_args(extra=("--resolves", "missing=WT")))
        data = self.read()
        self.node("T", data)["waits_on"] = {"id": "code-wait", "kind": "code", "what": "선행 구현", "since": self.STAMP}
        self.write(data)
        self.refused("decide", *self.answer_args(extra=("--resolves", "T=code-wait")))

    def test_one_invalid_resolution_preserves_every_wait_and_log(self) -> None:
        self.refused("decide", *self.answer_args(extra=("--resolves", "T=WT,B=wrong-wait")))
        saved = self.read()
        self.assertNotIn("user_decisions", saved["meta"])
        self.assertEqual(self.node("T", saved)["waits_on"]["id"], "WT")
        self.assertEqual(self.node("B", saved)["waits_on"]["id"], "WB")

    def test_wait_update_generates_fresh_ids_and_rejects_duplicate_live_ids(self) -> None:
        args = ("--id", "T", "--wait-kind", "decision", "--wait-question-id", "R", "--wait-what", "지역")
        self.refused("update", *args, "--wait-id", "WT")
        self.success(self.cli("update", *args))
        first = self.node("T")["waits_on"]["id"]
        self.success(self.cli("update", *args))
        second = self.node("T")["waits_on"]["id"]
        self.assertTrue(first)
        self.assertTrue(second)
        self.assertNotEqual(first, second)
        self.refused("update", "--id", "B", "--wait-kind", "decision", "--wait-question-id", "Q", "--wait-what", "정책", "--wait-id", second)

    def test_replaced_or_cleared_wait_identity_cannot_be_reissued_without_a_decision(self) -> None:
        args = ("--id", "T", "--wait-kind", "decision", "--wait-question-id", "Q", "--wait-what", "정책")
        self.success(self.cli("update", *args, "--wait-id", "generation-one"))
        self.success(self.cli("update", *args, "--wait-id", "generation-two"))
        self.refused("update", *args, "--wait-id", "generation-one")
        self.success(self.cli("update", "--id", "T", "--clear-wait"))
        self.refused("update", *args, "--wait-id", "generation-two")
        self.assertNotIn("user_decisions", self.read()["meta"])

    def test_bound_wait_validation_does_not_depend_on_a_decision_log(self) -> None:
        valid = self.read()
        self.assertNotIn("user_decisions", valid["meta"])
        for patch in ({"id": []}, {"id": "WB"}, {"question_id": []}, {"id": None}, {"kind": "code"}):
            with self.subTest(wait=patch):
                damaged = copy.deepcopy(valid)
                self.node("T", damaged)["waits_on"].update(patch)
                self.assertTrue(wbs.validate_wbs(damaged))
        self.refused("update", "--id", "T", "--wait-question-id", "R")
        self.refused("update", "--id", "T", "--wait-kind", "code", "--wait-question-id", "R", "--wait-what", "선행 구현")

    def test_consumed_wait_identity_cannot_be_reissued(self) -> None:
        self.success(self.answer(extra=("--resolves", "T=WT")))
        for nid in ("T", "B"):
            with self.subTest(node=nid):
                self.refused("update", "--id", nid, "--wait-kind", "decision", "--wait-question-id", "Q", "--wait-what", "재질문", "--wait-id", "WT")

    def test_legacy_wait_is_preserved_until_explicitly_bound(self) -> None:
        self.success(self.cli("update", "--id", "T", "--wait-kind", "decision", "--wait-what", "기존 대기"))
        wait = self.node("T")["waits_on"]
        self.assertNotIn("question_id", wait)
        self.assertEqual(wbs.validate_wbs(self.read()), [])
        self.refused("decide", *self.answer_args(extra=("--resolves", "T=" + wait.get("id", "legacy-wait"))))

    def test_supersession_and_withdrawal_preserve_history_and_prior_effects(self) -> None:
        self.success(self.answer(extra=("--affects", "U", "--resolves", "T=WT")))
        first = copy.deepcopy(self.read()["meta"]["user_decisions"][0])
        self.success(self.answer(request="request-two", revision=1, supersedes="D1", chosen="B", options=()))
        second = copy.deepcopy(self.read()["meta"]["user_decisions"][1])
        self.assertEqual(second["options"], first["options"])
        self.success(self.answer(request="withdraw-three", revision=2, supersedes="D2", chosen=None, options=()))
        saved = self.read()
        log = saved["meta"]["user_decisions"]
        self.assertEqual(log[:2], [first, second])
        self.assertEqual([(d["id"], d["revision"]) for d in log], [("D1", 1), ("D2", 2), ("D3", 3)])
        self.assertEqual((log[-1]["action"], log[-1]["chosen"], log[-1]["supersedes"]), ("withdraw", None, "D2"))
        self.assertEqual([d["affects"] for d in log], [first["affects"]] * 3)
        self.assertNotIn("waits_on", self.node("T", saved))
        self.assertEqual(self.node("T", saved)["status"], "open")
        self.assertEqual(wbs.validate_wbs(saved), [])
        damaged = copy.deepcopy(saved)
        damaged["meta"]["user_decisions"][1]["affects"] = []
        self.assertTrue(wbs.validate_wbs(damaged), "supersession must retain the affected-card lineage")

    def test_late_successful_answer_replay_cannot_resurrect_withdrawn_choice(self) -> None:
        self.success(self.answer(extra=("--resolves", "T=WT")))
        self.success(self.answer(request="withdraw-two", revision=1, supersedes="D1", chosen=None, options=()))
        before = self.path.read_bytes()
        self.success(self.answer(extra=("--resolves", "T=WT")))
        self.assertEqual(self.path.read_bytes(), before)
        self.assertEqual(self.read()["meta"]["user_decisions"][-1]["action"], "withdraw")

    def test_supersession_requires_the_latest_answer_and_expected_revision(self) -> None:
        self.success(self.answer())
        for kwargs in (
            {"request": "late", "chosen": "B"},
            {"request": "no-parent", "revision": 1, "chosen": "B"},
            {"request": "unknown-parent", "revision": 1, "supersedes": "D99", "chosen": "B"},
            {"request": "wrong-question", "question_id": "R", "revision": 0, "supersedes": "D1", "chosen": "B"},
        ):
            with self.subTest(arguments=kwargs):
                self.refused("decide", *self.answer_args(**kwargs))
        self.success(self.answer(request="second", revision=1, supersedes="D1", chosen="B", options=()))
        self.refused("decide", *self.answer_args(request="fork", revision=2, supersedes="D1", chosen="A", options=()))

    def test_withdrawal_requires_an_active_answer_and_cannot_resolve_waits(self) -> None:
        self.refused("decide", *self.answer_args(chosen=None, options=()))
        self.success(self.answer())
        self.refused("decide", *self.answer_args(request="withdraw", revision=1, supersedes="D1", chosen=None, options=(), extra=("--resolves", "T=WT")))
        self.success(self.answer(request="withdraw", revision=1, supersedes="D1", chosen=None, options=()))
        self.refused("decide", *self.answer_args(request="withdraw-again", revision=2, supersedes="D2", chosen=None, options=()))
        self.success(self.answer(request="reactivate", revision=2, supersedes="D2", chosen="B", options=()))
        self.assertEqual(self.read()["meta"]["user_decisions"][-1]["action"], "answer")

    def test_question_definition_is_fixed_but_omitted_options_are_inherited(self) -> None:
        self.success(self.answer())
        self.refused("decide", *self.answer_args(request="changed-question", revision=1, supersedes="D1", question="다른 질문", chosen="B"))
        self.refused("decide", *self.answer_args(request="changed-options", revision=1, supersedes="D1", options=("A=다른 뜻", "B=최신 우선"), chosen="B"))
        self.success(self.answer(request="second", revision=1, supersedes="D1", options=(), chosen="B"))

    def test_retry_preserves_whether_options_were_explicit_or_inherited(self) -> None:
        self.success(self.answer())
        self.success(self.answer(request="second", revision=1, supersedes="D1", options=(), chosen="B"))
        before = self.path.read_bytes()
        self.success(self.answer(request="second", revision=1, supersedes="D1", options=(), chosen="B"))
        self.assertEqual(self.path.read_bytes(), before)
        # Fingerprints describe normalized command inputs, not state-dependent inherited fields.
        self.refused("decide", *self.answer_args(request="second", revision=1, supersedes="D1", chosen="B"))

    def test_same_choice_is_a_new_answer_only_with_explicit_lineage(self) -> None:
        self.success(self.answer())
        self.refused("decide", *self.answer_args(request="repeat-answer"))
        self.success(self.answer(request="repeat-answer", revision=1, supersedes="D1", options=()))
        log = self.read()["meta"]["user_decisions"]
        self.assertEqual([(d["chosen"], d["revision"]) for d in log], [("A", 1), ("A", 2)])

    def test_recording_reversal_does_not_grant_or_revoke_gate_approval(self) -> None:
        self.success(self.answer(extra=("--resolves", "G=WG")))
        self.assertEqual(self.node("G")["status"], "waiting_gate")
        self.assertNotIn("approved_by", self.node("G"))
        self.refused("update", "--id", "G", "--status", "done", "--evidence", "응답 수신")
        self.success(self.cli("update", "--id", "G", "--status", "done", "--approved-by", "사용자", "--evidence", "별도 승인 확인"))
        gate = copy.deepcopy(self.node("G"))
        ready = wbs.compute_ready(self.read())
        self.success(self.answer(request="withdraw", revision=1, supersedes="D1", chosen=None, options=()))
        self.assertEqual(self.node("G"), gate)
        self.assertEqual(wbs.compute_ready(self.read()), ready)
        self.assertIn("S", ready["ready_tasks"])

    def test_render_failure_retry_repairs_projection_without_duplicate_commit(self) -> None:
        args = self.answer_args(extra=("--resolves", "T=WT", "--render", str(self.project / "WBS.md")))
        with mock.patch.object(wbs, "_render_outputs", side_effect=OSError("render unavailable")):
            with mock.patch("sys.stderr"):
                self.assertEqual(wbs.main(["decide", str(self.path), *args]), 2)
        committed = self.path.read_bytes()
        self.assertEqual(len(self.read()["meta"]["user_decisions"]), 1)
        self.assertFalse((self.project / "WBS.md").exists())
        self.success(self.cli("decide", *args, "--render-html", str(self.project / "WBS.html")))
        self.assertEqual(self.path.read_bytes(), committed)
        self.assertIn("D1", (self.project / "WBS.md").read_text(encoding="utf-8"))
        self.assertIn('id="decisions"', (self.project / "WBS.html").read_text(encoding="utf-8"))

    def test_invalid_options_and_blank_fields_never_change_the_file(self) -> None:
        for kwargs in (
            {"options": ("A=첫 번째", "A=두 번째")},
            {"options": ("=이름",)},
            {"options": ("A=",)},
            {"chosen": "Z"},
            {"question": "  "},
            {"chosen": "  ", "options": ()},
        ):
            with self.subTest(arguments=kwargs):
                self.refused("decide", *self.answer_args(**kwargs))

    def test_saved_decision_validation_matches_cli_constraints_without_type_crashes(self) -> None:
        self.success(self.answer(extra=("--affects", "T", "--resolves", "T=WT")))
        valid = self.read()
        self.assertEqual(wbs.validate_wbs(valid), [])
        mutations = {
            "at": "not a timestamp",
            "question": "",
            "chosen": "Z",
            "options": "A=서버 우선",
            "affects": "T",
            "resolves": "T=WT",
            "revision": 0,
            "request_id": [],
            "request_fingerprint": "invalid",
        }
        for key, value in mutations.items():
            with self.subTest(field=key):
                damaged = copy.deepcopy(valid)
                damaged["meta"]["user_decisions"][0][key] = value
                self.assertTrue(wbs.validate_wbs(damaged), key)
        for options in ([None], [{"key": "A", "label": "one"}, {"key": "A", "label": "two"}], [{"key": "", "label": "name"}]):
            with self.subTest(options=options):
                damaged = copy.deepcopy(valid)
                damaged["meta"]["user_decisions"][0]["options"] = options
                self.assertTrue(wbs.validate_wbs(damaged))

    def test_legacy_records_and_log_only_calls_remain_compatible(self) -> None:
        data = self.read()
        legacy = {"id": "D30", "note": "과거 수입", "affects": ["과거 카드"], "question_id": "Q", "request_id": "request-one"}
        data["meta"]["user_decisions"] = [legacy, "과거 문자열"]
        self.write(data)
        self.success(self.cli("decide", "--question", "기록만 남김", "--chosen", "예", "--render", str(self.project / "WBS.md")))
        saved = self.read()
        self.assertEqual(saved["meta"]["user_decisions"][:2], [legacy, "과거 문자열"])
        self.assertEqual(saved["meta"]["user_decisions"][2]["id"], "D31")
        self.assertEqual(saved["nodes"], data["nodes"])
        self.assertNotIn("과거 수입", (self.project / "WBS.md").read_text(encoding="utf-8"))
        self.success(self.answer())
        saved = self.read()
        self.assertEqual(saved["meta"]["user_decisions"][:2], [legacy, "과거 문자열"])
        self.assertEqual((saved["meta"]["user_decisions"][-1]["id"], saved["meta"]["user_decisions"][-1]["revision"]), ("D32", 1))

    def test_renderer_preserves_source_and_shows_supersession_and_withdrawal(self) -> None:
        self.success(self.answer(extra=("--affects", "T",)))
        self.success(self.answer(request="second", revision=1, supersedes="D1", chosen="B", options=()))
        self.success(self.answer(request="withdraw", revision=2, supersedes="D2", chosen=None, options=()))
        before = self.path.read_bytes()
        self.success(self.cli("render", "--md", str(self.project / "WBS.md"), "--html", str(self.project / "WBS.html")))
        for path in (self.project / "WBS.md", self.project / "WBS.html"):
            rendered = path.read_text(encoding="utf-8")
            self.assertIn("대체됨: D2", rendered)
            self.assertIn("대체됨: D3", rendered)
            self.assertIn("철회", rendered)
            self.assertIn("D2 대체", rendered)
        page = (self.project / "WBS.html").read_text(encoding="utf-8")
        for did, pick in (("D1", "A. 서버 우선 · 대체됨: D2"), ("D2", "B. 최신 우선 · D1 대체 · 대체됨: D3"), ("D3", "철회 · D2 대체")):
            self.assertIn(json.dumps({"id": did, "pick": pick}, ensure_ascii=False), page)
        self.assertEqual(self.path.read_bytes(), before)
        data = self.read()
        original = copy.deepcopy(data)
        render_views.render_html(data, wbs.analyze_wbs(data))
        self.assertEqual(data, original)
        self.assertTrue(all("superseded_by" not in d for d in data["meta"]["user_decisions"]))


NOW = "2026-12-08 12:00"


def card(nid: str, status: str = "open", after: tuple[str, ...] = (), **extra) -> dict:
    node = {"id": nid, "title": f"카드 {nid}", "status": status, **extra}
    if after:
        node["after"] = list(after)
    return node


def plan_doc(*nodes: dict, **meta) -> dict:
    return {"version": 2, "meta": {"title": "Wave 계획 시험", **meta}, "nodes": list(nodes)}


def fresh(hours_ago: float) -> str:
    return (wbs.parse_timestamp(NOW) - timedelta(hours=hours_ago)).isoformat()


def waves(doc: dict) -> dict[str, int]:
    return {n["id"]: n["plan_wave"] for n in doc["nodes"] if "plan_wave" in n}


class WavePlanTest(unittest.TestCase):
    def cli(self, *argv: str, cwd: str | None = None) -> subprocess.CompletedProcess[str]:
        return subprocess.run([sys.executable, "-I", str(SCRIPT_DIR / "wbs.py"), *argv], capture_output=True, text=True, cwd=cwd)

    # --- remaining-work wave numbering (no stored plan) ---
    def test_display_waves_are_the_layout_plan_would_store(self) -> None:
        d = plan_doc(
            card("d1", "done", evidence=["ok"]),
            card("a", "open", ("d1",)),
            card("b", "open", ("a",)),
            card("c", "wip", ("d1",), last_activity_at=fresh(0.5)),
            card("e"),
            card("x", "blocked"),
            card("y", "open", ("x",)),
        )
        self.assertEqual(wbs.validate_wbs(d), [])
        info = wbs.analyze_wbs(d)
        plan = info["plan"]
        self.assertFalse(plan["stored"])
        self.assertIsNone(plan["current"])
        self.assertEqual(plan["violations"], [])
        # No stored plan: the layout `plan` would store, computed in memory (width 5).
        self.assertEqual(plan["wave_of"], {"a": 0, "b": 1, "c": 0, "e": 0, "y": 2})
        self.assertEqual(plan["hold"], ["x"])
        # Structural depth (all predecessors, any status) is unchanged for compatibility.
        self.assertEqual(info["wave_of"]["a"], 1)
        self.assertEqual(info["wave_of"]["b"], 2)
        self.assertEqual(info["wave_of"]["c"], 1)

    def test_critical_path_does_not_depend_on_stored_plan(self) -> None:
        d = plan_doc(card("a"), card("b", "open", ("a",)), card("c", "open", ("b",)), card("s1"), card("s2"))
        before = wbs.analyze_wbs(d)["critical_path"]
        planned = copy.deepcopy(d)
        wbs.assign_plan_waves(planned, width=1)
        self.assertEqual(wbs.analyze_wbs(planned)["critical_path"], before)
        self.assertEqual(before, ["a", "b", "c"])

    # --- Coffman-Graham layering ---
    def test_plan_coffman_graham_width_and_precedence(self) -> None:
        d = plan_doc(
            card("c1"), card("c2", "open", ("c1",)), card("c3", "open", ("c2",)),
            card("s1"), card("s2"), card("s3"),
        )
        assigned = wbs.assign_plan_waves(d, width=2)
        self.assertEqual(len(assigned), 6)
        self.assertEqual(waves(d), {"c1": 0, "s1": 0, "c2": 1, "s2": 1, "c3": 2, "s3": 2})
        self.assertEqual(d["meta"]["current_wave"], 0)
        self.assertEqual(wbs.plan_violations(d), [])
        counts: dict[int, int] = {}
        for w in waves(d).values():
            counts[w] = counts.get(w, 0) + 1
        self.assertTrue(all(v <= 2 for v in counts.values()))

    def test_plan_width_one_and_wide_dag_keeps_precedence(self) -> None:
        nodes = [card("r")] + [card(f"m{i}", "open", ("r",)) for i in range(5)] + [card("t", "open", tuple(f"m{i}" for i in range(5)))]
        d = plan_doc(*nodes)
        wbs.assign_plan_waves(d, width=3)
        w = waves(d)
        self.assertEqual(w["r"], 0)
        self.assertTrue(all(w[f"m{i}"] > w["r"] for i in range(5)))
        self.assertTrue(w["t"] > max(w[f"m{i}"] for i in range(5)))
        for wave in set(w.values()):
            self.assertLessEqual(sum(1 for v in w.values() if v == wave), 3)
        with self.assertRaises(ValueError):
            wbs.assign_plan_waves(copy.deepcopy(d), width=0)

    def test_plan_pins_wip_to_current_wave_and_counts_gates(self) -> None:
        d = plan_doc(
            card("w1", "wip", last_activity_at=fresh(1)), card("w2", "wip", last_activity_at=fresh(1)),
            card("w3", "wip", last_activity_at=fresh(1)),
            card("g", "waiting_gate", kind="gate"), card("o1"), card("o2"),
        )
        wbs.assign_plan_waves(d, width=2)
        w = waves(d)
        self.assertEqual([w["w1"], w["w2"], w["w3"]], [0, 0, 0])  # three wip in a width-2 wave
        self.assertTrue(all(w[x] >= 1 for x in ("g", "o1", "o2")))  # the wave is already full
        d2 = plan_doc(card("w1", "wip", last_activity_at=fresh(1)), card("o"), current_wave=2)
        wbs.assign_plan_waves(d2, width=5)
        self.assertEqual(waves(d2), {"w1": 2, "o": 2})

    def test_plan_puts_cards_waiting_on_blocked_after_every_planned_wave(self) -> None:
        d = plan_doc(
            card("x", "blocked"), card("y", "open", ("x",)), card("z", "open", ("y",)),
            card("f1"), card("f2"), card("f3"),
        )
        wbs.assign_plan_waves(d, width=1)
        w = waves(d)
        self.assertNotIn("x", w)  # held cards are never planned
        self.assertEqual({k: w[k] for k in ("f1", "f2", "f3")}, {"f1": 0, "f2": 1, "f3": 2})
        self.assertEqual((w["y"], w["z"]), (3, 4))
        self.assertEqual(wbs.plan_violations(d), [])
        failed = plan_doc(card("x", "failed"), card("y", "open", ("x",)), card("f"))
        wbs.assign_plan_waves(failed, width=5)
        self.assertNotIn("x", waves(failed))
        self.assertGreater(waves(failed)["y"], waves(failed)["f"])

    def test_plan_cli_idempotent_never_moves_and_assigns_only_missing(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "wbs.json"
            d = plan_doc(card("a"), card("b", "open", ("a",)), card("c"), card("d"))
            path.write_text(json.dumps(d), encoding="utf-8")
            first = self.cli("plan", str(path), "--width", "2")
            self.assertEqual(first.returncode, 0, first.stderr)
            planned = path.read_bytes()
            second = self.cli("plan", str(path), "--width", "2")
            self.assertEqual(second.returncode, 0, second.stderr)
            self.assertIn("배정할 카드 없음", second.stdout)
            self.assertEqual(path.read_bytes(), planned)  # nothing rewritten
            # Hand-place a card far away, add a new card: the hand placement stays, the new card is planned.
            self.assertEqual(self.cli("update", str(path), "--id", "c", "--plan-wave", "7").returncode, 0)
            self.assertEqual(self.cli("add", str(path), "--id", "e", "--title", "새 카드").returncode, 0)
            self.assertEqual(self.cli("plan", str(path), "--width", "2").returncode, 0)
            after = {n["id"]: n.get("plan_wave") for n in json.loads(path.read_text(encoding="utf-8"))["nodes"]}
            self.assertEqual(after["c"], 7)
            self.assertEqual({k: after[k] for k in ("a", "b", "d")}, {k: waves(json.loads(planned))[k] for k in ("a", "b", "d")})
            self.assertIsNotNone(after["e"])
            # `add` and `update` do not block on the plan invariants but say so.
            added = self.cli("add", str(path), "--id", "f", "--title", "또 새 카드")
            self.assertEqual(added.returncode, 0)
            self.assertIn("I3 f", added.stderr)
            self.assertEqual(self.cli("update", str(path), "--id", "c", "--clear-plan-wave").returncode, 0)

    # --- advance ---
    def test_advance_refuses_with_white_cards_then_allows_after_start(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "wbs.json"
            d = plan_doc(
                card("a"), card("b"), card("g", "waiting_gate", kind="gate"), card("w", "wip", last_activity_at=fresh(0.1)),
                card("n", "open", ("a",)),
            )
            path.write_text(json.dumps(d), encoding="utf-8")
            self.assertEqual(self.cli("advance", str(path)).returncode, 2)  # no plan yet
            self.assertEqual(self.cli("plan", str(path), "--width", "3").returncode, 0)
            planned = json.loads(path.read_text(encoding="utf-8"))
            self.assertEqual(waves(planned)["a"], 0)
            snap = path.read_bytes()
            refused = self.cli("advance", str(path))
            self.assertEqual(refused.returncode, wbs.EXIT_PLAN_REFUSED)
            self.assertEqual(wbs.EXIT_PLAN_REFUSED, 5)
            self.assertIn("a", refused.stderr)
            self.assertNotIn("g (Wave", refused.stderr)  # a gate waiting for a decision is not a white card
            self.assertNotIn("w (Wave", refused.stderr)  # neither is a started card
            self.assertEqual(path.read_bytes(), snap)
            white = [x for x in ("a", "b") if waves(planned)[x] <= 0]
            for nid in white:
                self.assertEqual(self.cli("update", str(path), "--id", nid, "--status", "wip").returncode, 0)
            ok = self.cli("advance", str(path))
            self.assertEqual(ok.returncode, 0, ok.stderr)
            self.assertEqual(json.loads(path.read_text(encoding="utf-8"))["meta"]["current_wave"], 1)

    # --- invariants, each caught by a mutation ---
    def planned_doc(self) -> dict:
        d = plan_doc(card("a"), card("b", "open", ("a",)), card("c", "open", ("b",)), card("s"), current_wave=0)
        wbs.assign_plan_waves(d, width=2)
        self.assertEqual(wbs.plan_violations(d), [])
        self.assertEqual(wbs.validate_wbs(d), [])
        return d

    def test_invariant_i1_white_card_before_current_wave(self) -> None:
        d = self.planned_doc()
        d["meta"]["current_wave"] = 1  # a and s still sit in Wave 0 and are not started
        bad = wbs.plan_violations(d)
        self.assertTrue(any(v.startswith("I1 a:") for v in bad), bad)
        # A started card in an earlier wave is not a violation.
        for n in d["nodes"]:
            if n["id"] in ("a", "s"):
                n["status"] = "wip"
                n["last_activity_at"] = fresh(0.1)
        self.assertFalse([v for v in wbs.plan_violations(d) if v.startswith("I1")])

    def test_invariant_i2_predecessor_must_be_in_earlier_wave(self) -> None:
        d = self.planned_doc()
        by = {n["id"]: n for n in d["nodes"]}
        by["b"]["plan_wave"] = by["a"]["plan_wave"]
        bad = wbs.plan_violations(d)
        self.assertTrue(any(v.startswith("I2 b:") and "a" in v for v in bad), bad)
        by["b"]["plan_wave"] = by["a"]["plan_wave"] - 1 if by["a"]["plan_wave"] else 0
        self.assertTrue(any(v.startswith("I2 b:") for v in wbs.plan_violations(d)))

    def test_invariant_i3_every_open_card_needs_plan_wave_once_a_plan_exists(self) -> None:
        d = self.planned_doc()
        next(n for n in d["nodes"] if n["id"] == "s").pop("plan_wave")
        self.assertEqual([v.split(":")[0] for v in wbs.plan_violations(d)], ["I3 s"])
        # A blocked or finished card needs none.
        by = {n["id"]: n for n in d["nodes"]}
        by["s"]["status"] = "blocked"
        self.assertEqual(wbs.plan_violations(d), [])
        by["s"]["status"] = "done"
        self.assertEqual(wbs.plan_violations(d), [])

    def test_validate_cli_fails_on_invariants_and_field_types(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "wbs.json"
            d = self.planned_doc()
            path.write_text(json.dumps(d), encoding="utf-8")
            ok = self.cli("validate", str(path))
            self.assertEqual(ok.returncode, 0, ok.stderr)
            self.assertIn("불변식 통과", ok.stdout)
            for label, mutate in (
                ("I1", lambda x: x["meta"].__setitem__("current_wave", 3)),
                ("I2", lambda x: next(n for n in x["nodes"] if n["id"] == "c").__setitem__("plan_wave", 0)),
                ("I3", lambda x: next(n for n in x["nodes"] if n["id"] == "s").pop("plan_wave")),
            ):
                broken = copy.deepcopy(d)
                mutate(broken)
                path.write_text(json.dumps(broken), encoding="utf-8")
                r = self.cli("validate", str(path))
                self.assertEqual(r.returncode, 2, label)
                self.assertIn(label, r.stderr)
            for bad in (-1, True, "2", 1.5):
                broken = copy.deepcopy(d)
                broken["nodes"][0]["plan_wave"] = bad
                self.assertTrue(any("plan_wave" in e for e in wbs.validate_wbs(broken)), bad)
            broken = copy.deepcopy(d)
            broken["meta"]["current_wave"] = -1
            self.assertTrue(any("current_wave" in e for e in wbs.validate_wbs(broken)))
            grouped = plan_doc({"id": "g", "title": "그룹", "kind": "group", "plan_wave": 1}, card("g.1"))
            self.assertTrue(any("g:" in e and "plan_wave" in e for e in wbs.validate_wbs(grouped)))

    def test_old_files_without_a_plan_validate_and_render(self) -> None:
        d = make_base()
        self.assertFalse(wbs.plan_stored(d))
        self.assertEqual(wbs.plan_violations(d), [])
        info = wbs.analyze_wbs(d, stale_hours=2.0)
        html_text = render_views.render_html(d, info)
        md_text = render_views.render_markdown(d, info)
        self.assertIn("wave-box wb-none", html_text)
        self.assertIn("- Wave 계획: 계획 미저장 · 화면용 배치(폭 5)", md_text)
        self.assertIn("## 3. WBS 간트", md_text)
        r = self.cli("validate", str(SCRIPT_DIR.parent / "guide" / "wbs.json"))
        self.assertEqual(r.returncode, 0, r.stderr)

    # --- views ---
    def view_doc(self) -> dict:
        d = plan_doc(
            {"id": "1", "title": "그룹 하나", "kind": "group"},
            card("1.1", "done", evidence=["ok"]),
            card("1.2", "wip", ("1.1",), owner="lane-a", last_activity_at=fresh(30)),
            card("1.3", "wip", ("1.1",), owner="lane-b", last_activity_at=fresh(0.5)),
            card("1.4", "open", ("1.2",)),
            card("1.5", "blocked", ("1.1",), waits_on={"kind": "decision", "what": "승인", "since": "2026-12-07 10:00"}),
            card("1.6", "open", ("1.5",)),
            {"id": "2", "title": "그룹 둘", "kind": "group"},
            card("2.1", "open"),
            card("2.2", "waiting_gate", kind="gate"),
            axis=["기준 축 하나"], unknowns=["미확인 하나"],
        )
        wbs.assign_plan_waves(d, width=2)
        return d

    def test_html_view_has_lane_board_invariant_box_gantt_stale_marks_and_order(self) -> None:
        d = self.view_doc()
        info = wbs.analyze_wbs(d, now=wbs.parse_timestamp(NOW), stale_hours=2.0)
        page = render_views.render_html(d, info)
        self.assertIn("wave-box wb-ok", page)
        self.assertIn("현재 Wave 0 · 불변식 통과", page)
        self.assertIn('class="g-table"', page)
        self.assertIn("완료 항목 숨기기", page)
        self.assertIn('id="gHideDone" checked', page)
        self.assertIn('data-focus="1.4"', page)
        self.assertIn('<th class="g-w g-cur">W0 · 현재</th>', page)
        self.assertIn("<th>WBS</th>", page)
        self.assertIn('"dag_standalone": "단독 완료 {n}"', page)
        self.assertIn('id="laneDetail"', page)
        self.assertIn("완료된 선행", page)
        self.assertIn("(지남)", page)
        self.assertIn("· 현재", page)
        self.assertIn('id="dagTopScroll"', page)
        self.assertIn("overflow-x: scroll", page)
        self.assertIn("정체 30.0h", page)  # the idle lane, in the alert, the Gantt bar tooltip and the payload
        self.assertNotIn("정체 0.5h", page)
        self.assertNotIn("g-stale", page)  # no stall mark on the Gantt row
        self.assertNotIn("b-stale", page)  # nor in the tree
        self.assertIn("정체 의심 wip:", page)  # the alert
        self.assertIn('<span class="kpi-stale"><span class="nw">정체 의심 1</span></span>', page)  # the red line under 진행 중
        order = [page.index(x) for x in ('id="wbsChart"', 'id="dagPanel"', 'id="wbsTree"', 'id="metaBox"', 'id="alerts"')]
        self.assertEqual(order, sorted(order))
        self.assertIn('<details class="panel" id="dagPanel" open>', page)
        # blocked cards sit in the hold band, never in a wave column
        self.assertIn('"col": "hold"', page)
        # Rows: the finished leaf is hidden by default through its data-done flag.
        self.assertIn('data-done="1" data-focus="1.1"', page)

    def test_html_view_reports_violations_in_red(self) -> None:
        d = self.view_doc()
        d["meta"]["current_wave"] = 5
        info = wbs.analyze_wbs(d, now=wbs.parse_timestamp(NOW), stale_hours=2.0)
        page = render_views.render_html(d, info)
        self.assertIn("wave-box wb-bad", page)
        self.assertIn("불변식 위반", page)
        self.assertIn("I1 ", page)
        md = render_views.render_markdown(d, info)
        self.assertIn("불변식 위반", md)

    def test_markdown_view_has_wave_table_gantt_and_stale_marks(self) -> None:
        d = self.view_doc()
        info = wbs.analyze_wbs(d, now=wbs.parse_timestamp(NOW), stale_hours=2.0)
        md = render_views.render_markdown(d, info)
        self.assertIn("- Wave 계획: 현재 Wave 0 · 불변식 통과", md)
        self.assertIn("### Wave 배치", md)
        self.assertIn("Wave 0 · 현재", md)
        self.assertIn("| Wave 미배정 (1장) | `1.5` |", md)
        self.assertIn("| 결정 대기 (`blocked`) | `1.5` |", md)
        self.assertIn("`blocked` (결정 대기)", md)
        self.assertIn("## 3. WBS 간트 (Wave 축)", md)
        self.assertIn("| WBS | 항목 | 담당 | 상태 · 진척 | 완료 | W0 · 현재 |", md)
        self.assertIn("██", md)
        self.assertIn("▬▬", md)
        self.assertIn("`1.2`(정체 30.0h)", md)
        self.assertIn("정체 의심 (`wip`, `>= 2h`)", md)
        self.assertIn("(WIP STALE)", md)
        self.assertNotIn("`1.3`(정체", md)
        self.assertIn("## 4. WBS 계층 트리 및 상태", md)

    def test_stale_threshold_matches_stale_command(self) -> None:
        now = wbs.parse_timestamp(NOW)
        d = plan_doc(
            card("young", "wip", last_activity_at=fresh(1.9)),
            card("edge", "wip", last_activity_at=fresh(2.0)),
        )
        info = wbs.analyze_wbs(d, now=now, stale_hours=2.0)
        self.assertEqual([r["id"] for r in info["stale_wip"]], ["edge"])
        self.assertEqual([r["id"] for r in wbs.compute_stale_wip(d, hours=2.0, now=now)], ["edge"])

    def test_render_cli_takes_now_and_stale_hours(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "wbs.json"
            path.write_text(json.dumps(self.view_doc()), encoding="utf-8")
            r = self.cli("render", str(path), "--now", NOW, "--stale-hours", "40")
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertNotIn("정체 30.0h", (Path(tmp) / "WBS.md").read_text(encoding="utf-8"))
            r = self.cli("render", str(path), "--now", NOW)
            self.assertIn("정체 30.0h", (Path(tmp) / "WBS.md").read_text(encoding="utf-8"))

    def test_status_text_lists_wave_plan(self) -> None:
        d = self.view_doc()
        info = wbs.analyze_wbs(d)
        text = wbs.format_status_text(d, info)
        self.assertIn("[Wave 계획] 현재 Wave 0 · 불변식 통과", text)
        self.assertIn("W0 (현재):", text)
        self.assertIn("보류: 1.5", text)


# --- Approved view design: references/view-design.md is checked against the code and the rendered pages ---

GUIDE = SCRIPT_DIR.parent / "guide" / "wave-plan"
SPEC_PATH = SCRIPT_DIR.parent / "references" / "view-design.md"
NODE_RE = re.compile(
    r'<g class="node-g" data-id="([^"]+)" data-state="([^"]*)" data-col="([^"]*)" transform="translate\((-?[\d.]+),(-?[\d.]+)\)">(.*?)</g>', re.S)
EDGE_RE = re.compile(r'<path class="edge-p([^"]*)" data-from="([^"]*)" data-to="([^"]*)"(?: data-group="1" data-items="([^"]*)")? d="([^"]+)"')
CHECKED_RULES: set[str] = set()

STUB_RUNNER = r"""
const vm = require('node:vm');
const html = require('node:fs').readFileSync(0, 'utf8');
const script = html.slice(html.lastIndexOf('<script>') + 8, html.lastIndexOf('</script>'));
const els = {};
function mk(id) {
  if (els[id]) return els[id];
  const e = { id, innerHTML: '', textContent: '', value: '', hidden: true, style: {}, dataset: {}, scrollLeft: 0, firstElementChild: { style: {} }, _l: {},
    classList: { add() {}, remove() {}, toggle(c, v) { e._toggled = [c, v]; }, contains() { return false; } },
    addEventListener(t, f) { (e._l[t] ||= []).push(f); }, querySelectorAll() { return []; }, querySelector() { return null; }, scrollIntoView() {} };
  return (els[id] = e);
}
const rows = JSON.parse(process.argv[1] || '[]').map(id => { const r = mk('row:' + id); r.dataset.focus = id; return r; });
const document = { _l: {}, addEventListener(t, f) { (this._l[t] ||= []).push(f); },
  getElementById: mk, querySelectorAll: sel => (sel === 'tr.g-leaf' ? rows : []), querySelector: () => null };
const win = { scrollY: 0, innerHeight: 900, scrollTo(o) { win.scrollY = o.top; } };
const ctx = vm.createContext({ document, window: win, CSS: { escape: x => x }, setTimeout() {} });
vm.runInContext(script, ctx);
const out = { dag: els.dagWrap.innerHTML, head: els.dagHead.innerHTML, button: els.btnDagScope.textContent,
  topWidth: els.dagTopScroll.firstElementChild.style.width,
  handlers: typeof els.dagTopScroll.onscroll === 'function' && typeof els.dagWrap.onscroll === 'function' };
if (out.handlers) {
  els.dagTopScroll.scrollLeft = 50; els.dagTopScroll.onscroll(); out.wrapFollowsTop = els.dagWrap.scrollLeft;
  els.dagWrap.scrollLeft = 70; els.dagWrap.onscroll(); out.topFollowsWrap = els.dagTopScroll.scrollLeft;
  // A smooth scroll moves on before the other side reports the position it was given; that late echo must not pull it back.
  els.dagWrap.scrollLeft = 90; els.dagTopScroll.onscroll(); out.wrapKeepsMoving = els.dagWrap.scrollLeft; els.dagWrap.onscroll();
  els.dagTopScroll.scrollLeft = 40; els.dagTopScroll.onscroll(); els.dagTopScroll.scrollLeft = 20; els.dagWrap.onscroll();
  out.topKeepsMoving = els.dagTopScroll.scrollLeft; els.dagTopScroll.onscroll(); out.wrapCaughtUp = els.dagWrap.scrollLeft;
  els.dagWrap.scrollLeft = 0; els.dagWrap.onscroll();
}
// The other scope of the DAG button, then back.
els.btnDagScope._l.click[0](); out.dagOther = els.dagWrap.innerHTML; out.buttonOther = els.btnDagScope.textContent; els.btnDagScope._l.click[0]();
// Folds of finished work (D14): open every one, then close them again.
const unesc = s => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const foldKeys = [...out.dag.matchAll(/<g class="fold" data-fold="([^"]*)"/g)].map(m => unesc(m[1]));
foldKeys.forEach(k => vm.runInContext(`laneFold(${JSON.stringify(k)})`, ctx)); out.dagOpen = els.dagWrap.innerHTML;
foldKeys.forEach(k => vm.runInContext(`laneFold(${JSON.stringify(k)})`, ctx)); out.dagClosedAgain = els.dagWrap.innerHTML === out.dag;
// A folded card picked in the tree stays folded and selected; picked on the board or in the panel, its fold opens.
const folded = out.dag.match(/<g class="fold" data-fold="[^"]*" data-items="([^" ]+)/);
if (folded) {
  const fid = unesc(folded[1]); out.foldPick = fid;
  vm.runInContext(`selectNode(${JSON.stringify(fid)}, false); renderDag()`, ctx);
  out.foldTreeDrawn = els.dagWrap.innerHTML.includes(`data-id="${fid}"`); out.foldTreeKept = vm.runInContext('selectedId', ctx);
  vm.runInContext(`clearSelection(); selectNode(${JSON.stringify(fid)})`, ctx);
  out.foldBoardDrawn = els.dagWrap.innerHTML.includes(`data-id="${fid}"`);
  vm.runInContext('clearSelection(); laneOpen.clear(); renderDag()', ctx);
}
out.viewAtLoad = [mk('boardView').hidden, mk('dagView').hidden, mk('boardHero').hidden];
if (rows.length) { rows[0]._l.click[0](); out.focused = vm.runInContext('selectedId', ctx); out.viewAfterRow = [mk('boardView').hidden, mk('dagView').hidden, mk('boardHero').hidden]; }
const hide = mk('gHideDone'); hide.checked = false; hide._l.change[0]({ target: hide }); out.toggled = mk('wbsChart')._toggled;
out.treeLabels = vm.runInContext('Object.fromEntries(DATA.nodes.filter(n => !n.isGroup).map(n => [n.id, statusLabel(n)[0]]))', ctx);
const pick = process.argv[2];
if (pick) {
  vm.runInContext('selectedId = null', ctx);
  vm.runInContext(`selectNode(${JSON.stringify(pick)}); selectNode(${JSON.stringify(pick)});`, ctx);
  out.selectedTwice = vm.runInContext('selectedId', ctx);
  vm.runInContext(`laneDetailFill(${JSON.stringify(pick)})`, ctx);
  out.panel = els.laneDetail.innerHTML; out.panelHidden = els.laneDetail.hidden;
  els.btnClearSel._l.click[0]();
  out.cleared = vm.runInContext('selectedId', ctx); out.panelHiddenAfterClear = els.laneDetail.hidden;
  vm.runInContext(`selectNode(${JSON.stringify(pick)}, false)`, ctx);
  out.treePanelHidden = els.laneDetail.hidden;
  vm.runInContext(`clearSelection(); focusNode(${JSON.stringify(pick)}); selectNode(${JSON.stringify(pick)})`, ctx);
  out.focusThenCardPanel = !els.laneDetail.hidden;
  // Leaving DAG·상세 closes the panel and keeps the selection; a later redraw keeps it closed.
  vm.runInContext('showView("board"); renderDag()', ctx);
  out.boardPanelHidden = els.laneDetail.hidden; out.boardKeepsSelection = vm.runInContext('selectedId', ctx);
  vm.runInContext('showView("dag")', ctx);
  els.btnClearSel._l.click[0]();
}
// Arrow keys move the view: ignored until the board was clicked and inside inputs; then left and right step a column,
// up and down a lane, and the selection stays.
const keyRun = JSON.parse(process.argv[3] || 'null');
if (keyRun) {
  const press = (key, target) => { const ev = { key, target: target || {}, defaultPrevented: false, preventDefault() { ev.defaultPrevented = true; } };
    document._l.keydown.forEach(f => f(ev)); return ev.defaultPrevented; };
  const wrap = els.dagWrap;
  Object.assign(wrap, { scrollWidth: 5000, clientWidth: 800, scrollLeft: 0,
    getBoundingClientRect: () => ({ top: 400 - win.scrollY, bottom: 3400 - win.scrollY, left: 0, right: 800, width: 800, height: 3000 }) });
  els.dagHead.offsetHeight = 80;
  vm.runInContext(`clearSelection(); selectNode(${JSON.stringify(keyRun.start)})`, ctx);
  out.keyBeforeBoard = press('ArrowRight') || wrap.scrollLeft;
  document._l.pointerdown.forEach(f => f({ target: { closest: s => (s.includes('#dagPanel') ? {} : null) } }));
  out.keyInInput = press('ArrowRight', { closest: s => (s.includes('input') ? {} : null) }) || wrap.scrollLeft;
  out.colSteps = ['ArrowRight', 'ArrowRight', 'ArrowLeft'].map(k => { press(k); return wrap.scrollLeft; });
  out.laneSteps = ['ArrowDown', 'ArrowDown', 'ArrowUp'].map(k => { press(k); return win.scrollY; });
  out.keySelection = vm.runInContext('selectedId', ctx);
  vm.runInContext('clearSelection()', ctx);
  for (const k of ['scrollWidth', 'clientWidth', 'getBoundingClientRect']) delete wrap[k];
  wrap.scrollLeft = 0; win.scrollY = 0;
}
// A board drawn for one width is drawn again when the width changes (resize, or reopening the panel).
const svgWidth = () => +(els.dagWrap.innerHTML.match(/<svg class="dag lanes"[^>]* width="([\d.]+)"/) || [])[1];
const drawnW = svgWidth(); els.dagWrap.clientWidth = 4000; els.dagPanel._l.toggle[0](); out.refitWider = svgWidth() > drawnW;
console.log(JSON.stringify(out));
"""


def read_spec_tables() -> dict[str, list[list[str]]]:
    text = SPEC_PATH.read_text(encoding="utf-8")
    tables: dict[str, list[list[str]]] = {}
    lines = text.splitlines()
    for i, line in enumerate(lines):
        m = re.fullmatch(r"<!-- table:([a-z-]+) -->", line.strip())
        if not m:
            continue
        rows: list[list[str]] = []
        for row in lines[i + 1:]:
            if not row.startswith("|"):
                if rows:
                    break
                continue
            cells = [c.strip().strip("`") for c in row.strip().strip("|").split("|")]
            rows.append(cells)
        tables[m.group(1)] = rows[2:]  # drop the header and the separator
    return tables


def run_page_script(page: str, rows: list[str] | None = None, pick: str = "", keys: dict | None = None) -> dict:
    node = shutil.which("node")
    if node is None:
        raise AssertionError("node is required to run the page script")
    argv = [node, "-e", STUB_RUNNER, json.dumps(rows or []), pick, json.dumps(keys)]
    run = subprocess.run(argv, input=page, capture_output=True, text=True, timeout=30)
    if run.returncode != 0:
        raise AssertionError(f"page script failed: {run.stderr[-400:]}")
    return json.loads(run.stdout)


def parse_dag(svg: str, head: str = "") -> dict:
    """Cards, finished cards, edges, column heads and lane titles of the lane board."""
    cards, done = [], []
    for nid, state, col, x, y, inner in NODE_RE.findall(svg):
        body = re.search(r'<rect class="(card-body|done-card)" width="([\d.]+)" height="([\d.]+)" rx="([\d.]+)" fill="([^"]+)" stroke="([^"]+)"', inner)
        item = {"id": nid, "state": state, "col": col, "x": float(x), "y": float(y), "w": float(body.group(2)), "h": float(body.group(3)),
                "fill": body.group(5), "stroke": body.group(6), "text": " ".join(re.findall(r">([^<>]+)<", inner))}
        if body.group(1) == "done-card":
            item["indirect"] = body.group(4) == "6"
            done.append(item)
            continue
        stripe = re.search(r'<rect class="stripe"[^>]* fill="([^"]+)"', inner)
        badge = re.search(r'<rect class="badge"[^>]* fill="([^"]+)"', inner)
        tag = re.search(r'<rect class="stale-tag" x="([\d.-]+)" y="[^"]+" width="([\d.]+)"[^>]* fill="([^"]+)" stroke="([^"]+)"/><text[^>]*>([^<]*)</text>', inner)
        badge_x = re.search(r'<rect class="badge" x="([\d.-]+)"', inner)
        item.update(stripe=stripe.group(1), badge=badge.group(1), stale=tag.group(5) if tag else None,
                    stale_fill=tag.group(3) if tag else None, stale_stroke=tag.group(4) if tag else None,
                    stale_right=float(tag.group(1)) + float(tag.group(2)) if tag else None, badge_x=float(badge_x.group(1)),
                    wait=' class="wait-mark"' in inner, xref=inner.count('class="xref"'))
        cards.append(item)
    edges = [{"cls": set(c.split()), "from": f, "to": t, "items": i.split() if i else None, "d": d} for c, f, t, i, d in EDGE_RE.findall(svg)]
    heads = sorted((float(x), t) for x, t in re.findall(r'<text class="col-head" x="([\d.]+)"[^>]*>([^<]*)</text>', head))
    cur = re.findall(r'<rect class="cur-col" x="(-?[\d.]+)" y="[^"]+" width="[^"]+" height="[^"]+" rx="12" fill="([^"]+)"', svg + head)
    lanes = [(float(y), g) for g, y in re.findall(r'<text class="lane-title" data-lane="([^"]*)" x="[\d.]+" y="([\d.]+)"', svg)]
    folds = [{"key": html.unescape(k), "items": html.unescape(i).split(), "kind": kind, "open": o == "true", "label": html.unescape(label)}
             for k, i, kind, o, label in re.findall(
                 r'<g class="fold" data-fold="([^"]*)" data-items="([^"]*)" data-kind="(\w+)" role="button" tabindex="0" aria-expanded="(true|false)"'
                 r'[^>]*>.*?<text class="fold-t"[^>]*>([^<]*)</text></g>', svg)]
    return {"cards": cards, "done": done, "edges": edges, "heads": heads, "cur": cur, "lanes": lanes, "folds": folds,
            "standalone": sum(f["kind"] == "rest" for f in folds), "svg": svg, "head": head}


def path_segments(d: str) -> list[tuple[float, float, float, float]]:
    """Straight pieces of an edge path (M/L); curves only move the pen."""
    segs, cur = [], (0.0, 0.0)
    for cmd, args in re.findall(r"([MLQC])([^MLQC]*)", d):
        nums = [float(v) for v in re.findall(r"-?[\d.]+", args)]
        end = (nums[-2], nums[-1])
        if cmd == "L":
            segs.append((cur[0], cur[1], end[0], end[1]))
        cur = end
    return segs


def doc_by_id(doc: dict) -> dict[str, dict]:
    return {n["id"]: n for n in doc["nodes"]}


class ReadyRankingTest(unittest.TestCase):
    """Issue #68: `ready` ranks startable cards by the longest remaining chain, not by wave."""

    @staticmethod
    def two_worker_makespan(doc: dict, durations: dict[str, int], rank: bool) -> int:
        """List scheduling with two workers: each free worker takes the first `ready` card."""
        status: dict[str, str] = {}
        running: dict[str, int] = {}
        clock = 0
        while True:
            ready = wbs.compute_ready(doc, override_status=status)["ready_tasks"]
            if not rank:
                topo = wbs._topo_order(doc["nodes"], wbs.ordered_leaf_ids(doc["nodes"]))
                ready.sort(key=topo.index)
            for nid in ready:
                if len(running) >= 2:
                    break
                status[nid] = "wip"
                running[nid] = clock + durations[nid]
            if not running:
                return clock
            nid = min(running, key=lambda x: (running[x], x))
            clock = running.pop(nid)
            status[nid] = "done"

    def issue_doc(self) -> dict:
        # WBS order puts the two independent cards first, so the old first-in rule starts B and D.
        return plan_doc(card("B"), card("D"), card("A"), card("C", after=("A",)))

    def test_long_chain_card_goes_first_where_the_old_rule_did_not(self) -> None:
        d = self.issue_doc()
        self.assertEqual(wbs.validate_wbs(d), [])
        r = wbs.compute_ready(d)
        self.assertEqual(r["ready_tasks"], ["A", "B", "D"])
        self.assertEqual(r["ready_chain"], {"A": 1, "B": 0, "D": 0})
        old = wbs._topo_order(d["nodes"], wbs.ordered_leaf_ids(d["nodes"]))
        self.assertEqual([x for x in old if x in r["ready_tasks"]], ["B", "D", "A"])
        durations = {"A": 1, "B": 5, "C": 10, "D": 5}
        # Old rule: B and D first, 16. New rule: A first, 15. The issue's 11 also needs C before D once
        # A is done; both then have chain 0, and a card-count rule without durations cannot pick C before D
        # (known limit, documented in references/schema-and-cli.md).
        self.assertEqual(self.two_worker_makespan(d, durations, rank=False), 16)
        self.assertEqual(self.two_worker_makespan(d, durations, rank=True), 15)

    def test_ties_keep_topological_and_wbs_order(self) -> None:
        d = plan_doc(card("P"), card("Q"), card("R"), card("P2", after=("P",)), card("R2", after=("R",)))
        self.assertEqual(wbs.compute_ready(d)["ready_tasks"], ["P", "R", "Q"])
        flat = plan_doc(card("z"), card("y"), card("x"))
        self.assertEqual(wbs.compute_ready(flat)["ready_tasks"], ["z", "y", "x"])

    def test_equal_chains_follow_the_earlier_wave(self) -> None:
        # Stored plan: the current-wave card beats a later-wave card that comes first in WBS order.
        d = plan_doc(card("L", plan_wave=2), card("E", plan_wave=0), card("M", plan_wave=1), current_wave=0)
        self.assertEqual(wbs.compute_ready(d)["ready_tasks"], ["E", "M", "L"])
        # Partial plan: an unstored card uses its computed display wave.
        part = plan_doc(card("L", plan_wave=3), card("N"), current_wave=0)
        self.assertEqual(wbs.compute_wave_plan(part)["wave_of"]["N"], 0)
        self.assertEqual(wbs.compute_ready(part)["ready_tasks"], ["N", "L"])
        # No stored plan: computed waves still break ties, and a held card with no wave goes last.
        free = plan_doc(card("X"), card("Y"), card("Z", after=("X",)), card("H", hold=True))
        self.assertFalse(wbs.compute_wave_plan(free)["stored"])
        r = wbs.compute_ready(free)
        self.assertEqual(set(r["ready_tasks"]), {"X", "Y", "H"})
        self.assertEqual(r["ready_tasks"][-1], "H")
        # Chain length still beats wave.
        d2 = plan_doc(card("A", plan_wave=0), card("B", plan_wave=4), card("B1", after=("B",), plan_wave=5), current_wave=0)
        self.assertEqual(wbs.compute_ready(d2)["ready_tasks"], ["B", "A"])

    def test_finished_and_cancelled_cards_do_not_count(self) -> None:
        d = plan_doc(
            card("X", "done", evidence=["ok"]),
            card("Y", after=("X",)),
            card("Z", after=("Y",)),
            card("K"),
            card("K1", "cancelled", after=("K",)),
            card("K2", after=("K1",)),
            card("M"),
            card("M1", after=("M",)),
            card("M2", after=("M1",)),
        )
        self.assertEqual(wbs.validate_wbs(d), [])
        r = wbs.compute_ready(d)
        # The done predecessor X adds nothing to Y; the cancelled K1 cuts K's chain.
        self.assertEqual(r["ready_chain"]["Y"], 1)
        self.assertEqual(r["ready_chain"]["K"], 0)
        self.assertEqual(r["ready_chain"]["M"], 2)
        self.assertEqual(r["ready_tasks"][:2], ["M", "Y"])
        self.assertNotIn("X", r["ready_chain"])

    def test_gates_stay_separate_and_waiting_cards_go_last(self) -> None:
        d = plan_doc(
            card("W", waits_on={"kind": "schedule", "what": "창구", "since": NOW}),
            card("W1", after=("W",)), card("W2", after=("W1",)), card("W3", after=("W2",)),
            card("S"),
            card("G", kind="gate"),
            card("G1", after=("G",)),
            card("H", kind="gate"),
        )
        self.assertEqual(wbs.validate_wbs(d), [])
        r = wbs.compute_ready(d)
        self.assertEqual(r["ready_chain"]["W"], 3)
        self.assertEqual(r["ready_tasks"], ["S", "W"])
        self.assertEqual(r["ready_gates"], ["G", "H"])
        self.assertEqual(r["ready_chain"]["G"], 1)

    def test_ranking_keeps_the_ready_contract(self) -> None:
        d = plan_doc(
            card("U", "wip", exclusive_resources=["db"], last_activity_at=fresh(0.1)),
            card("V", exclusive_resources=["db"]),
            card("V1", after=("V",)),
            card("L1", exclusive_resources=["cache"]),
            card("L2", exclusive_resources=["cache"]),
            card("L3", after=("L2",)),
            card("N"),
        )
        r = wbs.compute_ready(d)
        self.assertEqual(r["ready_tasks"], ["L2", "L1", "N"])
        self.assertEqual(r["waiting_resource"], [{"id": "V", "conflicts": ["db(점유:U)"]}])
        self.assertEqual(r["mutual_conflicts"], [{"resource": "cache", "nodes": ["L2", "L1"]}])
        self.assertEqual(wbs.analyze_wbs(d)["ready_tasks"], r["ready_tasks"])

    def test_cli_shows_the_chain(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            path = Path(td) / "wbs.json"
            path.write_text(json.dumps(self.issue_doc(), ensure_ascii=False), encoding="utf-8")
            run = lambda *a: subprocess.run([sys.executable, "-I", str(SCRIPT_DIR / "wbs.py"), *a], capture_output=True, text=True)
            text = run("ready", str(path))
            self.assertEqual(text.returncode, 0, text.stderr)
            # Default output keeps one ID per line; only the order changed.
            self.assertEqual(text.stdout.splitlines(), ["A", "B", "D"])
            chained = run("ready", str(path), "--chain")
            self.assertEqual(chained.stdout.splitlines(), ["A\t뒤 사슬 1", "B\t뒤 사슬 0", "D\t뒤 사슬 0"])
            js = json.loads(run("ready", str(path), "--json").stdout)
            self.assertEqual(js["ready_tasks"], ["A", "B", "D"])
            self.assertEqual(js["ready_chain"], {"A": 1, "B": 0, "D": 0})
            status = run("status", str(path)).stdout
            self.assertIn("  - A (task, 뒤 사슬 1): 카드 A", status)
            self.assertLess(status.index("  - A (task"), status.index("  - B (task"))


class CardLearningTest(unittest.TestCase):
    """Understanding checks on done cards: record, skip and undo, delayed recheck, modes."""

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.wjson = Path(self.tmp.name) / "wbs.json"
        self.run_cli("init", "--title", "학습")
        self.run_cli("add", "--id", "1", "--title", "경로 수정")
        self.run_cli("add", "--id", "2", "--title", "설명 줄이기", "--after", "1")
        self.run_cli("update", "--id", "1", "--status", "done", "--evidence", "c1")

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def run_cli(self, cmd: str, *argv: str, code: int = 0) -> subprocess.CompletedProcess[str]:
        r = subprocess.run([sys.executable, str(SCRIPT_DIR / "wbs.py"), cmd, str(self.wjson), *argv], capture_output=True, text=True)
        self.assertEqual(r.returncode, code, r.stdout + r.stderr)
        self.assertNotIn("Traceback", r.stderr)
        return r

    def data(self) -> dict:
        return json.loads(self.wjson.read_text(encoding="utf-8"))

    def node(self, nid: str) -> dict:
        return next(n for n in self.data()["nodes"] if n["id"] == nid)

    CHECK = ("--question", "조건이 바뀌면?", "--option", "a=유지", "--option", "b=변경", "--answer", "b")
    NOTES = ("--what-said", "경로 쪼갬", "--what", "경로를 조각으로 나눠 썼다.",
             "--why-said", "점검 오탐", "--why", "점검기가 경로 문자열을 패키지 파일로 오인했다.")

    def test_confirm_keeps_said_and_text_and_else_is_optional(self) -> None:
        self.run_cli("learn", "--id", "1", *self.CHECK, "--chosen", "a", *self.NOTES)
        learn = self.node("1")["learn"]
        self.assertEqual(learn["state"], "confirmed")
        self.assertFalse(learn["check"]["correct"])
        self.assertEqual(learn["notes"]["what"], {"said": "경로 쪼갬", "text": "경로를 조각으로 나눠 썼다."})
        self.assertNotIn("else", learn["notes"])
        # A second confirmation is refused and changes nothing.
        before = self.wjson.read_bytes()
        self.run_cli("learn", "--id", "1", *self.CHECK, "--chosen", "b", *self.NOTES, code=2)
        self.assertEqual(self.wjson.read_bytes(), before)

    def test_refuses_open_cards_missing_notes_and_bad_keys_without_writing(self) -> None:
        before = self.wjson.read_bytes()
        self.run_cli("learn", "--id", "2", *self.CHECK, "--chosen", "a", *self.NOTES, code=2)
        self.run_cli("learn", "--id", "1", *self.CHECK, "--chosen", "z", *self.NOTES, code=2)
        self.run_cli("learn", "--id", "1", *self.CHECK, "--chosen", "a", "--what-said", "x", "--what", "y", code=2)
        self.run_cli("learn", "--id", "1", *self.CHECK, "--chosen", "a", *self.NOTES, "--else-said", "상한", code=2)
        self.assertEqual(self.wjson.read_bytes(), before)

    def test_skip_needs_no_reason_and_can_be_undone(self) -> None:
        self.run_cli("learn", "--id", "1", "--skip")
        self.assertEqual(self.node("1")["learn"]["state"], "skipped")
        self.assertEqual(wbs.learning_queue(self.data())["skipped"], ["1"])
        self.run_cli("learn", "--id", "1", "--unskip")
        self.assertNotIn("learn", self.node("1"))
        self.assertEqual(wbs.learning_queue(self.data())["unchecked"], ["1"])
        self.run_cli("learn", "--id", "1", "--unskip", code=2)

    def test_recheck_is_due_after_the_configured_days_and_wrong_answers_need_a_correction(self) -> None:
        self.run_cli("learn", "--id", "1", *self.CHECK, "--chosen", "b", *self.NOTES)
        at = wbs.parse_timestamp(self.node("1")["learn"]["check"]["at"])
        data = self.data()
        self.assertEqual(wbs.learning_queue(data, now=at + timedelta(days=6))["confirmed"], ["1"])
        self.assertEqual(wbs.learning_queue(data, now=at + timedelta(days=7))["recheck"], ["1"])
        self.run_cli("meta", "--learn-recheck-days", "3")
        self.assertEqual(wbs.learning_queue(self.data(), now=at + timedelta(days=3))["recheck"], ["1"])
        self.run_cli("learn", "--id", "1", "--recheck", *self.CHECK, "--chosen", "a", code=2)
        self.run_cli("learn", "--id", "1", "--recheck", *self.CHECK, "--chosen", "a", "--correction", "상한이 바뀌면 변경")
        learn = self.node("1")["learn"]
        self.assertEqual(learn["state"], "confirmed")
        self.assertFalse(learn["recheck"]["correct"])
        self.assertEqual(wbs.learning_queue(self.data(), now=at + timedelta(days=30))["confirmed"], ["1"])
        self.run_cli("learn", "--id", "1", "--recheck", *self.CHECK, "--chosen", "b", code=2)

    def test_modes_default_manual_and_off_hides_and_refuses(self) -> None:
        self.assertIn("모드: manual", self.run_cli("learn").stdout)
        self.run_cli("meta", "--learn-mode", "off")
        self.assertEqual(wbs.learning_queue(self.data())["unchecked"], [])
        self.run_cli("learn", "--id", "1", "--skip", code=2)
        for mode in ("card", "wave", "manual"):
            self.run_cli("meta", "--learn-mode", mode)
            self.assertEqual(wbs.learning_queue(self.data())["unchecked"], ["1"])

    def test_learning_never_blocks_progress(self) -> None:
        # Card 1 is done but unchecked: card 2 is still ready, the wave can advance and the data validates.
        ready = [x if isinstance(x, str) else x["id"] for x in wbs.compute_ready(self.data())["ready_tasks"]]
        self.assertEqual(ready, ["2"])
        self.assertEqual(wbs.validate_wbs(self.data()), [])

    def test_validate_rejects_hand_edited_records(self) -> None:
        data = self.data()
        node = next(n for n in data["nodes"] if n["id"] == "1")
        node["learn"] = {"state": "confirmed", "check": {"question": "q", "options": {"a": "A", "b": "B"}, "chosen": "a", "answer": "b", "correct": True, "at": "x"}, "notes": {"what": {"said": "s"}}}
        errs = "\n".join(wbs.validate_wbs(data))
        self.assertIn("correct는", errs)
        self.assertIn("learn.notes.what", errs)
        self.assertIn("learn.notes.why", errs)
        data["meta"]["learn_mode"] = "always"
        self.assertIn("meta.learn_mode", "\n".join(wbs.validate_wbs(data)))


class _TextCollector(HTMLParser):
    """Texts of the static UI elements (headers, buttons, labels, titles, legend, boxes)."""

    UI_TAGS = {"th", "button", "summary", "label", "h2"}

    def __init__(self) -> None:
        super().__init__()
        self.stack: list[tuple[str, str]] = []
        self.texts: list[str] = []
        self.skip = 0

    def handle_starttag(self, tag, attrs):  # type: ignore[override]
        if tag in ("script", "style"):
            self.skip += 1
        cls = dict(attrs).get("class") or ""
        self.stack.append((tag, cls))

    def handle_endtag(self, tag):  # type: ignore[override]
        if tag in ("script", "style"):
            self.skip -= 1
        while self.stack and self.stack[-1][0] != tag:
            self.stack.pop()
        if self.stack:
            self.stack.pop()

    def handle_data(self, data):  # type: ignore[override]
        text = data.strip()
        if not text or self.skip or not self.stack:
            return
        tag, cls = self.stack[-1]
        classes = cls.split()
        in_static = (
            tag in self.UI_TAGS or "lbl" in classes or "wave-box" in classes
            or (tag == "span" and any("legend" in c.split() for _, c in self.stack))
        )
        in_data = any(t in ("tbody", "li") for t, _ in self.stack) or any("g-t" in c.split() or "g-o" in c.split() for _, c in self.stack)
        if in_static and not in_data:
            self.texts.append(text)


def spec_rule_ids(text: str) -> set[str]:
    return set(re.findall(r"\*\*([A-Z]\d+)\.\*\*", text))


class ViewDesignTest(unittest.TestCase):
    """Rules S/D/G/C/U of references/view-design.md, checked on rendered pages."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.tables = read_spec_tables()
        now = wbs.parse_timestamp("2026-12-08 21:00")

        def render(data: dict) -> str:
            return render_views.render_html(data, wbs.analyze_wbs(data, now=now, stale_hours=2.0))

        cls.after_data = json.loads((GUIDE / "after" / "wbs.json").read_text(encoding="utf-8"))
        cls.after = render(cls.after_data)
        cls.before_data = json.loads((GUIDE / "before" / "wbs.json").read_text(encoding="utf-8"))
        cls.before = render(cls.before_data)
        advanced = copy.deepcopy(cls.after_data)
        card27 = next(n for n in advanced["nodes"] if n["id"] == "2.7")
        card27.update(status="wip", last_activity_at="2026-12-08T20:30:00+09:00")
        assert wbs.advance_wave(advanced) == []
        cls.advanced = render(advanced)
        failed = copy.deepcopy(cls.after_data)
        next(n for n in failed["nodes"] if n["id"] == "1.8")["status"] = "failed"
        cls.failed = render(failed)
        cls.quiet = render_views.render_html(cls.after_data, wbs.analyze_wbs(cls.after_data, now=now, stale_hours=1000.0))
        cls.quiet_run = run_page_script(cls.quiet)
        broken = copy.deepcopy(cls.after_data)
        broken["meta"]["current_wave"] = 4
        cls.broken = render(broken)
        cls.rows = [n["id"] for n in cls.after_data["nodes"] if "status" in n]
        cls.ready_ids = set(wbs.analyze_wbs(cls.after_data, now=now, stale_hours=2.0)["ready_tasks"])
        cls.after_run = run_page_script(cls.after, cls.rows, pick="1.8")
        # The board opens on the full view; the scope button switches to "active only" (D11).
        cls.after_dag = parse_dag(cls.after_run["dagOther"], cls.after_run["head"])
        cls.after_all = parse_dag(cls.after_run["dag"], cls.after_run["head"])
        before_run = run_page_script(cls.before)
        cls.before_dag = parse_dag(before_run["dag"], before_run["head"])
        advanced_run = run_page_script(cls.advanced)
        cls.advanced_dag = parse_dag(advanced_run["dag"], advanced_run["head"])
        failed_run = run_page_script(cls.failed)
        cls.failed_dag = parse_dag(failed_run["dagOther"], failed_run["head"])
        cls.failed_all = parse_dag(failed_run["dag"], failed_run["head"])

    # --- spec against code ---
    def test_spec_tables_equal_the_code_tables(self) -> None:
        t = self.tables
        self.assertEqual({r[0]: tuple(r[1:5]) for r in t["status-style"]},
                         {k: (v[0], v[1], v[2], v[3]) for k, v in render_views.STATUS_STYLE.items()})
        self.assertEqual({r[0]: r[1] for r in t["accent"]}, render_views.ACCENT)
        self.assertEqual({r[0]: r[1] for r in t["ui-text"]}, render_views.UI_TEXT)
        self.assertEqual([r[1] for r in t["cards-rank"]], list(render_views.CARD_RANK_ORDER))
        self.assertEqual({r[0]: int(r[1]) for r in t["limits"]}, {"ui_string_limit": render_views.UI_STRING_LIMIT})
        fixed = [r[1] for r in t["gantt-columns"][:4]]
        self.assertEqual(fixed, list(render_views.GANTT_FIXED_HEAD))
        CHECKED_RULES.update({"C1"})

    def test_no_status_colour_is_written_twice(self) -> None:
        # Status colours and the current-wave / hold / invariant-box accents. Neutral greys (muted, edge,
        # subtext, row_hover, box_none_*) legitimately recur in unrelated CSS rules, so they are not guarded here.
        guarded = ("current", "hold", "box_ok", "box_bad")
        values = {v for style in render_views.STATUS_STYLE.values() for v in style[:2]} | {
            v for k, v in render_views.ACCENT.items() if k.startswith(guarded)}
        sources = {
            name: inspect.getsource(obj) if not isinstance(obj, str) else obj
            for name, obj in {
                "gantt": render_views._gantt_html, "mermaid": render_views._mermaid_classdefs,
                "dag_script": render_views._JS_RENDER_DAG, "extra_css": render_views._EXTRA_CSS,
            }.items()
        }
        for name, src in sources.items():
            literal = {h.lower() for h in re.findall(r"#[0-9a-fA-F]{6}\b", src)}
            self.assertEqual(sorted(literal & {v.lower() for v in values}), [], f"{name} repeats a table colour")
        # The tables themselves hold each value once: no two states differ only by case or spelling.
        self.assertEqual(len({v[0].lower() for v in render_views.STATUS_STYLE.values()} | {v[1].lower() for v in render_views.STATUS_STYLE.values()}),
                         len({v for style in render_views.STATUS_STYLE.values() for v in style[:2]}))
        CHECKED_RULES.update({"C2"})

    # --- S: section order and defaults ---
    def test_sections_follow_the_spec_order_and_panels_start_open(self) -> None:
        ids = [r[1] for r in self.tables["sections"]]
        self.assertEqual(ids, ["kpis", "readyQueue", "wbsChart", "learnBox", "dagPanel", "wbsTree", "metaBox", "decisions", "alerts"])
        for page in (self.after, self.broken, self.failed):
            pos = [page.index(f'id="{i}"') for i in ids if i != "decisions"]  # decisions: see the L1 test
            self.assertEqual(pos, sorted(pos), "section order")
        self.assertIn('<details class="panel" id="dagPanel" open>', self.after)
        self.assertIn('<details class="panel wbs-chart" id="wbsChart" open>', self.after)
        self.assertLess(self.after.index('id="dagTopScroll"'), self.after.index('id="dagWrap"'))
        CHECKED_RULES.update({"S1", "S2"})

    # --- L: decision log ---
    def test_decision_log_section_and_detail_row(self) -> None:
        self.assertNotIn('id="decisions"', self.after)  # nothing recorded, no section
        data = copy.deepcopy(self.after_data)
        data["meta"]["user_decisions"] = [
            {"note": "legacy TOML import"},
            {"id": "D1", "at": "2026-12-08T20:00:00+09:00", "question": "충돌 정책은", "chosen": "A",
             "options": [{"key": "A", "label": "서버 우선"}, {"key": "B", "label": "최신 우선"}], "affects": ["2.7"], "source": "AskUserQuestion"},
        ]
        now = wbs.parse_timestamp("2026-12-08 21:00")
        page = render_views.render_html(data, wbs.analyze_wbs(data, now=now, stale_hours=2.0))
        self.assertLess(page.index('id="wbsTree"'), page.index('id="decisions"'))
        if 'id="alerts"' in page:
            self.assertLess(page.index('id="decisions"'), page.index('id="alerts"'))
        self.assertIn("결정 기록", page)
        self.assertIn("A. 서버 우선", page)
        self.assertIn('"id": "D1", "pick": "A. 서버 우선"', page)  # the detail panel reads it from the card payload
        self.assertNotIn("legacy TOML import", page)  # old imports are kept, not drawn
        md = render_views.render_markdown(data, wbs.analyze_wbs(data, now=now, stale_hours=2.0))
        self.assertIn("| `D1` |", md)
        self.assertNotIn("legacy TOML import", md)
        CHECKED_RULES.update({"L1"})

    def test_progress_board_and_dag_detail_are_two_views(self) -> None:
        T = render_views.UI_TEXT
        page = self.after
        self.assertIn(f'<nav class="view-nav" id="viewNav" aria-label="{T["nav_label"]}">', page)
        # The header is a coloured band holding the mark, the title and the menu.
        accent = render_views.ACCENT
        head = page[page.index('<header class="hero" id="pageHead">'):page.index("</header>")]
        title = html.escape(self.after_data["meta"]["title"], quote=True)
        self.assertIn(f'<span class="product-mark" aria-hidden="true"></span><span class="product-name">{title}</span>', head)
        self.assertLess(head.index('class="product-name"'), head.index('id="viewNav"'))
        # Below the top line, the progress board has a large title, the goal and the plan time in KST.
        hero = head[head.index('id="boardHero"'):]
        self.assertIn(f"<h1>{T['hero_title']}</h1>", hero)
        self.assertIn(f'<p class="scope">{html.escape(self.after_data["meta"]["goal"], quote=True)}</p>', hero)
        self.assertIn(f"<span>{T['hero_snapshot']}</span><strong>2026.12.08 19:56 KST</strong>", hero)
        self.assertEqual(render_views._snapshot_time("2026-12-08T10:56:32Z"), "2026.12.08 19:56 KST")
        self.assertEqual(render_views._snapshot_time("어제"), "어제")
        self.assertIn(f'.hero {{ background: linear-gradient(112deg, {accent["header_from"]}, {accent["header_to"]}); color: #f3faf5; }}', page)
        self.assertIn(f'background: {accent["header_mark"]}; transform: rotate(45deg);', page)
        self.assertLess(page.index("</header>"), page.index('id="boardView"'))
        self.assertIn(f'<a href="#board" data-view="board" aria-current="page">{T["nav_board"]}</a>', page)
        self.assertIn(f'<a href="#dag" data-view="dag">{T["nav_dag"]}</a>', page)
        # Rows 1-3 of the section table live in the progress board, the rest in DAG·상세.
        ids = [r[1] for r in self.tables["sections"]]
        board, dag = page.index('id="boardView"'), page.index('id="dagView"')
        self.assertLess(board, dag)
        for i in ids[:4]:
            self.assertTrue(board < page.index(f'id="{i}"') < dag, i)
        for i in ids[4:]:
            if i != "decisions":  # drawn only when a decision was recorded (see the L1 test)
                self.assertLess(dag, page.index(f'id="{i}"'), i)
        self.assertLess(page.index('id="alerts"'), page.index('<aside class="lane-detail" id="laneDetail"'))
        # The progress board shows first; a Gantt row opens DAG·상세 and its tree row.
        run = self.after_run
        self.assertEqual(run["viewAtLoad"], [False, True, False])
        self.assertEqual(run["viewAfterRow"], [True, False, True])
        self.assertTrue(run["boardPanelHidden"])
        self.assertEqual(run["boardKeepsSelection"], "1.8")
        self.assertIn('tr.addEventListener("click", () => { goView("dag"); focusNode(tr.dataset.focus); });', page)
        self.assertIn('ev.preventDefault();\n  goView("dag");', page)
        # Showing DAG·상세 refits the board drawn while hidden; leaving it closes the detail panel; print shows both.
        self.assertIn("if (!dag && detailOpen()) laneDetail(null);\n  // The board was drawn while hidden; fit it to the width it has now.\n  if (dag) laneRefit();", page)
        self.assertIn('window.addEventListener("hashchange", () => { if (showView(hashView())) window.scrollTo(0, 0); });', page)
        self.assertIn("@media print { .view[hidden] { display: block !important; } .view-nav { display: none; } }", page)
        # Framed by a project board with its own menu: no second header, DAG·상세 first.
        self.assertIn("try { return typeof window !== \"undefined\" && window.top !== undefined && window.self !== window.top; } catch (e) { return true; }", page)
        self.assertIn('if (viewEmbedded) document.getElementById("pageHead").hidden = true;', page)
        self.assertIn('return viewEmbedded || (typeof location !== "undefined" && location.hash === "#dag") ? "dag" : "board";', page)
        CHECKED_RULES.update({"V1"})

    # --- D: DAG lane board ---
    def lane_of(self, data: dict):
        pm = wbs.compute_parent_map(data["nodes"])

        def top(nid: str) -> str:
            p = pm.get(nid)
            while p and pm.get(p):
                p = pm[p]
            return p or nid
        return top

    def render_doc(self, doc: dict, pick: str = "", keys: dict | None = None) -> tuple[dict, dict]:
        run = run_page_script(render_views.render_html(doc, wbs.analyze_wbs(doc)), pick=pick, keys=keys)
        return parse_dag(run["dag"], run["head"]), run

    def test_dag_lanes_columns_heads_and_current_wash(self) -> None:
        T = render_views.UI_TEXT
        dag, data = self.after_dag, self.after_data
        top = self.lane_of(data)
        pm = wbs.compute_parent_map(data["nodes"])
        order = [n["id"] for n in wbs.tree_order(data["nodes"], pm) if not pm.get(n["id"]) and "status" not in n]
        lane_ids = [g for _, g in dag["lanes"]]
        self.assertGreaterEqual(len(lane_ids), 5)
        self.assertEqual(lane_ids, [g for g in order if g in lane_ids], "lanes follow the WBS order")
        # Every card sits inside its top-level group's lane band.
        titles = [y for y, _ in dag["lanes"]] + [float("inf")]
        band = {g: (titles[i] - 15, titles[i + 1] - 36) for i, (_, g) in enumerate(dag["lanes"])}
        for c in dag["cards"] + dag["done"]:
            lo, hi = band[top(c["id"])]
            self.assertTrue(lo <= c["y"] < hi, c["id"])
        self.assertTrue(all(c["state"] == "done" and c["col"] == "done" for c in dag["done"]))
        self.assertTrue(all(c["state"] != "done" for c in dag["cards"]))
        self.assertLess(max(c["x"] + c["w"] for c in dag["done"]), min(c["x"] for c in dag["cards"]), "finished column left of the waves")
        # Top-level tasks outside any group share one lane; "즉시" counts only work that can start or be raised now.
        loose, _ = self.render_doc(plan_doc(card("A"), card("B", after=("A",)), {"id": "G", "title": "그룹", "kind": "group"},
                                            card("G.1"), card("G.2", after=("G.1",), kind="gate"), card("C", after=("B",))))
        self.assertEqual([g for _, g in loose["lanes"]], ["", "G"])
        self.assertIn(T["dag_lane_loose"], loose["svg"])
        self.assertIn(">" + T["dag_count_ready"].format(n=1) + "<", loose["svg"])
        self.assertNotIn(">" + T["dag_count_ready"].format(n=2) + "<", loose["svg"])
        CHECKED_RULES.update({"D1"})
        # Heads: the two frozen labels, then every wave from the first to the last.
        heads = [t for _, t in dag["heads"]]
        self.assertEqual(heads[:2], [T["dag_wbs_col"], T["dag_done_col"]])
        self.assertEqual(heads[2:], [T["dag_wave_current"].format(k=0)] + [T["dag_wave"].format(k=k) for k in range(1, 6)])
        adv = [t for _, t in self.advanced_dag["heads"]][2:]
        self.assertEqual(adv[:2], [T["dag_wave_past"].format(k=0), T["dag_wave_current"].format(k=1)])
        self.assertEqual(adv[2:], [T["dag_wave"].format(k=k) for k in range(2, 6)])
        self.assertTrue(all("현재" not in t and "지남" not in t for _, t in self.before_dag["heads"]))
        gap, _ = self.render_doc(plan_doc(card("a", plan_wave=0), card("b", after=("a",), plan_wave=3), current_wave=0))
        self.assertEqual([t for _, t in gap["heads"]][2:], [T["dag_wave_current"].format(k=0), "Wave 1", "Wave 2", "Wave 3"], "empty waves keep a column")
        CHECKED_RULES.update({"D2"})
        # The current wave is a wash (no frame) in the head and the body, over the wave-0 cards.
        waves_of = {n["id"]: n.get("plan_wave") for n in data["nodes"]}
        self.assertEqual(len(dag["cur"]), 2)
        self.assertTrue(all(fill == render_views.ACCENT["current_fill"] for _, fill in dag["cur"]))
        wave0_x = {c["x"] for c in dag["cards"] if c["col"] == "wave" and waves_of.get(c["id"]) == 0}
        self.assertEqual(wave0_x, {float(x) + 16 for x, _ in dag["cur"]})
        self.assertNotIn('class="cur-col"', self.before_dag["svg"] + self.before_dag["head"])
        self.assertEqual(len(self.advanced_dag["cur"]), 2)
        CHECKED_RULES.update({"D3"})

    def blocked_doc(self) -> dict:
        return plan_doc(
            {"id": "1", "title": "그룹", "kind": "group"},
            card("1.1", "done"), card("1.2", after=("1.1",), plan_wave=0), card("1.3", after=("1.2",), plan_wave=1),
            card("1.4", "blocked", after=("1.3",)), card("1.5", after=("1.3",), plan_wave=2), card("1.6", after=("1.4",), plan_wave=3),
            current_wave=0)

    def test_dag_blocked_cards_stay_in_the_flow_and_chains_run_along_a_row(self) -> None:
        dag, _ = self.render_doc(self.blocked_doc())
        at = {c["id"]: c for c in dag["cards"] + dag["done"]}
        # D4: a held card takes the column after its latest unfinished predecessor (1.3 is in Wave 1, so Wave 2).
        self.assertEqual(at["1.4"]["col"], "hold")
        self.assertEqual(at["1.4"]["x"], at["1.5"]["x"])
        for sample in (self.after_dag, self.failed_dag, self.before_dag):
            self.assertNotIn("hold-band", sample["svg"])
            held = [c for c in sample["cards"] if c["col"] == "hold"]
            self.assertTrue(held and all(c["state"] in ("blocked", "failed") for c in held))
            self.assertTrue(all(c["state"] not in ("blocked", "failed") for c in sample["cards"] if c["col"] != "hold"))
        # D4: when that column is not before the card waiting on it, the held card gets a column just before its wave.
        squeezed, _ = self.render_doc(plan_doc(
            {"id": "1", "title": "그룹", "kind": "group"},
            card("1.1", "done"), card("1.2", "blocked", after=("1.1",)), card("1.3", after=("1.2",))))
        sq = {c["id"]: c for c in squeezed["cards"]}
        self.assertLess(sq["1.2"]["x"], sq["1.3"]["x"])
        self.assertIn(render_views.UI_TEXT["dag_wave_before"].format(k=0), [t for _, t in squeezed["heads"]])
        for sample in (squeezed, dag, self.after_all, self.failed_all, self.before_dag):
            self.assertTrue(all(re.search(r"L[\d.]+,[\d.]+$", e["d"]) for e in sample["edges"]), "no line runs backwards")
        CHECKED_RULES.update({"D4"})
        # D5: lines leaving a held card carry the blocking style.
        block = [e for e in dag["edges"] if e["from"] == "1.4"]
        self.assertTrue(block and all("block" in e["cls"] for e in block))
        self.assertTrue(all("block" not in e["cls"] for e in dag["edges"] if e["from"] != "1.4"))
        for sample in (self.after_all, self.failed_all):
            held = {c["id"] for c in sample["cards"] if c["col"] == "hold"}
            self.assertTrue(all(("block" in e["cls"]) == (e["from"] in held) for e in sample["edges"] if e["items"] is None))
        CHECKED_RULES.update({"D5"})
        # D6: a chain reads along one row, its finished prerequisite beside it, joined by straight lines.
        self.assertEqual(at["1.2"]["y"], at["1.3"]["y"])
        self.assertEqual(at["1.3"]["y"], at["1.5"]["y"])
        self.assertEqual(at["1.4"]["y"], at["1.6"]["y"])
        self.assertGreater(at["1.4"]["y"], at["1.3"]["y"])
        self.assertGreaterEqual(at["1.1"]["y"], at["1.2"]["y"])
        self.assertLess(at["1.1"]["y"], at["1.2"]["y"] + at["1.2"]["h"])
        straight = next(e for e in dag["edges"] if (e["from"], e["to"]) == ("1.2", "1.3"))
        self.assertNotRegex(straight["d"], r"[QC]")
        fed = next(e for e in dag["edges"] if e["to"] == "1.2" and e["items"] and "1.1" in e["items"])
        self.assertNotRegex(fed["d"], r"[QC]")
        for sample in (self.after_all, self.before_dag, self.failed_all):
            cards = {c["id"]: c for c in sample["cards"]}
            xs = sorted({c["x"] for c in cards.values()})
            step = min(b - a for a, b in zip(xs, xs[1:]))
            for e in sample["edges"]:
                a, b = cards.get(e["from"]), cards.get(e["to"])
                if e["items"] is None and a and b and a["y"] == b["y"] and abs(b["x"] - a["x"] - step) < 0.5:
                    self.assertNotRegex(e["d"], r"[QC]", (e["from"], e["to"]))
        CHECKED_RULES.update({"D6"})

    def test_dag_lines_never_run_behind_a_card(self) -> None:
        cross = copy.deepcopy(self.blocked_doc())
        cross["nodes"] += [{"id": "2", "title": "다른 그룹", "kind": "group"}, card("2.1", after=("1.2",), plan_wave=3), card("2.2", plan_wave=0)]
        cross_dag, _ = self.render_doc(cross)
        checked = 0
        for dag in (self.after_dag, self.after_all, self.before_dag, self.failed_all, cross_dag):
            boxes = [(c["id"], c["x"], c["y"], c["w"], c["h"]) for c in dag["cards"] + dag["done"]]
            for e in dag["edges"]:
                own = {e["from"], e["to"], *(e["items"] or [])}
                for x0, y0, x1, y1 in path_segments(e["d"]):
                    for nid, bx, by, bw, bh in boxes:
                        if nid in own:
                            continue
                        if abs(y0 - y1) < 0.5 and by < y0 < by + bh:
                            self.assertFalse(max(min(x0, x1), bx) < min(max(x0, x1), bx + bw) - 1, f"{e['from']}->{e['to']} crosses {nid}")
                        if abs(x0 - x1) < 0.5 and bx < x0 < bx + bw:
                            self.assertFalse(max(min(y0, y1), by) < min(max(y0, y1), by + bh) - 1, f"{e['from']}->{e['to']} crosses {nid}")
                        checked += 1
        self.assertGreater(checked, 1000)
        # Two edges into one card arrive at different heights; a card in another group is named on the card.
        into = [e for e in self.after_all["edges"] if e["to"] == "6.5"]
        self.assertGreater(len(into), 1)
        self.assertEqual(len({float(re.findall(r"-?[\d.]+", e["d"])[-1]) for e in into}), len(into))
        CHECKED_RULES.update({"D12"})

    def test_dag_invariant_box_stale_marks_scrolling_and_frozen_columns(self) -> None:
        T = render_views.UI_TEXT
        ok = re.search(r'<div class="wave-box wb-ok">([^<]*)</div>', self.after)
        self.assertEqual(ok.group(1), T["wave_ok"].format(k=0))
        none = re.search(r'<div class="wave-box wb-none">([^<]*)</div>', self.before)
        self.assertEqual(none.group(1), T["wave_none"].format(w=5))
        bad = re.search(r'<div class="wave-box wb-bad">([^<]*)<ul>(.*?)</ul></div>', self.broken, re.S)
        self.assertRegex(bad.group(1), r"^현재 Wave 4 · 불변식 위반 \d+건:$")
        count = int(re.search(r"위반 (\d+)건", bad.group(1)).group(1))
        self.assertEqual(count, bad.group(2).count("<li>"))
        CHECKED_RULES.update({"D7"})
        # A stalled wip card carries its idle hours as a tag left of the status badge; borders stay plain.
        accent, style = render_views.ACCENT, render_views.STATUS_STYLE
        stale = {c["id"]: c for c in self.after_all["cards"] if c["stale"]}
        self.assertEqual(sorted(stale), ["2.6", "4.5"])
        self.assertEqual(stale["2.6"]["stale"], "정체 59.5h")
        fresh_wip = next(c for c in self.after_all["cards"] if c["id"] == "3.1.5")
        failed = [c for c in self.failed_all["cards"] if c["state"] == "failed"]
        self.assertTrue(failed)
        for c in stale.values():
            self.assertEqual((c["stale_fill"], c["stale_stroke"]), (accent["stale_badge_fill"], style["failed"][1]), c["id"])
            self.assertLess(c["stale_right"], c["badge_x"], c["id"])
        for c in [fresh_wip, *failed]:
            self.assertIsNone(c["stale"], c["id"])
        for c in [*stale.values(), *failed]:
            self.assertEqual(c["stroke"], fresh_wip["stroke"], c["id"])
        # The wip summary card carries a red "정체 의심 N" line; with nothing stalled neither mark appears.
        wip = self.kpi_cards(self.after)["wip"]
        self.assertEqual(wip["subs"][0], f'<span class="kpi-stale"><span class="nw">{render_views.UI_TEXT["kpi_stale"]} 2</span></span>')
        self.assertIn(".kpi .sub .kpi-stale { color: var(--err);", self.after)
        self.assertEqual(self.kpi_cards(self.quiet)["wip"]["subs"], [])
        self.assertNotIn('class="stale-tag"', self.quiet_run["dag"])
        self.assertIn('class="badge"', self.quiet_run["dag"])
        CHECKED_RULES.update({"D8"})
        css, run = self.after, self.after_run
        self.assertIn(".dag-wrap, .dag-topscroll, .wc-scroll { overflow-x: scroll; }", css)
        self.assertRegex(css, r"\.dag-wrap::-webkit-scrollbar[^{]*\{ height: 12px; \}")
        svg_w = int(re.search(r'<svg class="dag lanes"[^>]* width="(\d+)"', run["dag"]).group(1))
        self.assertEqual(run["topWidth"], f"{svg_w}px")
        self.assertTrue(run["handlers"])
        self.assertEqual((run["wrapFollowsTop"], run["topFollowsWrap"]), (50, 70))
        self.assertEqual((run["wrapKeepsMoving"], run["topKeepsMoving"], run["wrapCaughtUp"]), (90, 20, 20))
        self.assertTrue(run["refitWider"])  # cards are sized for the width the board has now
        self.assertIn(".lane-head { position: sticky; top: 0;", css)
        self.assertIn(".dag-wrap.can-pan { cursor: grab; }", css)
        self.assertLess(self.after.index('id="dagHead"'), self.after.index('id="dagWrap"'))
        board, head = self.after_dag["svg"], self.after_dag["head"]
        # Only the WBS column stays put; the finished column scrolls with the waves.
        frozen_head = head[head.index('<g id="laneFrozenHead">'):]
        self.assertIn(">" + T["dag_wbs_col"] + "<", frozen_head)
        self.assertNotIn(T["dag_done_col"], frozen_head)
        self.assertIn(">" + T["dag_done_col"] + "<", head)
        frozen = board.index('<g id="laneFrozen">')
        self.assertTrue(all(board.index(f'data-id="{c["id"]}" data-state="done"') < frozen for c in self.after_dag["done"]))
        self.assertGreater(board.index('class="lane-title"'), frozen)
        frozen_w = float(re.search(r'<g id="laneFrozen"><rect x="0" y="0" width="([\d.]+)"', board).group(1))
        self.assertLessEqual(frozen_w, min(c["x"] for c in self.after_dag["done"]))
        self.assertNotIn('class="hid-', board)  # no hidden-card counters; arrow keys and dragging move the view
        CHECKED_RULES.update({"D9"})

    def test_dag_card_colours_follow_the_table(self) -> None:
        style = render_views.STATUS_STYLE
        for dag in (self.after_all, self.before_dag, self.advanced_dag, self.failed_all):
            for c in dag["cards"]:
                border = style[c["state"]][1]
                self.assertEqual(c["fill"], "#fff", c["id"])
                if c["state"] == "open":
                    self.assertNotIn(c["stripe"], {v[1] for v in style.values()}, c["id"])
                else:
                    self.assertEqual(c["stripe"], border, c["id"])
                if c["state"] not in ("open", "cancelled"):
                    self.assertEqual(c["badge"], border, c["id"])
            for d in dag["done"]:
                if not d["indirect"] and dag["standalone"] == 0:
                    self.assertEqual(d["fill"], style["done"][0], d["id"])
        gate = next(c for c in self.after_all["cards"] if c["id"] == "6.6")  # an open card of kind gate
        self.assertEqual(gate["state"], "waiting_gate")
        self.assertIn("◆", gate["text"])
        CHECKED_RULES.update({"D10"})

    def test_dag_panel_controls_and_active_scope(self) -> None:
        T = render_views.UI_TEXT
        self.assertIn('id="btnClearSel"', self.after)
        # The full view comes first even on a large plan; the button offers "active only".
        self.assertGreater(len(self.after_data["nodes"]), 36)
        self.assertEqual(self.after_run["button"], T["dag_scope_all"])
        self.assertEqual(self.after_run["buttonOther"], T["dag_scope_active"])
        self.assertIn("let dagActiveOnly = false;", self.after)
        # Active only: finished prerequisites stop at the direct ones, with no folds. The full view keeps indirect and
        # standalone work as folded lines (D14) that open to the cards.
        self.assertFalse(any(d["indirect"] for d in self.after_dag["done"]))
        self.assertEqual((self.after_dag["standalone"], self.after_dag["folds"]), (0, []))
        self.assertEqual({f["kind"] for f in self.after_all["folds"]}, {"anc", "rest"})
        opened = parse_dag(self.after_run["dagOpen"])
        self.assertTrue(any(d["indirect"] for d in opened["done"]))
        self.assertGreater(len(opened["done"]), len(self.after_dag["done"]))
        CHECKED_RULES.update({"D11"})

    def test_dag_finished_prerequisites_are_grouped_once_per_lane(self) -> None:
        data, dag = self.after_data, self.after_all
        top = self.lane_of(data)
        status = {n["id"]: wbs.normalize_status(n["status"]) for n in data["nodes"] if "status" in n}
        after = {n["id"]: [e["id"] for e in wbs.normalize_edges(n)] for n in data["nodes"] if "status" in n}
        done_ids = sorted(nid for nid, s in status.items() if s == "done")
        shown = [d["id"] for d in dag["done"]]
        folded = [i for f in dag["folds"] for i in f["items"]]
        self.assertEqual(sorted(shown + folded), done_ids, "every finished card once, in its own lane, drawn or folded")
        # Folds start closed; each is a button that names its count. Opened, every finished card is drawn.
        T = render_views.UI_TEXT
        for f in dag["folds"]:
            self.assertFalse(f["open"], f["key"])
            self.assertEqual(f["label"], T["dag_indirect" if f["kind"] == "anc" else "dag_standalone"].format(n=len(f["items"])))
        opened = parse_dag(self.after_run["dagOpen"])
        self.assertEqual(sorted(d["id"] for d in opened["done"]), done_ids)
        self.assertTrue(opened["folds"] and all(f["open"] for f in opened["folds"]))
        self.assertTrue(self.after_run["dagClosedAgain"])
        # A finished card is one line: a long title ends in "…" and its tooltip keeps the whole title.
        titles = {n["id"]: n["title"] for n in data["nodes"]}
        for d in opened["done"]:
            inner = re.search(r'data-id="%s"[^>]*>(.*?)</g>' % re.escape(d["id"]), opened["svg"], re.S).group(1)
            self.assertEqual(inner.count("<text "), 1, d["id"])
            self.assertIn(titles[d["id"]], html.unescape(re.search(r"<title>(.*?)</title>", inner).group(1)))
            self.assertLessEqual(d["h"], 31)
        long_title = "아주 긴 완료 카드 제목은 한 줄에 다 들어가지 않으므로 끝이 말줄임표로 줄어든다"
        ldag, _ = self.render_doc(plan_doc({"id": "1", "title": "그룹", "kind": "group"}, card("1.1", "done", title=long_title),
                                           card("1.2", after=("1.1",))))
        long_card = next(d for d in ldag["done"] if d["id"] == "1.1")
        self.assertTrue(long_card["text"].endswith("…"))
        self.assertNotIn(long_title, long_card["text"].replace(long_title, "", 1))  # whole only in the tooltip
        # A long id takes at most 40% of the row, so a short title still shows.
        long_id = "release-approval.production-cluster-east.final-sign-off-2026-12"
        self.assertTrue(wbs.ID_RE.match(long_id) and len(long_id) > 60)
        iddag, _ = self.render_doc(plan_doc({"id": "1", "title": "그룹", "kind": "group"}, card(long_id, "done", parent="1", title="배포 승인"),
                                            card("1.2", after=(long_id,))))
        inner = re.search(r'data-id="%s"[^>]*>(.*?)</g>' % re.escape(long_id), iddag["svg"], re.S).group(1)
        shown = re.sub(r"<title>.*?</title>", "", inner, flags=re.S)
        id_part = re.search(r"<tspan[^>]*>([^<]*)</tspan>", shown).group(1)
        self.assertTrue(id_part.endswith("…") and long_id.startswith(id_part[:-1]), id_part)
        self.assertIn("배포", re.sub(r"<[^>]+>", "", shown))
        # Picking a folded card: the tree keeps the board as it is; the board or the detail panel opens its fold.
        self.assertTrue(self.after_run["foldPick"] in folded)
        self.assertEqual((self.after_run["foldTreeDrawn"], self.after_run["foldTreeKept"]), (False, self.after_run["foldPick"]))
        self.assertTrue(self.after_run["foldBoardDrawn"])
        groups = [e for e in dag["edges"] if e["items"] is not None]
        self.assertTrue(groups and all(e["cls"] == {"sat"} for e in groups))
        for t in {e["to"] for e in groups}:
            direct = {p for p in after[t] if status.get(p) == "done" and top(p) == top(t)}
            fed = set().union(*[set(e["items"]) for e in groups if e["to"] == t])
            self.assertTrue(direct <= fed, t)
        for nid, s in status.items():
            if s in ("done", "cancelled") or nid not in {c["id"] for c in dag["cards"]}:
                continue
            direct = {p for p in after[nid] if status.get(p) == "done" and top(p) == top(nid)}
            if direct:
                self.assertIn(nid, {e["to"] for e in groups}, nid)
        no_successor = [d for d in done_ids if not any(d in deps for deps in after.values())]
        self.assertGreaterEqual(dag["standalone"], 1 if no_successor else 0)
        # Finished work that unlocks a card in another group stays in its own lane, with a faint line across (both scopes).
        xdoc = plan_doc({"id": "1", "title": "완료 그룹", "kind": "group"}, card("1.1", "done"), card("1.2", "done", after=("1.1",)),
                        {"id": "2", "title": "남은 그룹", "kind": "group"}, card("2.1", after=("1.2",)), card("2.2", after=("2.1",)))
        xdag, xrun = self.render_doc(xdoc)
        for view in (xdag, parse_dag(xrun["dagOther"], xrun["head"])):
            line = [e for e in view["edges"] if e["to"] == "2.1" and e["items"] and "1.2" in e["items"]]
            self.assertTrue(line and "xlane" in line[0]["cls"])
            self.assertIn("1.2", {d["id"] for d in view["done"]})
        self.assertEqual(xdag["standalone"], 0)
        self.assertRegex(html.unescape(next(c for c in xdag["cards"] if c["id"] == "2.1")["text"]), r"←\s+1\.2\s+완료 그룹")
        CHECKED_RULES.update({"D14"})

    def test_dag_line_meanings_legend_and_card_contents(self) -> None:
        T = render_views.UI_TEXT
        data, dag = self.after_data, self.after_all
        top = self.lane_of(data)
        for e in dag["edges"]:
            if e["items"] is None:
                self.assertEqual("xlane" in e["cls"], top(e["from"]) != top(e["to"]), (e["from"], e["to"]))
        self.assertTrue(any("xlane" in e["cls"] for e in dag["edges"]))
        head = self.after_run["head"]
        for key in ("dag_done_col", "dag_legend_open", "dag_legend_block", "dag_hint", "dag_hint_keys"):
            self.assertIn(T[key], head, key)
        CHECKED_RULES.update({"D15"})
        # Card contents: whole titles and owners (never cut), what a card waits for, and cards in other groups.
        self.assertNotIn("…", dag["svg"])
        nodes = {n["id"]: n for n in data["nodes"]}
        squeeze = lambda t: re.sub(r"\s+", "", html.unescape(t))
        for c in dag["cards"]:
            n = nodes[c["id"]]
            self.assertIn(squeeze(n["title"]), squeeze(c["text"]), c["id"])
            if n.get("owner"):
                self.assertIn(squeeze(n["owner"]), squeeze(c["text"]), c["id"])
            self.assertEqual(c["wait"], bool((n.get("waits_on") or {}).get("what")), c["id"])
        self.assertGreaterEqual(next(c for c in dag["cards"] if c["id"] == "3.2.7")["xref"], 1)
        # A number in a text field shows as text; an id too long for its row ends in "…" and the tooltip keeps it whole.
        long_id = "BACKEND.AUTH-SSO-02-EXTRA-LONG-NAME"
        odd, _ = self.render_doc(plan_doc(card("1", title=2024, owner=7), card(long_id, after=("1",))))
        texts = {c["id"]: c["text"] for c in odd["cards"]}
        self.assertIn("2024", texts["1"])
        self.assertIn("…", texts[long_id])
        self.assertIn(long_id, texts[long_id])
        CHECKED_RULES.update({"D16"})

    def test_dag_selection_keeps_on_a_second_click_and_opens_the_detail_panel(self) -> None:
        T = render_views.UI_TEXT
        run = self.after_run
        self.assertEqual(run["selectedTwice"], "1.8")
        self.assertFalse(run["panelHidden"])
        for key in ("state_schedule", "detail_waits_for", "detail_from", "detail_to"):
            self.assertIn(T[key], run["panel"], key)
        picked = next(n for n in self.after_data["nodes"] if n["id"] == "1.8")
        self.assertEqual(T["detail_acceptance"] in run["panel"], bool(picked.get("acceptance")))
        self.assertIsNone(run["cleared"])
        self.assertTrue(run["panelHiddenAfterClear"])
        # A tree row selects without opening the panel; a card clicked after its Gantt row opens it.
        self.assertTrue(run["treePanelHidden"])
        self.assertTrue(run["focusThenCardPanel"])
        self.assertIn('<aside class="lane-detail" id="laneDetail" hidden></aside>', self.after)
        self.assertIn("body.lane-detail-open { padding-right: 360px; }", self.after)
        ready = next(n["id"] for n in self.after_data["nodes"] if n.get("status") == "open" and n["id"] in self.ready_ids)
        _, rrun = self.render_doc(self.after_data, pick=ready)
        self.assertIn(T["state_ready"], rrun["panel"])
        # The selected card stands out: an indigo border with a glow, and a tint.
        accent = render_views.ACCENT
        self.assertIn(f"svg.lanes .node-g.sel rect.done-card {{ stroke: {accent['selected']} !important;", self.after)
        self.assertIn(f"svg.lanes .node-g.sel rect.card-body {{ fill: {accent['selected_fill']}; }}", self.after)
        # Arrow keys move the view, a column or a lane at a time, once the board was clicked; the selection stays.
        kdoc = plan_doc({"id": "G", "title": "그룹", "kind": "group"}, card("G.1", "done", evidence=["ok"]), card("G.2", after=("G.1",)),
                        card("G.3", after=("G.2",)), {"id": "H", "title": "다른 그룹", "kind": "group"}, card("H.1", after=("G.3",)))
        _, krun = self.render_doc(kdoc, keys={"start": "G.2"})
        self.assertEqual((krun["keyBeforeBoard"], krun["keyInInput"]), (0, 0))
        a, b, c = krun["colSteps"]
        self.assertTrue(0 < a < b and c == a, krun["colSteps"])
        d, e, f = krun["laneSteps"]
        self.assertTrue(0 < d < e and f == d, krun["laneSteps"])
        self.assertEqual(krun["keySelection"], "G.2")
        CHECKED_RULES.update({"D17"})

    # --- D13, G8: an unsaved plan is shown as the layout `plan` would store ---
    def test_unsaved_plan_is_shown_as_computed_layout_not_a_flat_column(self) -> None:
        width = wbs.DEFAULT_PLAN_WIDTH
        data = self.before_data
        self.assertFalse(wbs.plan_stored(data))
        plan = wbs.compute_wave_plan(data)
        self.assertEqual((plan["stored"], plan["current"], plan["violations"]), (False, None, []))
        nodes = {n["id"]: n for n in data["nodes"]}
        live = {nid for nid, n in nodes.items() if "status" in n and wbs.normalize_status(n["status"]) not in wbs.FINISHED_STATUSES}
        hold = {nid for nid in live if wbs.normalize_status(nodes[nid]["status"]) in wbs.HOLD_STATUSES}
        self.assertEqual(set(plan["wave_of"]), live - hold, "every open, non-held card is in exactly one wave")
        self.assertEqual(set(plan["hold"]), hold)
        # the same numbers `plan` stores
        stored = copy.deepcopy(data)
        wbs.assign_plan_waves(stored, width=width)
        self.assertEqual(plan["wave_of"], {n["id"]: n["plan_wave"] for n in stored["nodes"] if "plan_wave" in n})
        # width: at most `width` cards per wave besides cards in progress; precedence; cards behind held work come last
        for wave, ids in plan["by_wave"].items():
            self.assertLessEqual(sum(1 for x in ids if nodes[x]["status"] != "wip"), width, wave)
        self.assertGreater(len(plan["by_wave"]), 1)
        self.assertLess(max(len(v) for v in plan["by_wave"].values()), len(plan["wave_of"]))
        for nid in plan["wave_of"]:
            for edge in wbs.normalize_edges(nodes[nid]):
                if edge["id"] in plan["wave_of"]:
                    self.assertLess(plan["wave_of"][edge["id"]], plan["wave_of"][nid], f"{edge['id']} -> {nid}")
        behind_hold = {nid for nid in plan["wave_of"] if any(e["id"] in hold for e in wbs.normalize_edges(nodes[nid]))}
        self.assertTrue(behind_hold)
        rest = [w for nid, w in plan["wave_of"].items() if nid not in behind_hold]
        self.assertTrue(all(plan["wave_of"][nid] > max(rest) for nid in behind_hold))
        # the DAG: wave columns 0..n, no current marker, grey box, no violations
        heads = [t for _, t in self.before_dag["heads"]]
        top = max(plan["by_wave"])
        T = render_views.UI_TEXT
        self.assertEqual(heads, [T["dag_wbs_col"], T["dag_done_col"]] + [f"Wave {k}" for k in range(top + 1)])
        wave_cards: dict[int, list[dict]] = {}
        for c in self.before_dag["cards"]:
            if c["col"] == "wave":
                wave_cards.setdefault(c["x"], []).append(c)
        self.assertEqual(len(wave_cards), top + 1)
        self.assertTrue(all(sum(1 for c in col if c["state"] != "wip") <= width for col in wave_cards.values()))
        self.assertIn('class="wave-box wb-none"', self.before)
        self.assertNotIn('class="wave-box wb-bad"', self.before)
        # G8: the Gantt spreads over the same waves
        head, rows = self.gantt_rows(self.before)
        self.assertEqual(head[4:], ["완료", *[f"W{k}" for k in range(top + 1)], render_views.UI_TEXT["gantt_hold"]])
        per_col = [0] * len(head[4:])
        for r in rows:
            for k, cell in enumerate(r["cells"][4:]):
                if "g-bar g-grp" not in cell[2] and "g-bar" in cell[2]:
                    per_col[k] += 1
        self.assertEqual(per_col[1:-1], [len(plan["by_wave"][k]) for k in range(top + 1)])
        CHECKED_RULES.update({"D13", "G8"})
        # a stored plan wins; a partial plan fills only the missing cards and I3 names them
        after = wbs.compute_wave_plan(self.after_data)
        self.assertEqual(after["wave_of"], {n["id"]: n["plan_wave"] for n in self.after_data["nodes"] if "plan_wave" in n and n["id"] in after["wave_of"]})
        self.assertEqual(after["unplanned"], [])
        partial = copy.deepcopy(self.after_data)
        removed = next(n for n in partial["nodes"] if n["id"] == "5.5")
        removed.pop("plan_wave")
        part = wbs.compute_wave_plan(partial)
        self.assertEqual(part["unplanned"], ["5.5"])
        self.assertEqual([v.split(":")[0] for v in part["violations"]], ["I3 5.5"])
        self.assertIsInstance(part["wave_of"]["5.5"], int)
        self.assertTrue(all(part["wave_of"][k] == after["wave_of"][k] for k in after["wave_of"] if k != "5.5"))
        self.assertTrue(part["stored"])
        # showing it never writes the file
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "wbs.json"
            shutil.copyfile(GUIDE / "before" / "wbs.json", path)
            before_bytes = path.read_bytes()
            for argv in (("render", str(path), "--now", "2026-12-08 21:00"), ("status", str(path))):
                run = subprocess.run([sys.executable, "-I", str(SCRIPT_DIR / "wbs.py"), *argv], capture_output=True, text=True)
                self.assertEqual(run.returncode, 0, run.stderr)
            self.assertEqual(path.read_bytes(), before_bytes)
            self.assertIn("[Wave 배치] 계획 미저장 · 화면용 배치(폭 5)", run.stdout)

    # --- G: WBS Gantt ---
    def gantt_rows(self, page: str) -> tuple[list[str], list[dict]]:
        table = page[page.index('<table class="g-table">'):]
        table = table[:table.index("</table>")]
        head = [re.sub(r"<[^>]+>", "", h) for h in re.findall(r"<th[^>]*>(.*?)</th>", table)]
        rows = []
        for attrs, inner in re.findall(r"<tr ([^>]*)>(.*?)</tr>", table, re.S):
            cells = re.findall(r'<td class="([^"]*)"(?: style="([^"]*)")?>(.*?)</td>', inner, re.S)
            rows.append({"attrs": attrs, "cells": cells})
        return head, rows

    def expected_columns(self, data: dict) -> list[str]:
        plan = wbs.compute_wave_plan(data)
        waves = sorted(set(plan["wave_of"].values()) | {plan["current"]})
        return ["완료", *[f"W{k}" + (" · 현재" if k == plan["current"] else "") for k in range(waves[0], waves[-1] + 1)],
                render_views.UI_TEXT["gantt_hold"]]

    def test_gantt_columns_rows_bars_and_toggle(self) -> None:
        head, rows = self.gantt_rows(self.after)
        self.assertEqual(head, [*render_views.GANTT_FIXED_HEAD, *self.expected_columns(self.after_data)])
        self.assertEqual([r[1] for r in self.tables["gantt-columns"][:4]], head[:4])
        self.assertEqual(head[4], "완료")
        self.assertEqual(head[-1], render_views.UI_TEXT["gantt_hold"])
        self.assertEqual(self.tables["gantt-columns"][6][1], render_views.UI_TEXT["gantt_hold"])
        self.assertEqual(sum(1 for h in head if h.endswith("· 현재")), 1)
        self.assertEqual(self.tables["gantt-columns"][4][1], "완료")
        CHECKED_RULES.update({"G1"})
        data = self.after_data
        nodes = {n["id"]: n for n in data["nodes"]}
        order = [n["id"] for n in wbs.tree_order(data["nodes"])]
        self.assertEqual([r["cells"][0][2] for r in rows], order)
        pmap = wbs.compute_parent_map(data["nodes"])
        for r, nid in zip(rows, order):
            depth = 0
            cur = pmap.get(nid)
            while cur:
                depth, cur = depth + 1, pmap.get(cur)
            self.assertEqual(r["cells"][1][1], f"padding-left:{8 + 16 * depth}px", nid)
        CHECKED_RULES.update({"G2"})
        plan = wbs.compute_wave_plan(data)
        info = wbs.analyze_wbs(data, now=wbs.parse_timestamp("2026-12-08 21:00"), stale_hours=2.0)
        col_names = head[4:]

        def col_of(nid: str) -> int:
            st = wbs.normalize_status(nodes[nid].get("status") or "open")
            if st in wbs.FINISHED_STATUSES:
                return 0
            if nid in plan["hold"]:
                return len(col_names) - 1
            wave = plan["wave_of"][nid]
            return next(k for k, name in enumerate(col_names) if name in (f"W{wave}", f"W{wave} · 현재"))

        style = render_views.STATUS_STYLE
        groups_seen = 0
        for r, nid in zip(rows, order):
            wave_cells = r["cells"][4:]
            self.assertEqual(len(wave_cells), len(col_names))
            if "g-group" in r["attrs"]:
                groups_seen += 1
                leaves = [x for x in nodes if x.startswith(nid + ".") and "status" in nodes[x]]
                cols = [col_of(x) for x in leaves]
                marked = [i for i, c in enumerate(wave_cells) if "g-bar g-grp" in c[2]]
                self.assertEqual(marked, list(range(min(cols), max(cols) + 1)), nid)
                self.assertIn("g-l", wave_cells[marked[0]][2])
                self.assertIn("g-r", wave_cells[marked[-1]][2])
                self.assertIn("<b>", r["cells"][1][2])
                self.assertRegex(r["cells"][3][2], r'<span class="g-pb"><span style="width:\d+%"></span></span>\d+/\d+')
                self.assertIn(f"{info['group_rollup'][nid]['done']}/{info['group_rollup'][nid]['total']}", r["cells"][3][2])
            else:
                bars = [i for i, c in enumerate(wave_cells) if "g-bar" in c[2]]
                self.assertEqual(bars, [col_of(nid)], nid)
                st = wbs.normalize_status(nodes[nid].get("status") or "open")
                key = "ready" if (st == "open" and nid in info["ready_tasks"]) else st
                fill, border, label, dash = style[key]
                bar = wave_cells[bars[0]][2]
                self.assertIn(f"background:{fill};border-color:{border};", bar, nid)
                self.assertEqual("border-style:dashed;" in bar, bool(dash), nid)
                if st == "blocked":
                    label = render_views.UI_TEXT["wait_" + render_views._wait_reason(nodes[nid])]
                self.assertIn(label, r["cells"][3][2], nid)
                # Idle hours stay in the bar's tooltip only (D8).
                stale = {x["id"]: x for x in info["stale_wip"]}.get(nid)
                self.assertNotIn("stale", bar + r["cells"][3][2], nid)
                if stale:
                    self.assertIn(f" · {render_views._stale_text(stale)}\"", bar, nid)
        self.assertGreaterEqual(groups_seen, 8)
        CHECKED_RULES.update({"G3", "G4", "G5"})
        self.assertIn('<input type="checkbox" id="gHideDone" checked> 완료 항목 숨기기', self.after)
        self.assertIn('.wbs-chart:not(.g-showdone) tr[data-done="1"] { display: none; }', self.after)
        for r, nid in zip(rows, order):
            closed = (
                wbs.normalize_status(nodes[nid].get("status") or "open") in wbs.FINISHED_STATUSES if "status" in nodes[nid]
                else all(wbs.normalize_status(nodes[x].get("status")) in wbs.FINISHED_STATUSES for x in nodes if x.startswith(nid + ".") and "status" in nodes[x])
            )
            self.assertEqual('data-done="1"' in r["attrs"], closed, nid)
        self.assertEqual(self.after_run["toggled"], ["g-showdone", True])
        CHECKED_RULES.update({"G6"})
        leaf_rows = [r for r in rows if "g-leaf" in r["attrs"]]
        self.assertTrue(all("data-focus=" in r["attrs"] for r in leaf_rows))
        self.assertEqual(self.after_run["focused"], self.rows[0])
        CHECKED_RULES.update({"G7"})

    # --- U: wording ---
    def test_static_ui_strings_are_short_and_not_sentences(self) -> None:
        limit = self.tables["limits"][0][1]
        self.assertEqual(int(limit), render_views.UI_STRING_LIMIT)
        strings = list(render_views.UI_TEXT.values()) + [v[2] for v in render_views.STATUS_STYLE.values()] + list(render_views.GANTT_FIXED_HEAD)
        for page in (self.after, self.before, self.broken):
            collector = _TextCollector()
            collector.feed(page)
            strings += collector.texts
        self.assertGreater(len(strings), 60)
        for text in strings:
            plain = re.sub(r"\{\w+\}", "00", text)
            self.assertLessEqual(len(plain), render_views.UI_STRING_LIMIT, text)
            self.assertFalse(plain.rstrip().endswith("."), text)
        # Every UI_TEXT entry reaches the page through the payload, and the spec table lists the same strings.
        for key, text in render_views.UI_TEXT.items():
            self.assertIn(json.dumps({key: text}, ensure_ascii=False)[1:-1], self.after, key)
        for row in self.tables["ui-text"]:
            self.assertEqual(row[1], render_views.UI_TEXT[row[0]])
        CHECKED_RULES.update({"U1", "U2"})

    # --- W, R: why blocked cards wait, and the ready queue ---
    def wait_doc(self) -> dict:
        wait = lambda kind: {"kind": kind, "what": f"{kind} 기다림", "since": "2026-12-07 10:00"}  # noqa: E731
        return plan_doc(
            {"id": "G", "title": "첫 그룹", "kind": "group"},
            card("G.1", "done", evidence=["ok"]),
            card("G.2", "blocked", after=("G.1",), waits_on=wait("decision")),
            card("G.3", "blocked", after=("G.1",), waits_on=wait("embargo")),
            card("G.4", "blocked", after=("G.1",), waits_on=wait("code")),
            card("G.5", "blocked", after=("G.1",)),
            card("G.6", "blocked", after=("G.1",), hold=True, waits_on=wait("decision")),
            card("G.7", "failed", after=("G.1",)),
            card("G.8", after=("G.2",)),
            card("G.9", after=("G.1",), owner="lane-a"),
            card("G.10", after=("G.1",), waits_on=wait("schedule")),
            {"id": "H", "title": "둘째 그룹", "kind": "group"},
            card("H.1", "wip", exclusive_resources=["db"], workspace="wt/h", workspace_mode="write"),
            card("H.2", after=("H.1:builds-on",)),
            card("H.3", kind="gate", after=("G.1",)),
            card("H.4", exclusive_resources=["cache"]),
            card("H.5", exclusive_resources=["cache"]),
            card("L.1"),
        )

    def test_blocked_cards_say_why_they_wait(self) -> None:
        T = render_views.UI_TEXT
        rows = self.tables["wait-reasons"]
        self.assertEqual([r[0] for r in rows], list(render_views.WAIT_REASON_ORDER))
        kinds = {r[0]: {k.strip().strip("`") for k in r[2].split(",") if k.strip()} for r in rows}
        inverse: dict[str, set[str]] = defaultdict(set)
        for kind, reason in render_views.WAIT_REASON_OF_KIND.items():
            inverse[reason].add(kind)
        self.assertEqual({k: v for k, v in kinds.items() if v}, dict(inverse))
        self.assertEqual(set(render_views.WAIT_REASON_OF_KIND), set(wbs.VALID_WAIT_KINDS))
        expected = {"G.2": "decision", "G.3": "schedule", "G.4": "code", "G.5": "stuck", "G.6": "hold"}
        doc = self.wait_doc()
        by_id = {n["id"]: n for n in doc["nodes"]}
        self.assertEqual({k: render_views._wait_reason(by_id[k]) for k in expected}, expected)
        dag, run = self.render_doc(doc, pick="G.6")
        cards = {c["id"]: c for c in dag["cards"]}
        for nid, reason in expected.items():
            self.assertIn(T["wait_" + reason], cards[nid]["text"], nid)
            self.assertEqual(cards[nid]["badge"], render_views.STATUS_STYLE["blocked"][1], nid)
            self.assertEqual(run["treeLabels"][nid], T["wait_" + reason], nid)
        self.assertNotIn("차단/보류", run["dag"] + run["head"])
        # The detail panel names the reason in its state chip and first line.
        self.assertIn(T["state_hold"], run["panel"])
        self.assertIn(f'</i>{T["wait_hold"]}</span>', run["panel"])
        for nid, reason in expected.items():
            if reason != "hold":
                _, prun = self.render_doc(doc, pick=nid)
                self.assertIn(T["state_blocked" if reason == "stuck" else "state_" + reason], prun["panel"], nid)
        # The lane head counts held cards apart from the other blocked and failed ones.
        self.assertIn(">" + T["dag_count_hold"].format(n=1) + "<", run["dag"])
        self.assertIn(">" + T["dag_count_stuck"].format(n=5) + "<", run["dag"])
        # Gantt and Markdown use the same labels.
        info = wbs.analyze_wbs(doc)
        page = render_views.render_html(doc, info)
        _, grows = self.gantt_rows(page)
        status = {r["cells"][0][2]: re.search(r'<span class="g-st">(.*?)</span>', r["cells"][3][2]).group(1) for r in grows if "g-leaf" in r["attrs"]}
        for nid, reason in expected.items():
            self.assertEqual(status[nid], T["wait_" + reason], nid)
        md = render_views.render_markdown(doc, info)
        for nid, reason in expected.items():
            self.assertIn(f"`blocked` ({T['wait_' + reason]})", md)
        self.assertIn(f"| {T['wait_decision']} (`blocked`) | `G.2` |", md)
        self.assertIn(f"| {T['wait_hold']} (`blocked`) | `G.6` |", md)
        self.assertIn(f"| {T['kpi_failed']} (`failed`) | `G.7` |", md)
        CHECKED_RULES.update({"W1"})

    @staticmethod
    def kpi_cards(page: str) -> dict[str, dict]:
        """Summary cards in order, keyed by data-kpi (or label): label, big value and its colour, sub-lines."""
        start = page.index('id="kpis"')
        kpis = page[start:page.index("</section>", start)]
        cards = {}
        for attrs, label, colour, value, rest in re.findall(
                r'<div class="kpi[^"]*"((?: data-kpi="\w+")?)><div class="lbl">([^<]*)</div><div class="val"(?: style="color:([^"]+)")?>(\d+)(.*?)(?=<div class="kpi|$)', kpis, re.S):
            key = attrs.split('"')[1] if attrs else label
            cards[key] = {"label": label, "value": int(value), "colour": colour,
                          "subs": re.findall(r'<div class="sub">(.*?)</div>', rest)}
        return cards

    def test_summary_cards_count_each_wait_reason(self) -> None:
        # Replaces the one-card-per-reason checks: reasons are now one line under a single blocked-work total.
        T = render_views.UI_TEXT
        page = render_views.render_html(self.wait_doc(), wbs.analyze_wbs(self.wait_doc()))
        cards = self.kpi_cards(page)
        self.assertEqual([c["label"] for c in cards.values()],
                         [T["kpi_progress"], T["kpi_ready"], T["kpi_wip"], T["kpi_gate"], T["kpi_blocked"]])
        blocked = cards["blocked"]
        self.assertEqual(blocked["value"], 6)  # five blocked cards (one per reason) and one failed card
        self.assertEqual(blocked["colour"], "var(--warn)")
        line = re.sub(r"<[^>]+>", "", blocked["subs"][0])
        self.assertEqual(line, " · ".join(f"{T['kpi_' + r]} 1" for r in (*render_views.WAIT_REASON_ORDER, "failed")))
        self.assertEqual(len(blocked["subs"]), 1)  # no star waits, so no star line
        self.assertEqual(cards["wip"]["subs"], [])  # nothing stalled or clashing
        # The sample: only decision and schedule waits, no failure; star waits and clashes are zero, so absent.
        sample = self.kpi_cards(self.after)
        self.assertEqual(len(sample), 5)
        self.assertEqual(sample["blocked"]["value"], 5)
        self.assertEqual(sample["blocked"]["subs"], [f'<span class="nw">{T["kpi_decision"]} 2</span> · <span class="nw">{T["kpi_schedule"]} 3</span>'])
        self.assertNotIn(T["kpi_star"], "".join(c["label"] + "".join(c["subs"]) for c in sample.values()))
        self.assertNotIn(T["kpi_clash"], "".join(sample["wip"]["subs"]))
        # Star waits and clashes appear only above zero, under the blocked and wip cards.
        info = wbs.analyze_wbs(self.wait_doc())
        info["star_wait_warnings"] = [{"id": "G.2", "age_hours": 30.0, "via": None, "waiters": ["G.8", "G.9"], "kind": "decision", "what": "x"}]
        info["clashes"] = [{"a": "H.4", "b": "H.5", "areas": ["x"]}, {"a": "H.1", "b": "H.2", "areas": ["y"]}]
        busy = self.kpi_cards(render_views.render_html(self.wait_doc(), info))
        self.assertEqual(busy["blocked"]["subs"][1], f'<span class="nw">{T["kpi_star"]} 1</span>')
        self.assertEqual(busy["wip"]["subs"], [f'<span class="nw">{T["kpi_clash"]} 2</span>'])
        # Zero gates and zero blocked work drop those cards.
        calm = plan_doc({"id": "G", "title": "그룹", "kind": "group"}, card("G.1", "done", evidence=["ok"]), card("G.2"))
        self.assertEqual(list(self.kpi_cards(render_views.render_html(calm, wbs.analyze_wbs(calm)))),
                         [T["kpi_progress"], T["kpi_ready"], "wip"])
        # At most five cards that wrap rather than stretch; labels and number pairs never split.
        self.assertIn("word-break: keep-all", self.after)
        self.assertIn(".kpi .sub .nw { white-space: nowrap; }", self.after)
        self.assertRegex(self.after, r"\.kpi \{ flex: 1 1 170px; max-width: 260px;")
        CHECKED_RULES.update({"W2"})

    def test_gantt_status_says_what_a_card_waits_for_and_how_long(self) -> None:
        T = render_views.UI_TEXT
        doc = self.wait_doc()  # every recorded wait started 2026-12-07 10:00
        doc["nodes"].append(card("L.2", "blocked", waits_on={"kind": "code", "what": "오늘 기록", "since": "2026-12-16 09:00"}))
        doc["nodes"].append(card("L.3", "done", evidence=["ok"], waits_on={"kind": "code", "what": "끝난 기다림", "since": "2026-12-01"}))
        info = wbs.analyze_wbs(doc, now=wbs.parse_timestamp("2026-12-16 17:00"))
        self.assertEqual(info["wait_days"], {"G.2": 9, "G.3": 9, "G.4": 9, "G.6": 9, "G.10": 9, "L.2": 0})
        _, rows = self.gantt_rows(render_views.render_html(doc, info))
        cell = {r["cells"][0][2]: r["cells"][3][2] for r in rows if "g-leaf" in r["attrs"]}
        word = lambda nid: re.search(r'<span class="g-st">(.*?)</span>', cell[nid]).group(1)  # noqa: E731
        for nid in ("G.2", "G.3", "G.4", "G.6", "G.10"):
            what = doc_by_id(doc)[nid]["waits_on"]["what"]
            self.assertEqual(cell[nid], f'<span class="g-st">{word(nid)}</span><span class="g-age"> · {T["wait_days"].format(n=9)}</span>'
                             f'<span class="g-wait" title="{what}">{what}</span>', nid)
        self.assertIn(f'<span class="g-age"> · {T["wait_today"]}</span><span class="g-wait" title="오늘 기록">오늘 기록</span>', cell["L.2"])
        # Nothing for finished cards or cards with no recorded wait.
        for nid in ("G.1", "G.5", "G.7", "L.3", "H.1"):
            self.assertNotRegex(cell[nid], "g-age|g-wait", nid)
        # The sample's waits show too; the line is short, clamped at two lines, and keeps the whole text in its tooltip.
        _, sample = self.gantt_rows(self.after)
        waits = [r["cells"][3][2] for r in sample if 'class="g-wait"' in r["cells"][3][2]]
        self.assertEqual(len(waits), sum(1 for n in self.after_data["nodes"] if n.get("waits_on") and n.get("status") != "done"))
        self.assertRegex(self.after, r"\.g-wait \{ display: -webkit-box; -webkit-line-clamp: 2; [^}]*max-width: 240px;[^}]*font-size: 12px;")
        CHECKED_RULES.update({"W3"})

    def test_ready_queue_lists_startable_work_first(self) -> None:
        T = render_views.UI_TEXT
        doc = self.wait_doc()
        info = wbs.analyze_wbs(doc)
        page = render_views.render_html(doc, info)
        queue = page[page.index('id="readyQueue"'):page.index("</section>", page.index('id="readyQueue"'))]
        items = re.findall(r'<li><a class="rq-item( wait)?" href="#dagPanel" data-go="([^"]+)">(.*?)</a></li>', queue)
        ids = [i[1] for i in items]
        self.assertEqual(set(ids), set(info["ready_tasks"]) | set(info["ready_gates"]))
        # Same ranking as `ready`: free cards first, then the longest remaining chain, then topological order.
        topo = info["order"]
        chain = info["ready_chain"]
        waiting = {x for x in ids if doc_by_id(doc)[x].get("waits_on")}
        wave = info["plan"]["wave_of"]
        self.assertEqual(ids, sorted(ids, key=lambda x: (x in waiting, -chain[x], wave.get(x, 10**9), topo.index(x))))
        self.assertEqual([x for x in ids if x in info["ready_tasks"]], info["ready_tasks"])
        for nid in ids:
            self.assertIn(f'<span class="rq-chain">{T["queue_chain"].format(n=chain[nid])}</span>', queue)
        # Cards waiting on something outside the plan come last.
        self.assertEqual(ids[-1], "G.10")
        self.assertEqual([i[1] for i in items if i[0]], ["G.10"])
        text = {i[1]: re.sub(r"<[^>]+>", "|", i[2]) for i in items}
        self.assertIn(f"{T['wait_schedule']} · schedule 기다림", text["G.10"])
        self.assertIn("|첫 그룹|", text["G.9"])
        self.assertIn("|lane-a|", text["G.9"])
        self.assertIn(f"|{T['dag_lane_loose']}|", text["L.1"])
        self.assertIn(T["queue_gate"], text["H.3"])
        self.assertIn(f"{T['queue_overlap']} · H.1", text["H.2"])
        for nid in ("H.4", "H.5"):
            self.assertIn(T["queue_clash"].format(r="cache"), text[nid])
        self.assertIn(f'<h2 id="rqTitle">{T["queue_title"]} <span class="rq-n">{len(ids)}</span></h2>', queue)
        # Current-wave items are tagged when a plan is stored; otherwise the wave number shows.
        plan = info["plan"]
        self.assertFalse(plan["stored"])
        self.assertIn(T["dag_wave"].format(k=plan["wave_of"]["G.9"]), text["G.9"])
        sq = self.after[self.after.index('id="readyQueue"'):self.after.index("</section>", self.after.index('id="readyQueue"'))]
        self.assertIn(f'<span class="rq-tag cur">{T["queue_current"]}</span>', sq)
        # Clicking an item opens the DAG panel and selects the card.
        self.assertIn('document.querySelectorAll("#readyQueue .rq-item, #learnBox .rq-item").forEach(a => a.addEventListener("click", ev => {', page)
        self.assertIn("if (panel && panel.open === false) panel.open = true;\n  selectNode(a.dataset.go);", page)
        # Nothing startable: the empty line. Nothing left: no section.
        none_ready = plan_doc(card("A.1", "wip"), card("A.2", after=("A.1",)))
        empty = render_views.render_html(none_ready, wbs.analyze_wbs(none_ready))
        self.assertIn(f'<p class="rq-empty">{T["queue_empty"]}</p>', empty)
        finished = plan_doc(card("A.1", "done", evidence=["ok"]))
        self.assertNotIn('id="readyQueue"', render_views.render_html(finished, wbs.analyze_wbs(finished)))
        CHECKED_RULES.update({"R1"})

    def blocker_doc(self) -> dict:
        wait = lambda kind, since: {"kind": kind, "what": f"{kind} 기다림", "since": since}  # noqa: E731
        return plan_doc(
            {"id": "G", "title": "첫 그룹", "kind": "group"},
            card("G.1", "done", evidence=["ok"]),
            card("G.2", "blocked", after=("G.1",), waits_on=wait("decision", "2026-12-14 10:00"), owner="기획"),
            card("G.3", after=("G.2",)),
            card("G.4", after=("G.3",)),
            card("G.5", "blocked", waits_on=wait("code", "2026-12-10 16:00")),
            card("G.6", after=("G.5",)),
            card("G.7", "blocked", waits_on=wait("code", "2026-12-12")),
            card("G.8", after=("G.7",)),
            card("G.9", "failed"),
            card("G.10", after=("G.9",)),
            card("G.11", "blocked", hold=True),
            card("G.12", after=("G.11",)),
            card("G.13", "blocked", waits_on=wait("decision", "2026-12-01")),
            card("G.14", "wip", exclusive_resources=["db"]),
            card("G.15", after=("G.14",)),
            card("G.16", after=("G.5", "G.7")),  # waits on two blocked cards
            card("G.17", "blocked", waits_on=wait("code", "2026-12-02")),
            card("G.18", "blocked", after=("G.17:merge-gate",), waits_on=wait("code", "2026-12-02")),  # start not gated
            card("G.19", "blocked", waits_on=wait("decision", "2026-12-11 10:00")),
            card("G.20", "blocked", after=("G.19",), waits_on=wait("code", "2026-12-11")),  # blocked itself
            card("G.21", "blocked", waits_on=wait("decision", "2026-12-13")),
            card("G.22", after=("G.21",), exclusive_resources=["db"]),  # the running G.14 holds db
            card("G.23", "blocked", waits_on=wait("decision", "2026-12-10 09:00")),  # same day as G.5, earlier hour
            card("G.24", after=("G.23",)),
        )

    def test_blockers_to_clear_first_when_nothing_can_start(self) -> None:
        T = render_views.UI_TEXT
        doc = self.blocker_doc()
        info = wbs.analyze_wbs(doc, now=wbs.parse_timestamp("2026-12-16 17:00"))
        self.assertEqual(info["ready_tasks"] + info["ready_gates"], [])
        # Held cards last; then the longest chain, then the oldest wait by time (G.23 waited since 09:00, G.5 since
        # 16:00 the same day), then topological order. G.13 holds nothing up; G.17 gates only the finish of G.18.
        order = ["G.2", "G.23", "G.5", "G.19", "G.7", "G.21", "G.9", "G.11"]
        self.assertEqual([r["id"] for r in info["unblock"]], order)
        rows = {r["id"]: r for r in info["unblock"]}
        self.assertEqual((rows["G.2"]["chain"], rows["G.2"]["opens"], rows["G.2"]["held"], rows["G.2"]["days"]), (2, ["G.3"], [], 2))
        self.assertEqual((rows["G.5"]["days"], rows["G.23"]["days"], rows["G.9"]["days"], rows["G.9"]["status"]), (6, 6, None, "failed"))
        # "Opens" follows `unblocks`; a successor that still waits says on what.
        for nid, row in rows.items():
            self.assertEqual(row["opens"], wbs.compute_unblocks(doc, nid), nid)
        self.assertEqual(rows["G.5"]["held"], [{"id": "G.16", "after": ["G.7"], "self": None, "resources": []}])
        self.assertEqual(rows["G.7"]["held"], [{"id": "G.16", "after": ["G.5"], "self": None, "resources": []}])
        self.assertEqual(rows["G.19"]["held"], [{"id": "G.20", "after": [], "self": "blocked", "resources": []}])
        self.assertEqual(rows["G.21"]["held"], [{"id": "G.22", "after": [], "self": None, "resources": [{"name": "db", "by": "G.14"}]}])
        self.assertEqual((rows["G.19"]["opens"], rows["G.21"]["opens"]), ([], []))
        page = render_views.render_html(doc, info)
        queue = page[page.index('id="readyQueue"'):page.index("</section>", page.index('id="readyQueue"'))]
        self.assertIn(f'<p class="rq-empty">{T["queue_empty"]}</p><h3 class="rq-sub" id="rqUnblock">{T["queue_unblock"]} <span class="rq-n">{len(order)}</span></h3>', queue)
        items = re.findall(r'<li><a class="rq-item wait" href="#dagPanel" data-go="([^"]+)">(.*?)</a></li>', queue)
        self.assertEqual([i[0] for i in items], order)
        text = {i[0]: re.sub(r"<[^>]+>", "|", i[1]) for i in items}
        self.assertIn(f"|{T['wait_decision']} · {T['wait_days'].format(n=2)}|", text["G.2"])
        self.assertIn("|G.2| 카드 G.2|", text["G.2"])
        self.assertIn("|기획|", text["G.2"])
        self.assertIn(f"|{T['queue_chain'].format(n=2)}|", text["G.2"])
        self.assertIn("|decision 기다림|", text["G.2"])
        self.assertIn(f"|{T['queue_next'].format(ids='G.3')}|", text["G.2"])
        self.assertIn(f"|{T['queue_next'].format(ids='G.6')}||{T['queue_held'].format(id='G.16', what='G.7')}|", text["G.5"])
        self.assertIn(f"|{T['queue_held'].format(id='G.20', what=T['wait_code'])}|", text["G.19"])
        self.assertIn(f"|{T['queue_held'].format(id='G.22', what=T['queue_res'].format(r='db', by='G.14'))}|", text["G.21"])
        for nid in ("G.19", "G.21"):
            self.assertNotIn(T["queue_next"].split(" ")[0], text[nid], nid)
        self.assertIn(f"|{render_views.STATUS_STYLE['failed'][2]}|", text["G.9"])
        self.assertIn(f"|{T['wait_hold']}|", text["G.11"])
        for nid in ("G.13", "G.17"):
            self.assertNotIn(f'data-go="{nid}"', queue)
        # The same click handler selects the card.
        self.assertIn('document.querySelectorAll("#readyQueue .rq-item, #learnBox .rq-item")', page)
        # Anything startable, or no card holding work up: no list.
        for ready_doc in (self.wait_doc(), plan_doc(card("A.1", "blocked"), card("A.2", "wip"))):
            self.assertNotIn('id="rqUnblock"', render_views.render_html(ready_doc, wbs.analyze_wbs(ready_doc)))
        CHECKED_RULES.update({"R2"})

    def test_one_release_judgment_for_the_blocker_list_the_detail_panel_and_unblocks(self) -> None:
        wait = {"kind": "decision", "what": "승인 범위", "since": "2026-12-10 09:00"}
        doc = plan_doc(
            {"id": "R", "title": "그룹", "kind": "group"},
            card("R.1", "blocked", waits_on=wait),
            card("R.2", kind="gate", after=("R.1:merge-gate",)),  # a gate is raised only after R.1 finishes
            card("R.3", "blocked", waits_on=wait),
            card("R.4", "wip", after=("R.3:builds-on",), exclusive_resources=["db"]),  # started before R.3 got stuck
            card("R.5", after=("R.1",), exclusive_resources=["db"]),  # R.4 holds db
            card("R.6", exclusive_resources=["db"]),  # waits only for db
        )
        self.assertEqual(wbs.validate_wbs(doc), [])
        info = wbs.analyze_wbs(doc)
        # R.1 holds up the gate R.2 even through a merge-gate; R.3 is not listed, because R.4 already started.
        self.assertEqual(info["unblock"], [{
            "id": "R.1", "status": "blocked", "chain": 1, "since": "2026-12-10T09:00:00+09:00", "days": info["unblock"][0]["days"],
            "opens": ["R.2"], "held": [{"id": "R.5", "after": [], "self": None, "resources": [{"name": "db", "by": "R.4"}]}],
            "next": ["R.2", "R.5"],  # `next` is kept for readers of earlier output: every successor the card holds back
        }])
        # Every unfinished card frees exactly what `unblocks` reports, including a running card's resource.
        for nid in ("R.1", "R.2", "R.3", "R.4", "R.5", "R.6"):
            self.assertEqual(sorted(info["frees"].get(nid, [])), wbs.compute_unblocks(doc, nid), nid)
        self.assertEqual(info["frees"]["R.4"], ["R.6"])
        # The detail panel reads the same lists instead of judging from the graph alone.
        page = render_views.render_html(doc, info)
        data = json.loads(re.search(r"const DATA = (\{.*?\});\n", page).group(1))
        self.assertEqual({n["id"]: n["frees"] for n in data["nodes"] if not n["isGroup"]},
                         {"R.1": ["R.2"], "R.2": [], "R.3": [], "R.4": ["R.6"], "R.5": [], "R.6": []})
        self.assertIn("const frees = n.frees || [];", page)
        # The judgment reads direct successors only: more blocked cards do not mean more `ready` passes.
        counts = []
        for k in (1, 30):
            many = plan_doc(*[c for i in range(k) for c in (card(f"M.{2 * i + 1}", "blocked", waits_on=wait),
                                                           card(f"M.{2 * i + 2}", after=(f"M.{2 * i + 1}",)))])
            with mock.patch.object(wbs, "compute_ready", wraps=wbs.compute_ready) as spy:
                self.assertEqual(len(wbs.analyze_wbs(many)["unblock"]), k)
            counts.append(spy.call_count)
        self.assertEqual(counts[0], counts[1])
        CHECKED_RULES.update({"R2", "D17"})

    def _learned(self, mode: str | None = None) -> tuple[dict, dict]:
        data = copy.deepcopy(self.after_data)
        if mode:
            data["meta"]["learn_mode"] = mode
        by_id = {n["id"]: n for n in data["nodes"]}
        check = {"at": "2026-12-01T10:00:00+09:00", "question": "상한이 바뀌면?", "options": {"a": "유지", "b": "변경"},
                 "chosen": "a", "answer": "b", "correct": False}
        by_id["1.1"]["learn"] = {"state": "confirmed", "check": dict(check, at="2026-12-08T10:00:00+09:00"),
                                 "notes": {"what": {"said": "쪼갬", "text": "경로를 조각으로 썼다."},
                                           "why": {"said": "오탐", "text": "점검기가 오인했다."}}}
        by_id["1.2"]["learn"] = {"state": "confirmed", "check": check,
                                 "notes": {"what": {"said": "w", "text": "W"}, "why": {"said": "y", "text": "Y"}}}
        by_id["1.3"]["learn"] = {"state": "skipped", "at": "2026-12-01T10:00:00+09:00"}
        self.assertEqual(wbs.validate_wbs(data), [])
        return data, wbs.analyze_wbs(data, now=wbs.parse_timestamp("2026-12-08 21:00"), stale_hours=2.0)

    def test_learn_box_counts_states_and_lists_recheck_then_unchecked_cards(self) -> None:
        T = render_views.UI_TEXT
        data, info = self._learned()
        page = render_views.render_html(data, info)
        box = page[page.index('id="learnBox"'):]
        box = box[:box.index("</section>")]
        self.assertIn(f"{T['learn_unchecked']} 23 · {T['learn_recheck']} 1 · {T['learn_confirmed']} 1 · {T['learn_skipped']} 1", box)
        # 1.2 was checked seven days ago, so it is due before every unchecked card; 1.1 and 1.3 are not listed.
        listed = re.findall(r'data-go="([^"]+)"', box)
        self.assertEqual(listed[:2], ["1.2", "1.4"])
        self.assertNotIn("1.1", listed)
        self.assertNotIn("1.3", listed)
        self.assertLess(page.index('id="wbsChart"'), page.index('id="learnBox"'))
        self.assertLess(page.index('id="learnBox"'), page.index('id="dagView"'))
        # Off, or no done card: no section.
        self.assertNotIn('id="learnBox"', render_views.render_html(*self._learned("off")))
        fresh = copy.deepcopy(self.before_data)
        for n in fresh["nodes"]:
            n.pop("status", None)
        self.assertNotIn('id="learnBox"', render_views.render_html(fresh, wbs.analyze_wbs(fresh)))
        # Every listed card confirmed or skipped: the empty line.
        for n in data["nodes"]:
            if n["id"] in info["learning"]["unchecked"] + info["learning"]["recheck"]:
                n["learn"] = {"state": "skipped", "at": "2026-12-08T10:00:00+09:00"}
        done_page = render_views.render_html(data, wbs.analyze_wbs(data, now=wbs.parse_timestamp("2026-12-08 21:00")))
        self.assertIn(T["learn_all_done"], done_page)
        CHECKED_RULES.add("K1")

    def test_learn_detail_shows_check_result_polished_notes_and_the_users_words(self) -> None:
        T = render_views.UI_TEXT
        data, info = self._learned()
        page = render_views.render_html(data, info)
        panel = run_page_script(page, pick="1.1")["panel"]
        self.assertIn(f"<h4>{T['detail_learn']}</h4>", panel)
        self.assertIn(f"<b>{T['learn_confirmed']}</b>", panel)
        self.assertIn(f"상한이 바뀌면? → 유지 ({T['learn_wrong']})", panel)
        self.assertIn(f"<dt>{T['learn_what']}</dt><dd>경로를 조각으로 썼다.<small> {T['learn_said']}: 쪼갬</small></dd>", panel)
        self.assertNotIn(T["learn_else"], panel)
        self.assertIn(f"<b>{T['learn_unchecked']}</b>", run_page_script(page, pick="1.4")["panel"])
        open_card = next(n["id"] for n in data["nodes"] if n["id"] in info["leaf_ids"] and n["id"] not in sum(info["learning"].values(), []))
        self.assertNotIn(f"<h4>{T['detail_learn']}</h4>", run_page_script(page, pick=open_card)["panel"])
        off = render_views.render_html(*self._learned("off"))
        self.assertNotIn(f"<h4>{T['detail_learn']}</h4>", run_page_script(off, pick="1.1")["panel"])
        CHECKED_RULES.add("K2")

    def test_learn_markdown_section(self) -> None:
        data, info = self._learned()
        md = render_views.render_markdown(data, info)
        self.assertIn("## 7. 이해 확인\n\n미확인 23 · 재확인 대상 1 · 확인 1 · 건너뜀 1", md)
        self.assertIn("| `1.1` ", md)
        self.assertIn("| 확인 | 경로를 조각으로 썼다. | 점검기가 오인했다. |", md)
        self.assertIn("| 건너뜀 | - | - |", md)
        self.assertNotIn("이해 확인", render_views.render_markdown(*self._learned("off")))
        CHECKED_RULES.add("K3")

    def test_zz_every_rule_in_the_spec_has_a_check(self) -> None:
        # The zz prefix makes unittest run this last, after every other check has recorded its rule numbers.
        spec = SPEC_PATH.read_text(encoding="utf-8")
        declared = spec_rule_ids(spec)
        for row_ids in [r[2] for r in self.tables["sections"]] + [r[3] for r in self.tables["ui-text"]]:
            declared |= set(re.findall(r"[A-Z]\d+", row_ids))
        self.assertTrue(declared >= {"S1", "D12", "G7", "C2", "U2"}, declared)
        self.assertEqual(sorted(declared - CHECKED_RULES), [], "rules without a check (run the whole class)")


if __name__ == "__main__":
    unittest.main()
