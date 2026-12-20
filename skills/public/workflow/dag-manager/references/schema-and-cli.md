# `dag-manager` 정본 스키마(v2)와 CLI 참조

정본은 저장소 안의 평문 JSON(`wbs.json`, `version: 2`) 하나다. `scripts/wbs.py`가 모든 쓰기를 임시 파일 → `os.replace`로 원자 처리하며, 검증 실패 시 기존 파일을 건드리지 않는다. (`version: 1` JSON도 읽기 호환되며, `pg_cuvs` 형식 `WBS.toml`은 `import-toml`로 바로 변환할 수 있다.)

---

## 1. JSON 스키마 (코어 + 질문별 선택 필드)

```json
{
  "version": 2,
  "meta": {
    "title": "프로젝트 WBS",
    "goal": "최종 달성 목표",
    "created_at": "2026-12-03T11:25:00+09:00",
    "updated_at": "2026-12-03T11:25:00+09:00",
    "strict_evidence": false,
    "baseline": {
      "branch": "exp/base",
      "commit": "60e3e50",
      "notes": "병렬 트랙 공통 기준선"
    },
    "exclusive_resources": {
      "prod-k3d": "운영 클러스터 (동시 배포 금지)",
      "local-pg16": "로컬 격리 PostgreSQL 16"
    },
    "probes": {
      "#202": "date -Iseconds"
    },
    "axis": ["핵심 진행 축 요약"],
    "unknowns": ["아직 확인하지 못한 전제"],
    "current_wave": 0,
    "decision_wait_ids": ["W-release-1"]
  },
  "nodes": [
    {
      "id": "1",
      "title": "Phase 1: 공통 기준선",
      "kind": "group"
    },
    {
      "id": "1.1",
      "title": "공통 도구 안정화 및 기준선 고정",
      "kind": "merge",
      "status": "done",
      "after": [],
      "owner": "codex:sol-high",
      "cross_verify": true,
      "verifier": "antigravity:neon-high",
      "workspace": "wt/base",
      "workspace_mode": "write",
      "commit": "60e3e50",
      "evidence": ["pytest 441/441 PASS", "SHA 60e3e50"]
    },
    {
      "id": "1.2",
      "title": "후속 PR (선행 head 위 겹침 착수)",
      "kind": "task",
      "status": "wip",
      "after": [
        { "id": "1.1", "type": "builds-on" }
      ],
      "owner": "#202",
      "area": "PF, DMN",
      "queue": "12b",
      "artifact": "PR-363",
      "plan_wave": 1,
      "exclusive_resources": ["local-pg16"],
      "last_activity_at": "2026-12-03T11:20:00+09:00",
      "waits_on": {
        "id": "W-release-1",
        "kind": "decision",
        "question_id": "release-behavior",
        "what": "출시 동작 변경 승인",
        "since": "2026-12-03 01:30"
      }
    }
  ]
}
```

### 상태(`status`)와 별칭

| 정식 상태 | 허용 별칭(자동 정규화) | 의미 |
| --- | --- | --- |
| `open` | `pending` | 미착수 (`ready`는 별도 상태가 아니라 조건 충족 시 자동 계산) |
| `wip` | `in_progress` | 진행 중 |
| `waiting_gate` | `dec` | HOTL 승인·설계 결정 대기 |
| `blocked` | `hold` | 외부/기술 요인으로 차단 또는 보류 |
| `failed` | — | 실패 (하위 영향 범위 자동 계산) |
| `done` | — | 완료 |
| `cancelled` | `closed` | 안 하기로 닫음 (진척률 분모에서 제외) |

### 간선 종류(`after[].type`)

`after` 항목은 문자열 `"1.1"`(기본 `requires-done`), 축약 `"1.1:builds-on"`, 또는 객체 `{"id": "1.1", "type": "builds-on"}` 모두 지원한다.

| 종류 | 착수 가능 조건 (`wip`) | 완료·게이트 가능 조건 (`done` / `waiting_gate`) |
| --- | --- | --- |
| `requires-done` *(기본)* | 선행이 `done` 또는 `cancelled` | 선행이 `done` 또는 `cancelled` |
| `builds-on` | 선행이 `wip`·`waiting_gate`·`done`·`cancelled` (head 존재 시 겹쳐 착수 가능; 이미 `wip`인 후행은 선행이 `blocked`/`failed`로 바뀌어도 정본 갱신이 막히지 않음) | 선행이 `done` 또는 `cancelled` (병합 후 rebase 완료) |
| `merge-gate` | 선행 상태 무관(언제든 착수 가능) | 선행이 `done` 또는 `cancelled` |
| `design-needs` | 선행이 `done` 또는 `cancelled` (`requires-done`과 게이팅 동일, 설계 결정 의존의 의미 구분용) | 선행이 `done` 또는 `cancelled` |

- **대칭 묶음(`bundle_group`):** "A와 B를 같이 병합"은 방향 간선이 아니라 공통 `bundle_group` 문자열로 표현한다(양방향 방향 간선 순환 오탐 방지).
- **산출물 단위 순환(`artifact`):** 같은 산출물을 `PR-251:impl`·`PR-251:merged`처럼 상태별로 나눈 경우 양쪽에 `"artifact": "PR-251"`을 달면 노드 순환 검사 외에 산출물 contracted 순환 검사가 자동 활성화된다(`artifact`가 없는 중간 노드도 보존해 우회 순환을 잡는다). 의도된 단일 병합 묶음은 같은 `allow_cycle_group`을 달아 명시 허용한다.
- **그룹 노드 제약:** 그룹 노드(`kind="group"` 또는 다른 노드의 부모)에는 `status`와 `after`를 둘 수 없으며, 다른 노드의 `after` 대상으로 지정할 수 없다.

---

## 2. 별 모양 대기(`warn`)와 활동 정체(`stale`) 규칙

### 별 모양 대기 (`wbs.py warn <wbs.json> --hours 12`)
열린 잎 노드 `X`가 아래를 모두 만족하면 경보(`exit 3`)한다.
1. 열린 잎 노드 **2개 이상**이 `after`로 `X`를 기다린다.
2. `X` 자신이 직접 `waits_on.kind ∈ {"decision", "bundle"}`를 갖거나, 열린 `after` 간선 사슬을 따라 도달한 열린 선행이 `decision`/`bundle` 대기 중이다(여러 후보가 있으면 가장 오래된 대기 기준, `--direct-only`로 직접 대기만 조회 가능).
3. `waits_on.since`로부터 경과 시간이 `--hours` 이상이다.
- `code`, `embargo`(보안 비공개 권고), `schedule`(서버·자원 큐)은 의도된 정상 대기이므로 별 모양 대기 경보에서 제외해 오경보를 막는다.
- `update`로 대기를 기록할 때 `--wait-what`/`--wait-since`는 `--wait-kind`와 함께 지정해야 하며, 노드가 `done`/`cancelled`로 전이되면 기존 `waits_on`은 자동으로 정리된다.
- 결정 응답으로 해제할 대기는 `update --wait-kind decision --wait-question-id <질문 ID>`로 연결한다. `--wait-id`를 생략하면 새 ID를 생성하며, 한 번 등록한 ID는 대기를 교체하거나 삭제한 뒤에도 다시 사용하지 못한다. `decide`는 질문 ID와 대기 ID가 모두 일치하는 대기만 해제한다.

### 정본 밖 활동 대조 (`wbs.py stale <wbs.json> --hours 2 [--run-probes]`)
- `status=wip`인 잎의 `last_activity_at`(없으면 마지막 `history.at`)을 현재 시각과 비교해 `hours` 이상 경과 시 `STALE-WIP` 경보(`exit 4`)를 낸다. `last_activity_at`과 `history`가 모두 없는 `wip` 노드도 `no_activity_timestamp` 경보로 보고한다.
- `--run-probes`를 주면 노드의 `probe_cmd` 또는 `meta.probes[owner]` 명령을 **`shell=False`**(JSON argv 배열 또는 `shlex.split`으로 파싱한 단일 명령)로 실행해 stdout 마지막 줄(ISO-8601 또는 KST `YYYY-MM-DD HH:MM`)을 최신 활동 시각으로 사용한다. 스킬은 접점만 정의하고 프로젝트가 명령(예: `["date", "-Iseconds"]`, 서버 상태 조회 스크립트, git 커밋 시각)을 등록한다.
- **프로브 실행:** 명령과 실행 범위를 검토하고 실행이 승인된 경우에만 `--run-probes`를 사용한다. 등록된 명령은 현재 권한으로 실행된다.

---

## 3. CLI 빠른 참조

`CLI`에 [WBS CLI](../scripts/wbs.py)의 절대 경로를 지정한다.

```sh
# 1) 초기화 · 메타 갱신 · TOML 임포트
python3 "$CLI" init wbs.json --title "과제명" --goal "목표" --render WBS.md --render-html WBS.html
python3 "$CLI" meta wbs.json --baseline-branch exp/base --baseline-commit 60e3e50 --add-resource prod-k3d:운영클러스터
python3 "$CLI" import-toml WBS.toml wbs.json --render WBS.md --render-html WBS.html

# 2) 그룹·노드 추가 (간선 종류·배타 자원·동적 추가 지원)
python3 "$CLI" add wbs.json --id 1 --title "Phase 1" --kind group
python3 "$CLI" add wbs.json --id 1.1 --title "기준선 고정" --kind merge --cross-verify --workspace wt/base
python3 "$CLI" add wbs.json --id 1.2 --title "후속 구현" --after "1.1:builds-on" --area PF --resources local-pg16 --dynamic

# 3) 상태 조회 · 배정 · 해제 · 충돌 · 경보 · 정체
python3 "$CLI" status wbs.json
python3 "$CLI" ready wbs.json
python3 "$CLI" unblocks wbs.json --id 1.1
python3 "$CLI" clash wbs.json
python3 "$CLI" warn wbs.json --hours 12
python3 "$CLI" stale wbs.json --hours 2

# 4) 원자 갱신 + WBS.md · WBS.html 동시 재생성
python3 "$CLI" update wbs.json --id 1.1 --status done --commit 60e3e50 \
  --verifier antigravity --evidence "pytest 49/49 PASS" \
  --render WBS.md --render-html WBS.html

# 4-1) 질문과 대기를 연결한 뒤 받은 답을 기록 (같은 전달은 같은 request-id로 재시도)
python3 "$CLI" update wbs.json --id 1.2 --wait-kind decision --wait-question-id conflict-policy \
  --wait-id W-conflict-1 --wait-what "충돌 정책" --wait-since "2026-12-18 15:00"
python3 "$CLI" decide wbs.json --question-id conflict-policy --request-id reply-conflict-1 --expected-revision 0 \
  --question "충돌 정책은" --option "A=서버 우선" --option "B=최신 우선" \
  --chosen A --comment "단순함" --affects 1.1 --resolves 1.2=W-conflict-1 --render WBS.md --render-html WBS.html

# 5) 수동 재렌더 (wbs.json 입력 시 기본 출력은 WBS.md + WBS.html, --md-only / --html-only 지원)
python3 "$CLI" render wbs.json
python3 "$CLI" render wbs.json --stale-hours 2 --now "2026-12-08 12:00"   # 정체 표시 기준·기준 시각

# 6) Wave 계획 (6절)
python3 "$CLI" plan wbs.json --width 5 --render WBS.md --render-html WBS.html
python3 "$CLI" advance wbs.json --render WBS.md --render-html WBS.html   # 거절 시 exit 5
python3 "$CLI" update wbs.json --id 1.2 --plan-wave 3                    # 직접 배치 (--clear-plan-wave로 해제)
python3 "$CLI" validate wbs.json                                         # I1~I3 포함
```

---

### 결정 기록 (`decide`, `meta.user_decisions`)

사용자가 답한 사실을 추가 전용 이력으로 남긴다. 새 항목은 `schema_version: 1`, `action`(`answer` 또는 `withdraw`), `id`(`D1`부터 자동), `at`, `question`, `chosen`, `options`, `comment`, `affects`, `source`를 사용한다. 철회 항목은 `action: withdraw`, `chosen: null`을 명시한다. `source`의 기본값 `AskUserQuestion`은 출처 표시이며 승인자 인증이나 실행 허가를 대신하지 않는다. 화면은 `WBS.md` 6절과 `WBS.html`의 결정 기록 절, 영향받는 카드의 상세 패널에 같은 이력을 보여 준다.

| 식별자 | 용도 | 규칙 |
| --- | --- | --- |
| `question_id` | 같은 질문의 응답 계보 | 질문 문구와 선택지 정의는 고정한다. 다른 질문에는 새 ID를 사용한다. |
| `request_id` | 한 응답 전달과 그 재시도 | 같은 ID·같은 내용은 원래 결정 ID를 반환한다. 같은 ID·다른 내용은 exit 2로 거절한다. |
| `revision` | 질문별 응답 판본 | 첫 응답은 1이며 명령의 `--expected-revision`은 0이다. 후속 응답·철회는 현재 판본을 전제로 1 증가한다. |
| `supersedes` | 대체하거나 철회하는 이전 결정 | 같은 질문의 최신 결정 ID여야 한다. 이전 기록은 삭제하지 않는다. |
| `waits_on.id` | 한 번 등록한 대기의 정체성 | 대기를 교체할 때 새 ID를 사용하며, 삭제한 대기의 ID도 재사용하지 않는다. 질문 ID와 함께 해제 대상을 검증한다. |

`--question-id`를 사용하는 명령에는 `--request-id`와 `--expected-revision`이 필수다. 같은 질문의 두 번째 응답부터는 `--supersedes`로 최신 결정 ID를 함께 지정하며, 오래된 판본이나 다른 질문의 결정을 가리키면 정본을 바꾸지 않고 exit 2로 거절한다. 선택지 정의는 질문별로 고정되며 후속 응답에서 `--option`을 생략하면 이전 정의를 계승한다. 단순 기록만 필요한 기존 `decide --question ... --chosen ...` 형태도 지원하지만, 요청 ID가 없는 반복 호출을 같은 전달로 추정하지 않는다.

대기를 해제하는 `--resolves`의 값은 `카드 ID=대기 ID`이며 쉼표 또는 반복 인자로 여러 대상을 지정한다. 이 명령에는 질문 ID·요청 ID·예상 판본이 필요하고, 모든 대상이 현재 그 질문에 연결된 `decision` 대기인지 확인한 뒤 한 번에 저장한다. 존재하지 않는 대기, 다른 질문의 대기, 다른 종류의 대기, 카드 ID만 지정한 이전 형태는 exit 2로 거절한다. 식별자가 없는 옛 대기를 해제하려면 먼저 질문 ID와 새 대기 ID를 부여한 대기로 등록해야 한다.

실제 해제한 대상은 `resolves` 배열에 `node_id`, `wait_id`, 삭제 전 `wait` 객체 전체로 보존하며 `affects`에도 포함한다. 단순 영향 카드와 실제 해제 대기는 이 기록으로 구분되고, 중복 대상은 정규화한다. 후속 응답과 철회는 이전 항목의 `affects`를 계승하고 새로 지정한 카드와 합치므로 과거 영향 카드에도 변경 이력이 표시된다. 동일 요청의 재시도는 현재 대기를 다시 검사하거나 지우기 전에 기존 처리 결과를 반환하므로 그 뒤 등록된 새 대기가 유지된다. 정본 저장 뒤 화면 생성에 실패했을 때도 같은 요청 ID와 내용으로 재시도하면 결정 이력을 추가하지 않고 요청한 화면을 다시 생성한다.

재시도의 동일성은 `request_fingerprint`에 저장한 정규화된 명령 입력으로 판정하며, 현재 상태에서 계승 값을 다시 계산하지 않는다. 처음 생략한 `--option`을 재시도에만 명시하면 계승 결과와 같더라도 다른 입력이므로 충돌한다. 같은 전달에는 원래 질문·선택·대상·선택지 지정 여부를 유지하며, 화면 출력 경로는 결정 입력에 포함하지 않으므로 재시도에서 바꿀 수 있다.

질문에 연결된 대기의 ID는 `meta.decision_wait_ids`에 보존한다. `update`는 현재 대기뿐 아니라 이 예약 기록과 이미 해제한 대기까지 검사하여 ID 재사용을 거절한다. 따라서 대기 A를 대기 B로 교체한 뒤 A를 다시 등록해도 이전 응답의 해제 대상을 되살릴 수 없다.

`--option`의 키는 비어 있지 않고 유일해야 하며 선택지 목록이 있을 때 `--chosen`은 그중 하나여야 한다. 정본 검증도 선택지의 타입·유일성·선택 값의 소속, 기록 시각, 영향 카드 목록과 참조, 질문별 판본·대체 관계를 검사하며 후속 항목이 이전 영향 범위를 누락하면 거절한다. 새 형식은 `schema_version`으로 식별하므로 철회 항목의 빈 선택을 옛 수입 항목으로 오인하지 않는다. `chosen`도 새 형식 표시도 없는 옛 TOML 수입 항목은 보존하며 결정 검증과 화면에서 제외한다.

### 응답 변경과 철회

후속 응답은 새 요청 ID와 현재 판본, 최신 결정 ID를 명시한다. 다음 예시는 이 질문의 최신 항목이 `D1`, 판본이 1이라고 확인한 경우이며 실제 기록의 값을 사용한다. `--withdraw`는 선택 값 대신 철회 항목을 추가하고 `--resolves` 또는 `--option`과 함께 사용할 수 없다. 질문의 최신 유효 답은 바뀌지만 과거 항목과 해제 증거는 그대로 남는다.

```sh
# D1 / revision 1의 A 응답을 B로 변경
python3 "$CLI" decide wbs.json --question-id conflict-policy --request-id reply-conflict-2 \
  --expected-revision 1 --supersedes D1 --question "충돌 정책은" --chosen B --affects 1.1,1.2

# 위 결과가 D2 / revision 2일 때 응답 철회를 기록
python3 "$CLI" decide wbs.json --question-id conflict-policy --request-id reply-conflict-3 \
  --expected-revision 2 --supersedes D2 --question "충돌 정책은" --withdraw --affects 1.1,1.2
```

질문별 상태는 최신 항목의 `action`과 `revision`으로 해석하며, 이력 전체는 삭제하지 않는다. 같은 선택을 다시 확정한 별도 응답은 새 요청 ID와 최신 판본을 명시하면 새 항목이 되지만 같은 전달의 재시도는 새 항목이 되지 않는다. 철회 뒤 다시 답할 때도 철회 항목이 최신 판본이므로 그 ID를 `--supersedes`로 참조한다.

| 현재 응답 상태 | 입력 조건 | 결과 | 대기 변화 |
| --- | --- | --- | --- |
| 미응답, 판본 0 | 새 요청의 응답, 예상 판본 0 | 판본 1의 유효 응답 | 정확히 지정한 현재 대기만 해제 |
| 유효 응답, 판본 n | 새 요청의 응답, 예상 판본 n, 최신 항목 대체 | 판본 n+1의 유효 응답 | 정확히 지정한 현재 대기만 해제 |
| 유효 응답, 판본 n | 새 요청의 철회, 예상 판본 n, 최신 항목 대체 | 판본 n+1의 철회, 유효 응답 없음 | 변경 없음 |
| 철회, 판본 n | 새 요청의 응답, 예상 판본 n, 최신 항목 대체 | 판본 n+1의 유효 응답 | 정확히 지정한 현재 대기만 해제 |
| 모든 상태 | 이미 처리한 요청 ID와 같은 내용 | 원래 결정 ID 반환, 판본 유지 | 변경 없음 |
| 모든 상태 | 같은 요청 ID의 다른 내용, 오래된 판본, 다른 질문의 대기, 유효 응답 없는 철회 | exit 2, 정본 유지 | 변경 없음 |

이 전이 모델은 하나의 쓰기 실행자가 정본 갱신을 순서대로 처리한다는 전제를 둔다. 예상 판본 검사는 읽은 정본에 대한 사전조건이며 여러 프로세스 사이의 파일 잠금이나 원자적 비교·교환을 제공하지 않는다. 파일의 원자 교체는 부분 저장을 막지만 동시 쓰기의 갱신 유실까지 막지는 않는다.

결정의 변경·철회는 응답 이력의 효력을 표현하며 이전에 해제한 대기를 자동 복원하지 않는다. `decide`는 카드의 `status`, `approved_by`, `evidence`를 변경하지 않으며 게이트 완료에는 별도의 `update`가 필요하다. 실행 중인 작업의 중단, 완료 결과의 재검증, 승인 철회와 대상 판본 재승인은 오케스트레이터가 실제 상태와 증거를 확인해 별도로 처리한다. 이미 발생한 외부 효과를 응답 기록만으로 되돌렸다고 간주하지 않는다.

`waits_on`은 대기 설명과 준비 목록의 순위에 쓰이며 강제 착수 차단 조건은 아니다. 따라서 대기를 지워도 `blocked` 카드는 그대로이고, `open` 카드의 준비 집합은 그대로인 채 순위만 바뀔 수 있다. `unblocks`는 지정 카드의 완료가 후속 준비 집합에 미치는 차이를 계산하며 결정에 의한 대기 삭제 이력을 반환하지 않는다. 승인 거절을 `cancelled`로 자동 치환해서도 안 되며, 기존 간선 규칙은 취소된 선행도 완료 조건을 충족한 것으로 취급한다.

## 4. TOML 임포트가 보존하는 것 (2026-12-03 보완)

`import-toml`은 v2 스키마가 이름 붙이지 않은 기록도 버리지 않는다. 옮긴 뒤 원본을 지워도 정보가 남게 하려는 것이다.

| 원본 (`WBS.toml`) | 옮겨지는 곳 |
| --- | --- |
| `[[item]].backlog` | 노드 `refs` (문자열 목록) |
| `[[item]].note` | 노드 `notes` |
| `status = "hold"` | `status = "blocked"` + `hold = true` (사용자가 일부러 보류한 것과 외부 차단을 구분) |
| 그 밖의 항목 필드 | 노드 `extra` |
| `[queue_meta]`의 `areas` 밖 필드(`intro`, `rules`, `lane_notes`) | `meta.queue_meta` |
| `[[merge]]` | `meta.merges` |
| `[[user_decision]]` | `meta.user_decisions` |
| `[meta]`의 그 밖 필드, 모르는 최상위 절 | `meta.extra` |

## 5. 단계로 `ready` 좁히기

`phase`가 있는 정본에서는 지금 구간의 일만 볼 수 있다. 단계가 다른 노드는 선행 간선이 없어도 지금 시작할 일이 아닌 경우가 많다.

```sh
python3 "$CLI" ready wbs.json --phase S        # 단기만
python3 "$CLI" ready wbs.json --phase S,M1     # 단기와 중기 1
```

### `ready` 순서

`ready`, `ready --json`, `status`, `WBS.md`, `WBS.html`의 "지금 착수할 일"은 같은 순서를 쓴다.

1. 기다리는 것(`waits_on`)이 없는 카드가 먼저다.
2. 남은 사슬이 긴 카드가 먼저다. 남은 사슬은 그 카드가 풀어 주는 미완료 후속 가운데 가장 긴 사슬의 카드 수다. 끝난(`done`) 카드는 세지 않고 취소된 카드에서 사슬이 끊긴다. 시간·가치 추정은 쓰지 않는다.
3. 같으면 Wave가 앞선 카드가 먼저다. 저장된 `plan_wave`를 쓰고, 없으면 화면용으로 계산한 Wave를 쓰며, 둘 다 없는 카드(보류 등)는 맨 뒤다. 계획이 저장되지 않아도 동작한다.
4. 그래도 같으면 위상 순서, 그 안에서는 WBS 순서다.

게이트는 `ready_gates`로 따로 나오고 같은 규칙으로 정렬된다. 기본 텍스트 출력은 예전처럼 줄마다 ID 하나이고 순서만 바뀌었다. 사슬 길이는 `--chain`(줄마다 `ID<탭>뒤 사슬 N`)이나 `--json`의 `ready_chain`(ID → 수)으로 본다. 정렬은 집합을 바꾸지 않는다. 게이트 분리, 점유 자원 대기(`waiting_resource`), 동시 착수 충돌(`mutual_conflicts`)은 그대로다.

한계: 카드 수만 세므로 이슈 #68의 예(A=1, B=5, C=10이 A 뒤, D=5)에서 A가 끝난 뒤 사슬이 같은 C와 D 가운데 긴 C를 먼저 고르지 못한다. 시간 추정이 없기 때문이다.

**Wave는 배정을 막지 않는다.** 착수 가능 여부는 간선과 점유 자원만 보고 `plan_wave`를 보지 않으며, 순서에서는 사슬 길이가 같을 때만 Wave를 본다. Wave는 폭을 맞춘 화면 계획이고, Wave를 확인하는 것은 `advance`뿐이다.

## 6. Wave 계획 (`plan_wave` · `meta.current_wave`)

선택 기능이다. 두 필드가 모두 없는 기존 정본은 그대로 읽히고 검증된다.

| 필드 | 위치 | 뜻 |
| --- | --- | --- |
| `plan_wave` | 잎 노드, 0 이상 정수 | 이 카드를 하기로 한 Wave. 그룹 노드에는 둘 수 없다 |
| `meta.current_wave` | 0 이상 정수, 기본 0 | 지금 Wave. `advance`만 올린다 |

둘 중 하나라도 있으면 계획이 저장된 것으로 본다.

### 화면의 Wave 번호

- **저장된 값이 우선이다.** 카드에 `plan_wave`가 있으면 그 값을 그대로 쓴다.
- **저장된 값이 없는 카드는 `plan`과 같은 배치(폭 5)를 메모리에서 계산해 보여 준다.** `render`·`status`는 파일을 바꾸지 않는다. 계획이 전혀 없으면 위 상자가 "계획 미저장 · 화면용 배치(폭 5)"이고 불변식 검사는 꺼진다. 일부만 저장돼 있으면 나머지 열린 카드만 같은 배치로 채우고(저장된 카드는 옮기지 않는다) I3이 그 카드를 알린다.
- 화면에 평평한 Wave 0 대체는 없다. 끝난 선행만 세어 번호를 매기던 이전 방식은 폐기했다.
- `done`·`cancelled` 카드는 Wave에 속하지 않는다. DAG에는 "완료된 선행" 열, WBS 간트에는 `완료` 열에 둔다.
- `blocked`·`failed` 카드는 Wave에 속하지 않는다. DAG에서는 끝나지 않은 선행 다음 열에 흐름 안으로 두고, WBS 간트에는 `Wave 미배정` 열에 둔다.
- `status --json`의 `wave_of`·`waves`는 상태와 무관한 구조상 깊이(모든 선행 기준)다. 잔여 크리티컬 패스의 동률 판정이 이 값을 쓰므로 일부러 바꾸지 않았다. 화면의 Wave는 `plan` 키(`wave_of`, `by_wave`, `hold`, `violations`, `current`, `stored`, `width`, 그리고 저장값 없이 화면용으로만 배치된 카드 `unplanned`)에 있다.

### `plan` — 폭 제한 배치

`wbs.py plan FILE [--width N]` (기본 5)은 끝나지 않았고 보류가 아닌 잎 중 `plan_wave`가 없는 카드에만 값을 준다.

1. 카드마다 Coffman–Graham 라벨을 단다. 후속이 없는 카드부터 번호를 받고, 후속의 라벨 목록이 사전순으로 작은 카드가 먼저 받으며, 같으면 트리 순서가 앞선 카드가 큰 라벨을 받는다.
2. 큰 라벨부터 놓는다. 카드는 `meta.current_wave` 이상이고 열린 선행의 `plan_wave`보다 뒤이며, 열린 카드가 `width`장 미만인 가장 이른 Wave로 간다.
3. `wip` 카드는 폭과 상관없이 선행이 허용하는 가장 이른 Wave(보통 현재 Wave)에 놓는다. `waiting_gate` 카드는 폭을 센다.
4. 보류 카드를 직접·간접으로 기다리는 열린 카드는 다른 모든 계획 Wave 뒤에 놓는다. 할 일이므로 계획에서 빼지 않는다.
5. 기존 `plan_wave`는 옮기지 않는다. 다시 실행해도 새 배정이 없으면 파일을 쓰지 않는다. 처음 실행하면 `meta.current_wave: 0`을 기록한다.

`add`·`update`는 불변식이 깨져도 쓰기를 막지 않고 stderr에 `[주의]`로 알린다. 카드를 추가하거나 보류를 풀면 `plan`을 다시 실행한다.

### `advance` — 현재 Wave 올리기

`wbs.py advance FILE`은 `status`가 `open`(미착수)이고 `plan_wave <= current_wave`인 카드가 없을 때만 `meta.current_wave`를 1 올린다. 있으면 파일을 바꾸지 않고 그 카드를 stderr에 나열한 뒤 **exit 5**로 끝난다. `wip`·`waiting_gate`·`blocked`·`done` 카드는 막지 않는다. 계획이 없으면 exit 2다.

### 불변식 (`validate`가 검사하고 화면 위쪽 상자에 표시)

| 번호 | 내용 |
| --- | --- |
| I1 | 미착수(`open`) 카드가 `current_wave`보다 앞선 `plan_wave`에 없다 |
| I2 | 끝나지 않고 보류가 아닌 선행은 후행보다 작은 `plan_wave`를 가진다 |
| I3 | 계획이 있으면, 끝나지 않고 보류가 아닌 모든 잎이 `plan_wave`를 가진다 |

- 필드 형식(0 이상 정수, 그룹 금지)은 기존 검사처럼 오류이며 모든 쓰기 명령이 거절한다.
- I1~I3은 **`validate` 명령에서만 실패(exit 2)**한다. 쓰기 명령이 막히면 카드를 추가하거나 보류를 풀어 계획을 고치는 일 자체가 불가능해지기 때문이다. `status`·`render`는 위반을 표시만 한다.
- 계획이 없으면 I1~I3은 비어 있다.

### 화면

승인된 화면 설계(절 순서, 문자열, 색, 규칙 번호)는 [화면 설계 규칙](view-design.md)이 정본이다. 화면을 바꾸는 변경은 사용자 승인을 받는다.

- `WBS.html`: 머리의 메뉴로 두 보기를 오간다. 진행 보드는 KPI, 지금 착수할 일, WBS 간트 순이고, DAG·상세는 DAG(기본 펼침, 불변식 상자 포함), 계층 트리, 기준 축·경보 순이다. 기본은 진행 보드이고 주소 끝 `#dag`로 DAG·상세를 연다. 프로젝트 페이지가 자기 메뉴로 감싸 iframe에 넣으면 머리 없이 DAG·상세로 열린다. KPI는 많아야 다섯 장(진척률, 즉시 착수 가능, 진행 중, 승인 대기, 막힌 일)이고, 막힌 일 카드는 합계 아래에 이유별(결정·일정·코드 반영·막힘·보류·실패) 수를 한 줄로 보여 준다. 카드 배지는 막힌 카드의 이유 라벨을 쓴다. "지금 착수할 일"은 `ready` 카드와 상정할 수 있는 게이트를 모아 보여 주고, 누르면 DAG에서 그 카드를 선택한다. 간트는 `완료 | W0 … Wn | Wave 미배정` 열에 카드를 막대로, 그룹을 자식 범위의 가는 막대로 그린다. 끝난 항목은 기본으로 숨기며(체크박스) 행을 누르면 트리의 그 항목으로 이동한다.
- `WBS.md`: Wave 배치 표와 같은 구조의 간트 표(텍스트 막대)를 낸다.
- **이해 확인:** 완료 카드가 있고 `learn_mode`가 `off`가 아니면 진행 보드 간트 아래에 이해 확인 절(네 상태의 개수와 재확인 대상·미확인 카드), 카드 상세에 이해 절, `WBS.md`에 7절 표가 생긴다(화면 규칙 K1~K3).
- **정체 wip:** `stale`과 같은 기준(`render --stale-hours`, 기본 2시간)으로 진행 보드 KPI 진행 중 카드의 빨간 줄("정체 의심 N", 정체가 있을 때만), DAG 카드의 "정체 Nh" 꼬리표, 맨 아래 경보에 표시하고 간트 막대에는 툴팁으로만 남긴다. `last_activity_at`과 이력이 모두 없는 wip도 "활동 시각 없음"으로 표시한다. 화면 생성은 probe를 실행하지 않는다.

## 7. 이해 확인 (`learn`)

완료된 잎 카드에만 기록한다. 기록이 없으면 미확인이다. 진행·`ready`·게이트·`advance`는 이 기록을 읽지 않는다.

```json
"meta": {"learn_mode": "manual", "learn_recheck_days": 7},
"learn": {
  "state": "confirmed",
  "check": {"at": "...", "question": "...", "options": {"a": "...", "b": "..."}, "chosen": "a", "answer": "b", "correct": false},
  "notes": {
    "what": {"said": "사용자의 원래 말", "text": "다듬은 문장"},
    "why": {"said": "...", "text": "..."},
    "else": {"said": "...", "text": "..."}
  },
  "recheck": {"at": "...", "question": "...", "options": {}, "chosen": "b", "answer": "b", "correct": true}
}
```

- `meta.learn_mode`: `card` / `wave` / `manual`(기본) / `off`. `off`면 대기 목록이 비고 기록 명령은 exit 2다.
- `state`: `confirmed` 또는 `skipped`(`{"state": "skipped", "at": ...}`). `notes.else`는 선택이다. 틀린 `recheck`에는 `correction`이 필수다.
- `validate`는 위 형식과 `correct == (chosen == answer)`를 검사한다.

```sh
python3 "$CLI" learn <wbs.json>                       # 모드, 미확인·재확인 대상·확인·건너뜀
python3 "$CLI" learn <wbs.json> --id 1.2 --question "..." --option a=... --option b=... --chosen a --answer b \
  --what-said "..." --what "..." --why-said "..." --why "..." [--else-said "..." --else "..."]
python3 "$CLI" learn <wbs.json> --id 1.2 --skip | --unskip
python3 "$CLI" learn <wbs.json> --id 1.2 --recheck --question "..." --option ... --chosen b --answer b [--correction "..."]
python3 "$CLI" meta <wbs.json> --learn-mode card --learn-recheck-days 7
```

이미 확인한 카드의 재확인은 한 번이고, 완료되지 않은 카드나 잘못된 키는 파일을 바꾸지 않고 exit 2다.
