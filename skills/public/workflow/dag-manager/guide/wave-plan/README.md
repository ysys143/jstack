# Wave 계획 샘플 — 절반쯤 끝난 정본

가상 제품(Lumen 노트 2.0, 잎 59개)의 정본을 두 상태로 보여 줍니다. 실제 프로젝트 데이터가 아닙니다. 절반쯤(26/59) 끝났고, 간선 없는 열린 카드가 여럿이며, 차단 5장이 각각 후행 카드를 막고, 진행 중 4장 가운데 2장(`2.6`, `4.5`)이 이틀 가까이 활동이 없고, 결정 대기 게이트가 3장 있습니다.

| 상태 | 정본 | 화면 | 보는 곳 |
| --- | --- | --- | --- |
| 전: 계획 없음 | [before/wbs.json](before/wbs.json) | [WBS.md](before/WBS.md) · [WBS.html](before/WBS.html) | 남은 열린 카드 18장이 Wave 0 한 열에 쌓인다 |
| 후: `plan` 실행 뒤 | [after/wbs.json](after/wbs.json) | [WBS.md](after/WBS.md) · [WBS.html](after/WBS.html) | Wave마다 5장 이하, 현재 Wave 0 표시, 차단 카드는 아래 보류 띠 |

화면은 모두 CLI가 만든 것이고, 스크린샷의 디자인은 사용자가 승인해 [화면 설계 규칙](../../references/view-design.md)으로 고정했습니다. 두 화면의 정체 표시는 기준 시각을 `2026-12-08 21:00`으로 고정했습니다.

```sh
CLI=$(python3 -c 'from pathlib import Path; print(Path("scripts/wbs.py").resolve())')   # dag-manager 스킬 폴더에서
cp guide/wave-plan/before/wbs.json /tmp/wbs.json
python3 "$CLI" plan /tmp/wbs.json --width 5
python3 "$CLI" render /tmp/wbs.json --now "2026-12-08 21:00"
```

`after/wbs.json`의 `meta.updated_at`은 `plan`을 실행한 시각이라 다시 만들면 달라집니다.

## 무엇을 볼 것인가

**1. 전과 후의 DAG** ([전](screenshots/before-dag.png) · [후](screenshots/after-dag.png))

- 전: 진행 중 카드 `2.6`은 구조상 깊이로는 Wave 2지만(`status --json`의 `wave_of`) 선행이 모두 끝났으므로 화면에서는 Wave 0이다. 끝난 선행은 왼쪽 "완료된 선행" 열로 빠진다.
- 후: Wave 0에는 진행 중 4장과 가장 긴 사슬의 머리 `2.7`이 있다. 진행 중 카드는 폭과 상관없이 현재 Wave에 놓인다. 이어서 Wave 1~5가 5장 이하로 채워지고, 차단 카드 5장에 기대는 후행 5장(`3.2.6` 등)은 마지막 Wave 5에 모인다.
- 맨 위 상자는 `현재 Wave 0 · 불변식 통과`다. 계획이 없는 전 화면에서는 회색 상자다.
- 빨간 테두리와 `정체 59.5h` 표시가 `2.6`과 `4.5`에 붙는다. KPI에도 `정체 의심 2/4`가 뜬다.

**2. WBS 간트** ([후](screenshots/after-wbs.png))

번호 순서로 들여 쓴 행, 오른쪽에 `완료 | W0 … W5 | 보류` 열, 현재 Wave 열은 강조된다. 카드는 상태 색 막대, 그룹은 자식 범위를 덮는 가는 막대다. 체크박스 "완료 항목 숨기기"가 기본으로 켜져 있고, 행을 누르면 아래 트리의 그 항목으로 이동한다.

## `advance` 시연

현재 Wave 0에는 아직 시작하지 않은(`open`) 카드가 `2.7` 하나 남아 있다. 실제 출력이다.

```text
$ python3 "$CLI" advance wbs.json; echo "exit=$?"
거절: 현재 Wave 0 이하에 미착수(open) 카드가 남아 있습니다.
  - 2.7 (Wave 0): 재시도 · 백오프
exit=5

$ python3 "$CLI" update wbs.json --id 2.7 --status wip --owner lane-sync
갱신 완료: 2.7 -> wip

$ python3 "$CLI" advance wbs.json; echo "exit=$?"
현재 Wave: 0 -> 1
exit=0
```

이어서 `validate`는 `Wave 계획: 현재 Wave 1 · 불변식 통과`를 낸다. 진행 중 카드 4장이 있는 Wave 0는 화면에서 `(지남)`으로 표시된다.

## 이 샘플이 보여 주지 않는 것

- 배치가 옳은지는 보여 주지 않는다. 예를 들어 사람 결정 게이트 `1.9`는 폭 규칙 때문에 Wave 2에 놓였다. 사람을 일찍 불러야 하면 지휘자가 `update --plan-wave`로 옮긴다.
- 정체한 레인이 죽었는지는 보여 주지 않는다. 표시는 확인할 대상을 알릴 뿐이다.
