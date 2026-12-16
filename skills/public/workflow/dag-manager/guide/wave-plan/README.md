# Wave 계획 샘플 — 절반쯤 끝난 정본

가상 제품(Lumen 노트 2.0, 잎 59개)의 정본을 세 화면으로 보여 줍니다. 실제 프로젝트 데이터가 아닙니다. 절반쯤(26/59) 끝났고, 간선 없는 열린 카드가 여럿이며, 차단 5장이 각각 후행 카드를 막고, 진행 중 4장 가운데 2장(`2.6`, `4.5`)이 이틀 가까이 활동이 없고, 결정 대기 게이트가 3장 있습니다. 화면의 디자인은 사용자가 승인해 [화면 설계 규칙](../../references/view-design.md)으로 고정했습니다.

| 화면 | 정본 | 만든 코드 | 보는 곳 |
| --- | --- | --- | --- |
| 전 | [before/wbs.json](before/wbs.json) | **jstack 0.0.10 렌더러**(64bed93) | [WBS.md](before/WBS.md) · [WBS.html](before/WBS.html) · [그림](screenshots/before-dag.png) |
| 중 | 같은 `before/wbs.json`, 계획 미저장 | 새 렌더러 | [WBS.md](computed/WBS.md) · [WBS.html](computed/WBS.html) · [그림](screenshots/computed-dag.png) |
| 후 | [after/wbs.json](after/wbs.json)(`plan` 저장) | 새 렌더러 | [WBS.md](after/WBS.md) · [WBS.html](after/WBS.html) · [DAG](screenshots/after-dag.png) · [간트](screenshots/after-wbs.png) |

## 전: 0.0.10 렌더러

`before/WBS.md`와 `before/WBS.html`은 새 코드가 아니라 0.0.10 렌더러가 만들었습니다. 새 코드로 다시 만들면 "중" 화면이 되므로 시험은 이 두 파일을 다시 생성하지 않습니다. 대신 이 파일이 0.0.10 형식이고(새 렌더러의 `id="dagPanel"`이 없음) 그 안의 Wave가 구조상 깊이와 같은지 확인합니다. 만든 명령은 다음과 같습니다.

```sh
OLD=$(mktemp -d)
for f in wbs render_views; do
  git show 64bed93:skills/public/workflow/dag-manager/scripts/$f.py > "$OLD"/$f.py; done
python3 "$OLD"/wbs.py render guide/wave-plan/before/wbs.json \
  --md guide/wave-plan/before/WBS.md --html guide/wave-plan/before/WBS.html
```

화면에서 볼 것(DAG, 활성 노드만 보기):

- Wave는 끝난 카드까지 센 구조상 깊이다. 열 구성은 Wave 0이 15장(완료 6장 포함), Wave 1이 11장, Wave 2가 9장, 3이 5장, 4가 2장, 5가 1장이다.
- 선행이 모두 끝난 진행 중 카드 `2.6`이 Wave 2에 걸려 있다.
- 열마다 카드 수 제한이 없고, 차단 카드 5장이 행동할 수 있는 카드 사이에 섞여 있으며, 끝난 카드와 열린 카드가 한 열에 있다. 현재 Wave도 정체 표시도 없다.

## 중: 새 렌더러, 계획 미저장

같은 `before/wbs.json`을 새 렌더러로 그린 것입니다. 정본에 계획이 없어도 `plan`과 같은 배치(폭 5)를 메모리에서 계산해 보여 줍니다. 파일은 바뀌지 않습니다.

- 위 상자가 "계획 미저장 · 화면용 배치(폭 5)"(회색)이고 현재 Wave 표시와 불변식 검사는 없다.
- WBS 최상위 그룹마다 가로 레인이 생기고, 레인 안에서 왼쪽부터 완료된 선행, Wave 0~5 순으로 흐른다. Wave마다 5장 이하이고 진행 중 4장은 Wave 0에 있다.
- 끝난 선행은 각 레인 왼쪽 열에 한 줄짜리 초록 카드로 묶이고, 묶음마다 이어지는 카드로 선이 하나씩 나간다. 처음에는 전체 보기로 열리고, 간접 선행은 직접 선행 아래의 "간접 선행 n" 줄로, 단독 완료는 레인 아래의 "단독 완료 n" 줄로 접혀 있다. 줄을 누르면 펼쳐진다. "활성 노드만" 단추를 누르면 직접 선행만 남고 접은 줄도 숨는다.
- 차단 5장은 흐름 안, 끝나지 않은 선행 다음 열에 놓이고, 그것들을 기다리는 후행 5장은 마지막 Wave 5에 모여 굵은 호박색 선으로 이어진다.
- `2.6`과 `4.5`는 정체 상태라 진행 보드 KPI 진행 중 카드 아래에 빨간 "정체 의심 2" 줄이 나오고 DAG 카드 상태 배지 왼쪽에 "정체 Nh" 꼬리표가 붙는다. 간트 막대에는 따로 표시하지 않는다(정체 시간은 툴팁). 맨 아래 경보에도 나온다.

## 후: `plan`을 저장한 정본

```sh
CLI=$(python3 -c 'from pathlib import Path; print(Path("scripts/wbs.py").resolve())')   # dag-manager 스킬 폴더에서
WORK=$(mktemp -d)
cp guide/wave-plan/before/wbs.json "$WORK"/wbs.json
python3 "$CLI" plan "$WORK"/wbs.json --width 5
python3 "$CLI" render "$WORK"/wbs.json --now "2026-12-08 21:00"
```

"중"과 같은 배치가 `plan_wave`로 저장되고, 위 상자는 `현재 Wave 0 · 불변식 통과`(초록)가 되며 현재 Wave 0 열이 강조됩니다([그림](screenshots/after-dag.png)). 페이지 머리의 메뉴로 진행 보드와 DAG·상세를 오가고, 처음에는 진행 보드가 열립니다. 진행 보드 맨 위 요약 카드는 진척률, 즉시 착수 가능, 진행 중, 승인 대기, 막힌 일 다섯 장이고, 막힌 일 5 아래에 "결정 2 · 일정 3"이 옅게 나오며, 그 아래 "지금 착수할 일"에 착수 가능한 11장이 남은 사슬이 긴 카드부터, 같으면 현재 Wave에 가까운 카드부터 모이고 카드마다 "뒤 사슬 N"이 옅게 붙습니다([그림](screenshots/after-top.png)). 착수 가능한 카드가 하나도 없으면 그 아래에 다른 일을 막고 있는 막힌 카드가 "먼저 풀어야 할 막힘"으로 모이고, 카드마다 기다린 날수와 "풀리면 → 다음 카드"가 붙습니다(이 샘플에는 착수 가능한 카드가 있어 나오지 않습니다). 항목을 누르면 DAG·상세로 넘어가 그 카드가 선택됩니다. 카드를 누르면 오른쪽 상세 패널에 상태 요약과 앞뒤 흐름이 나오고, 보드는 가려지지 않도록 좁아집니다. WBS 간트([그림](screenshots/after-wbs.png))는 번호 순서로 들여 쓴 행, 오른쪽에 `완료 | W0 … W5 | Wave 미배정` 열이 있고 카드는 상태 색 막대, 그룹은 자식 범위를 덮는 가는 막대입니다. 무엇을 기다리는 카드는 상태 옆에 날수("일정 대기 · 3일째"), 그 아래에 기다리는 내용이 옅게 나옵니다. "완료 항목 숨기기"가 기본으로 켜져 있고 행을 누르면 아래 트리의 그 항목으로 이동합니다. `after/wbs.json`의 `meta.updated_at`은 `plan`을 실행한 시각이라 다시 만들면 달라집니다. "중"과 "후"의 새 화면은 CLI가 만든 것이고 기준 시각을 `2026-12-08 21:00`으로 고정했으며, 시험이 다시 만들어 커밋된 파일과 같은지 확인합니다.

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

이어서 `validate`는 `Wave 계획: 현재 Wave 1 · 불변식 통과`를 냅니다. 진행 중 카드 4장이 있는 Wave 0는 화면에서 `(지남)`으로 표시됩니다.

## 이 샘플이 보여 주지 않는 것

- 배치가 옳은지는 보여 주지 않는다. 예를 들어 사람 결정 게이트 `1.9`는 폭 규칙 때문에 Wave 2에 놓였다. 사람을 일찍 불러야 하면 지휘자가 `update --plan-wave`로 옮긴다.
- 정체한 레인이 죽었는지는 보여 주지 않는다. 표시는 확인할 대상을 알릴 뿐이다.
