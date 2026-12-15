# dag-manager 사용 안내

API 구현을 맡은 워커가 완료를 보고했습니다. 화면 구현은 아직 진행 중입니다. 지금 통합 검증을 배정해도 될까요? `dag-manager`는 작업 상태와 선행 관계를 읽어 **지금 배정할 일, 아직 기다리는 일, 승인이 필요한 일**을 계산합니다. 조율 담당자는 여러 세션의 진행 보고를 대조한 뒤 필요한 상태만 `wbs.json`에 기록하면 됩니다.

| 조율할 때 생기는 질문 | 샘플에서 확인하는 동작 |
| --- | --- |
| 지금 누구에게 일을 줄 수 있나요? | CSV 열 구성이 확정되면 `ready`에 API와 화면 구현이 함께 나옵니다. 두 작업을 동시에 배정할 수 있습니다. |
| API가 끝났는데 검증도 시작할 수 있나요? | API만 완료하면 화면 작업이 남습니다. 두 작업이 모두 완료되면 `ready`에 통합 검증이 나옵니다. |
| 검증이 끝나면 바로 배포할 수 있나요? | 검증 완료 후 배포 승인 게이트가 열립니다. 승인자와 근거가 없는 완료 전이는 거부되고, 승인 기록을 남긴 뒤 배포가 착수 가능해집니다. |
| 다른 세션이 인수하면 어디서 시작하나요? | 같은 `wbs.json`에서 생성한 WBS에 담당자, 완료 증거, 현재 배정 후보가 함께 표시됩니다. |

WBS는 **무슨 일을 해야 하는지**를 계층으로 보여주고, DAG는 **어떤 일이 무엇을 기다리는지**를 연결합니다. 둘을 같은 정본에서 갱신하므로 작업을 다시 나누거나 순서를 바꿨을 때도 Markdown과 HTML을 함께 재생성할 수 있습니다. 프로젝트에 따라 코드 영역 겹침과 공유 자원 점유도 점검할 수 있습니다. 실제 배정과 배포는 팀의 기존 절차를 따릅니다.

jstack 0.0.6의 Claude Code나 Codex에서 `jstack:dag-manager`를 명시 호출하세요. WDL 0.9.21에서는 `wdl:dag-manager`를 사용합니다. [jstack 릴리즈](https://github.com/ysys143/jstack/releases/tag/v0.0.6) · [WDL 릴리즈](https://github.com/WeDataLab-AI-Lab/claude-plugins/releases/tag/v0.9.21)

## 샘플 — 관리자 CSV 내보내기

CSV 열 구성을 확정한 뒤 API와 화면을 동시에 구현합니다. 두 구현이 모두 끝나면 통합 검증을 시작합니다. 검증 결과를 검토하고 배포 승인을 기록하면 배포가 착수 가능해집니다. 아래 승인과 상태는 설명을 위한 가상 기록입니다.

```mermaid
flowchart TD
    columns{"1.1 CSV 열 확정 · 완료"}
    api["2.1 CSV API · 착수 가능"]
    ui["2.2 다운로드 화면 · 착수 가능"]
    verify["3.1 통합 검증"]
    approval{"3.2 배포 승인"}
    deploy["3.3 배포"]
    columns --> api
    columns --> ui
    api --> verify
    ui --> verify
    verify --> approval
    approval --> deploy
```

[샘플 WBS](WBS.md)에서 담당자, 선행 작업, 승인 기록을 확인할 수 있습니다. [실행용 정본](wbs.json)은 같은 예제의 입력 파일입니다.

## 직접 확인하기

jstack 저장소 루트에서 Python 3.10 이상으로 아래 명령을 실행합니다. 설치된 플러그인으로 실행할 때는 `CLI`에 스킬의 `scripts/wbs.py` 절대 경로를 지정하세요.

```sh
CLI="$PWD/skills/public/workflow/dag-manager/scripts/wbs.py"
SAMPLE="$PWD/docs/dag-manager-guide/wbs.json"
python3 "$CLI" validate "$SAMPLE"
python3 "$CLI" ready "$SAMPLE"
```

처음에는 `2.1`과 `2.2`가 착수 가능합니다. 상태 전이를 따라가려면 샘플을 임시 디렉터리에 복사합니다.

```sh
DEMO=$(mktemp -d)
cp "$SAMPLE" "$DEMO/wbs.json"
python3 "$CLI" update "$DEMO/wbs.json" --id 2.1 --status done
python3 "$CLI" ready "$DEMO/wbs.json"  # 화면 구현만 남음
python3 "$CLI" update "$DEMO/wbs.json" --id 2.2 --status done
python3 "$CLI" ready "$DEMO/wbs.json"
python3 "$CLI" render "$DEMO/wbs.json"
```

이제 `3.1`이 착수 가능하고, 임시 디렉터리에 `WBS.md`와 `WBS.html`이 생성됩니다. 실제 프로젝트에서는 통합 검증 노드에 실행 결과를, 승인 노드에 승인자와 승인 기록을 남겨야 합니다. `validate`는 정본의 구조와 조건을 검사합니다. 구현 결과와 계획에 빠진 일은 검토자가 확인합니다.

검증까지 끝난 상황을 가정해 배포 승인도 확인할 수 있습니다. 아래는 샘플 기록이며 실제 배포는 실행하지 않습니다.

```sh
python3 "$CLI" update "$DEMO/wbs.json" --id 3.1 --status done --evidence "샘플 CSV 열과 다운로드 동작 확인"
python3 "$CLI" ready "$DEMO/wbs.json"  # 3.2 승인 게이트 확인
python3 "$CLI" update "$DEMO/wbs.json" --id 3.2 --status done --approved-by "제품 담당" --evidence "샘플 배포 승인"
python3 "$CLI" ready "$DEMO/wbs.json"  # 3.3 배포 착수 가능
```
