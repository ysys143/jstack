# 화면 설계 규칙 (`WBS.html` · `WBS.md`)

사용자가 승인한 화면이다. 기준 그림은 [DAG](../guide/wave-plan/screenshots/after-dag.png)와 [WBS 간트](../guide/wave-plan/screenshots/after-wbs.png)다. 이 문서의 규칙을 바꾸거나 화면이 이와 달라지는 변경은 사용자 승인을 받은 뒤에만 한다.

- 표의 값은 `scripts/render_views.py`의 `STATUS_STYLE`·`ACCENT`·`UI_TEXT`와 같아야 하고, `scripts/test_wbs.py`가 둘을 대조한다. 한쪽만 고치면 시험이 실패한다.
- 규칙 번호(S, D, G, C, U)마다 시험이 있고, 시험이 확인하지 않는 번호가 있으면 시험이 실패한다. 번호 앞의 `table:` 표는 시험이 그대로 읽는다.
- 이유는 "WBS 모양이 아니었다"처럼 화면이 해결하려던 문제다.

## 1. 절 순서와 기본 상태

<!-- table:sections -->
| 순서 | id | 규칙 번호 | 내용 | 이유 |
| --- | --- | --- | --- | --- |
| 1 | `kpis` | S1 | 맨 위는 KPI 카드 | 진행 중 N만 보고 지나치지 않게 한다 |
| 2 | `dagPanel` | S1, S2 | DAG 패널, 기본 펼침(`open`) | DAG가 계획으로 읽혀야 한다 |
| 3 | `wbsChart` | S1, S2 | WBS 간트 패널, 기본 펼침, DAG 바로 뒤 | 페이지 이름이 WBS이므로 계단식 WBS가 있어야 한다 |
| 4 | `wbsTree` | S1 | 계층 트리 표 | 항목 상세와 검색은 여기서 본다 |
| 5 | `metaBox` | S1 | 기준 축·미확인 전제(있을 때만) | 보조 정보라 아래로 보낸다 |
| 6 | `alerts` | S1 | 경보(있을 때만), 맨 아래 | 경보가 계획을 밀어내지 않게 한다 |

## 2. 문자열

정적 문자열은 모두 `UI_TEXT`에 있다. `{k}` Wave 번호, `{n}` 개수, `{h}` 무활동 시간, `{label}` 보류 종류(`blocked` 또는 `blocked·failed`).

<!-- table:ui-text -->
| 키 | 문자열 | 쓰이는 곳 | 규칙 번호 |
| --- | --- | --- | --- |
| `wave_ok` | 현재 Wave {k} · 불변식 통과 | DAG 위 상자(초록) | D7 |
| `wave_bad` | 현재 Wave {k} · 불변식 위반 {n}건: | DAG 위 상자(빨강), 뒤에 위반 목록 | D7 |
| `wave_none` | 저장된 계획 없음 · 남은 작업 기준으로 계산한 Wave | DAG 위 상자(회색) | D7 |
| `dag_done_col` | 완료된 선행 | DAG 맨 왼쪽 열 머리 | D1 |
| `dag_unplanned_col` | 계획 미배정 | DAG 오른쪽 끝 열 머리(있을 때만) | D2 |
| `dag_wave` | Wave {k} | DAG 열 머리 | D2 |
| `dag_wave_current` | Wave {k} · 현재 | DAG 현재 열 머리 | D2 |
| `dag_wave_past` | Wave {k} (지남) | DAG 지난 열 머리 | D2 |
| `dag_hold_band` | 보류: {label} ({n}장) | 보류 띠 이름 | D4 |
| `dag_grid_title` | 독립 활성 노드 ({n}개 · 열린 선행 간선 없음) | 계획 없고 간선 없을 때의 격자 | D12 |
| `dag_scope_active` | DAG: 활성 노드만 (전체 보기) | DAG 범위 단추 | D12 |
| `dag_scope_all` | DAG: 전체 보기 (활성만 보기) | DAG 범위 단추 | D12 |
| `stale_tag` | 정체 {h}h | 정체 wip 표시(DAG·간트·트리) | D8 |
| `stale_unknown` | 활동 시각 없음 | 시각 기록이 없는 wip | D8 |
| `gantt_title` | WBS | 간트 패널 제목 | G1 |
| `gantt_done` | 완료 | 간트 열 머리 | G1 |
| `gantt_wave` | W{k} | 간트 열 머리 | G1 |
| `gantt_wave_current` | W{k} · 현재 | 간트 현재 열 머리 | G1 |
| `gantt_unplanned` | 미배정 | 간트 열 머리(있을 때만) | G1 |
| `gantt_hold` | 보류 | 간트 맨 오른쪽 열 머리 | G1 |
| `gantt_hide_done` | 완료 항목 숨기기 | 간트 위 체크박스 | G6 |

- **U1.** 정적 문자열(패널 제목, KPI 라벨, 열 머리, 단추, 체크박스, 범례, 상자)은 32자를 넘지 않고(자리표시자는 두 글자로 센다) 문장 끝 마침표를 쓰지 않는다. 이유: 화면에 설명 문장을 늘어놓지 않는다.
- **U2.** 위 표의 문자열과 `STATUS_STYLE`의 라벨, 간트 고정 머리 넷(`WBS`, `항목`, `담당`, `상태 · 진척`)은 코드에서 표의 값을 그대로 쓴다. 이 구역의 새 문구는 먼저 표에 올린다. 이유: 문구가 코드 곳곳에 흩어지면 승인된 표현이 바뀐 줄 모른다.

## 3. DAG 패널 규칙

기준 그림: [after-dag.png](../guide/wave-plan/screenshots/after-dag.png)

- **D1.** "완료된 선행" 열이 맨 왼쪽이다. 끝난 선행만 들어가고 Wave 열에는 끝난 카드가 없다. 이유: 끝난 일이 남은 일의 Wave를 밀어내면 계획으로 못 읽는다.
- **D2.** Wave 열 머리는 번호 오름차순이다. 현재 Wave는 "Wave k · 현재", 지난 Wave는 "Wave k (지남)", 이후 Wave는 "Wave k"다. "계획 미배정" 열은 있을 때만 맨 오른쪽이다. 이유: 지금 어디를 하고 있는지 열 머리만 보고 안다.
- **D3.** 저장된 계획이 있으면 현재 Wave 열 뒤에 강조 사각형(`ACCENT.current_*`)이 하나 있다. 계획이 없으면 없다. 이유: 현재 Wave가 눈에 띄어야 한다.
- **D4.** `blocked`·`failed` 카드는 Wave 열이 아니라 Wave 열들 아래의 점선 띠 안에 둔다. 띠는 Wave 열 카드가 모두 끝난 아래에서 시작하고, 완료된 선행 열과 겹치지 않으며, 이름은 `dag_hold_band`와 정확히 같다(`failed`가 있으면 `blocked·failed`). 이유: 차단 카드가 행동할 수 있는 카드 사이에 섞이면 계획이 흐려진다.
- **D5.** 보류 카드는 모두 띠 사각형 안에 있다.
- **D6.** 한 열 안에서 위에서 아래로 `CARD_RANK_ORDER`(진행 중, 즉시 가능, 게이트, 선행 대기, failed, blocked) 순이다. 차단 계열이 가장 아래다. 이유: 열 위쪽이 지금 할 수 있는 일이다.
- **D7.** 패널 위 상자는 `wave_ok`(초록), `wave_bad`와 위반 목록(빨강), `wave_none`(회색) 중 하나다. 이유: 불변식이 깨졌는지 한눈에 본다.
- **D8.** 정체 `wip`는 카드 테두리가 `ACCENT.stale`이고 카드 위에 `stale_tag` 꼬리표가 붙는다. 정체가 아닌 카드는 상태 표의 테두리다. 이유: 이틀 멈춘 레인이 "진행 중 4"에 묻혔다.
- **D9.** 가로 스크롤바가 눈에 보인다. `dag-wrap`과 `dag-topscroll`이 `overflow-x: scroll`이고 위 막대의 폭은 SVG 폭이며, 두 막대는 서로 스크롤을 맞춘다. 이유: macOS 겹침 스크롤바에서 넓은 DAG가 잘린 채 보였다.
- **D10.** 카드 색은 아래 상태 표의 값이다. 게이트 종류 카드는 `open`이어도 `waiting_gate` 색이다. 이유: 색이 코드마다 다르면 같은 상태가 다르게 보인다.
- **D11.** 패널은 기본 펼침이고 "선택 해제" 단추가 있다.
- **D12.** 계획이 없고 열린 간선이 없는 활성 카드가 여섯을 넘으면 Wave 열 대신 격자로 그린다. 계획이 있으면 항상 Wave 열이다. 이유: 한 줄로 2,400px 늘어나는 것을 막는다.

## 4. WBS 간트 규칙

기준 그림: [after-wbs.png](../guide/wave-plan/screenshots/after-wbs.png)

<!-- table:gantt-columns -->
| 순서 | 열 | 내용 |
| --- | --- | --- |
| 1 | `WBS` | WBS 번호 |
| 2 | `항목` | 제목, 깊이만큼 들여쓰기 |
| 3 | `담당` | owner |
| 4 | `상태 · 진척` | 잎은 상태 라벨, 그룹은 완료/전체와 작은 막대 |
| 5 | `완료` | 끝난 카드 |
| 6 | `W0` … | Wave마다 한 열, 현재 열은 `W{k} · 현재` |
| 7 | `미배정` | 있을 때만, `보류` 바로 앞 |
| 8 | `보류` | 맨 오른쪽, 차단·실패 카드 |

- **G1.** 열은 위 표의 순서이고 Wave 열은 끊김 없이 이어진다. 현재 열은 머리와 칸 모두 강조된다. 이유: WBS 간트 템플릿처럼 행은 번호 순서, 시간 축은 오른쪽이어야 한다.
- **G2.** 행은 WBS 트리 순서이고 제목은 깊이 × 16px 들여쓴다(기본 8px). 이유: 계단식으로 읽혀야 한다.
- **G3.** 그룹 행은 음영이 있고 제목이 굵으며 완료/전체와 작은 진행 막대를 가진다. 이유: 그룹 진척을 행마다 센다.
- **G4.** 잎은 자기 칸(완료, Wave, 미배정, 보류) 한 곳에만 상태색 막대를 가진다. 색은 상태 표의 값이고 즉시 가능은 점선이다. 정체 wip는 막대에 `ACCENT.stale` 외곽선과 `stale_tag`가 붙는다.
- **G5.** 그룹 막대는 자식 잎의 가장 왼쪽 칸부터 가장 오른쪽 칸까지 끊김 없이 이어지고 양 끝이 둥글다. 이유: 그룹이 걸치는 기간을 본다.
- **G6.** "완료 항목 숨기기"는 기본 체크이고, 체크 상태에서 끝난 잎과 모두 끝난 그룹 행(`data-done="1"`)을 숨긴다. 이유: 남은 일이 먼저 보여야 한다.
- **G7.** 잎 행을 누르면 트리 표의 그 항목으로 이동해 선택한다(필터·접힘을 풀고). 이유: 간트에서 상세로 바로 간다.

## 5. 색

상태 표가 유일한 정본이다. DAG 카드, 간트 막대, 트리 배지 바탕, Mermaid 클래스, 범례 견본이 모두 이 값에서 나온다. 본문 글자색·회색 선 같은 중립색은 이 표에 없다.

<!-- table:status-style -->
| 상태 키 | fill | border | 라벨 | 점선 |
| --- | --- | --- | --- | --- |
| `done` | `#e7f5ec` | `#257a52` | 완료 | |
| `wip` | `#eaf1ff` | `#2454a3` | 진행 중 | |
| `open` | `#ffffff` | `#64748b` | 열림 | |
| `ready` | `#f0fdf4` | `#15803d` | 즉시 가능 | `5,3` |
| `ready_gate` | `#fff6e6` | `#b86214` | 게이트 상정 가능 | |
| `waiting_gate` | `#fff6e6` | `#b86214` | 결정 대기 | |
| `blocked` | `#fef9c3` | `#ca8a04` | 차단/보류 | |
| `failed` | `#fef2f2` | `#dc2626` | 실패 | |
| `cancelled` | `#f8fafc` | `#94a3b8` | 취소 | `4,4` |

상태 키를 고르는 규칙은 화면마다 다르다. DAG는 `done` → `failed` → `blocked` → `wip` → 게이트(`waiting_gate` 상태이거나 상정 가능이거나 종류가 `gate`) → `ready` → `cancelled` → `open` 순이고(`_dag_state`), 간트와 트리는 상태와 즉시 가능 여부만 본다. 그래서 종류가 `gate`인 열린 카드는 DAG에서만 게이트 색이다.

<!-- table:accent -->
| 키 | 색 | 쓰임 |
| --- | --- | --- |
| `stale` | `#dc2626` | 정체 wip 테두리·외곽선·꼬리표 테두리 |
| `stale_badge_fill` | `#fee2e2` | 정체 꼬리표 바탕 |
| `stale_badge_text` | `#991b1b` | 정체 꼬리표 글자 |
| `current_fill` | `#eff6ff` | 현재 Wave 열 바탕 |
| `current_group_fill` | `#dbeafe` | 현재 Wave 열의 그룹 행 칸 |
| `current_border` | `#93c5fd` | 현재 Wave 열 테두리 |
| `current_text` | `#1d4ed8` | 현재 Wave 열 머리 글자 |
| `current_header` | `#2454a3` | 간트 현재 열 머리 바탕 |
| `hold_fill` | `#fffbeb` | 보류 띠 바탕 |
| `hold_border` | `#fcd34d` | 보류 띠 점선 |
| `hold_label` | `#ca8a04` | 보류 띠 이름 글자 |
| `muted` | `#64748b` | 열 머리·그룹 막대 테두리 |
| `edge` | `#94a3b8` | 간선·그룹 막대 |
| `row_hover` | `#f8fafc` | 간트 잎 행에 마우스를 올린 바탕 |
| `subtext` | `#475569` | DAG 카드 둘째 줄 글자 |
| `box_ok_fill` | `#f0fdf4` | 불변식 통과 상자 바탕 |
| `box_ok_border` | `#86efac` | 불변식 통과 상자 테두리 |
| `box_ok_text` | `#166534` | 불변식 통과 상자 글자 |
| `box_bad_fill` | `#fef2f2` | 불변식 위반 상자 바탕 |
| `box_bad_border` | `#fca5a5` | 불변식 위반 상자 테두리 |
| `box_bad_text` | `#991b1b` | 불변식 위반 상자 글자 |
| `box_none_fill` | `#f1f5f9` | 계획 없음 상자 바탕 |
| `box_none_border` | `#cbd5e1` | 계획 없음 상자 테두리 |
| `box_none_text` | `#475569` | 계획 없음 상자 글자 |

- **C1.** 위 표와 코드의 `STATUS_STYLE`·`ACCENT`가 같다.
- **C2.** 화면이 쓰는 모든 상태색(DAG 카드, 간트 막대, Mermaid 클래스)은 표의 값이다. 표 값을 코드에 다시 적지 않는다. 이유: 색이 두 곳에 있으면 하나만 바뀐다.

## 6. 시험이 읽는 값

<!-- table:cards-rank -->
| 순서 | 상태 키 |
| --- | --- |
| 1 | `wip` |
| 2 | `ready` |
| 3 | `waiting_gate` |
| 4 | `open` |
| 5 | `failed` |
| 6 | `blocked` |

<!-- table:limits -->
| 이름 | 값 |
| --- | --- |
| `ui_string_limit` | 32 |

한도 32자는 승인된 문구 가운데 가장 긴 패널 제목 "선결조건 DAG (노드 클릭 시 선행·후속 체인 강조)"가 30자이고 "독립 활성 노드 ({n}개 · 열린 선행 간선 없음)"가 자리표시자를 두 글자로 셀 때 28자라서 정했다. 이보다 길면 설명 문장이 되기 쉽다.
