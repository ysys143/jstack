# jstack Antigravity CLI 반영계획

기준은 `ysys143/agy`의 `3d5750dc16eb5de26b2052a4eb34eddbb4a82d6a`와 macOS `agy 1.5.22`다. 검토 시작 시 이 워크트리와 초안이 가리킨 기본 체크아웃은 같은 커밋이며 둘 다 깨끗했다. 이 문서는 구현 전 설계안이다.

## 타당성 평가

**수정 후 채택.** 공용 번들 하나를 유지하고, AGY 상태줄은 네이티브 입력을 사용하며, `check-ai`와 타 호스트 위젯은 `agy usage --json`으로 계정 쿼터를 읽는 방향이 타당하다. 기존 빌드에 호스트별 매니페스트·엔트리·훅 등록 경계가 있고, 기존 dashboard에는 재사용할 설치 소유권 점검과 사용량 표시 경로가 있다. [패키지 생성](../../../packaging/build.ts#L159), [상태줄 설치기](../../../skills/public/operations/dashboard/scripts/install-statusline.mjs#L308), [AGY 상태줄 명세](https://antigravity.google/docs/cli/statusline/)

| 쟁점 | 확인한 근거와 반영 판단 |
| --- | --- |
| 단일 번들 | 임시 번들에서 Claude 에이전트를 하위 디렉터리에 두면 AGY 에이전트 집계가 1에서 0으로 줄었다. AGY 루트 `hooks.json`은 인식됐고, `hooks/hooks.json`은 타 호스트 파일 경고 한 건을 내어 strict 종료 코드가 1이었다. 이 파일은 Claude 기본 로딩과 Codex 명시 등록이 공유한다. 루트 `AGENTS.md`도 별도 경고가 나므로 payload에 남기고, 기존 호스트에서 설치 루트 파일 소비 여부를 확인한다. [현재 패키지 계약](../../../packaging/build.ts#L21), [Google 멀티도구 검증 안내](https://antigravity.google/docs/build-plugins/#warnings-in-multi-tool-repositories) |
| 스킬 수와 용량 | 카탈로그는 공개 워크플로 **44개**, 네이티브 별칭 **`author` 1개**, 지원 스킬 **9개**다. 현재 export를 그대로 쓰면 네이티브 엔트리는 **45개**다. `agy plugin validate --strict --json`은 합성 스킬의 frontmatter 이후 본문 24,000바이트에 종료 코드 0, 24,001바이트에 종료 코드 1을 반환했다. `svg-diagram` 원본 전체가 25,929바이트이므로 생성 헤더까지 포함해 다시 잰다. 20,000토큰은 전체 활성 커스터마이제이션의 별도 예산이다. [카탈로그](../../../contracts/skill-catalog.json), [export 함수](../../../runtime/skill_catalog.ts#L114), [AGY 스킬 한도](https://antigravity.google/docs/skills/#size-limits-and-token-budgets) |
| 명시 호출 정책 | `disable-model-invocation: true`가 있는 합성 엔트리는 검증기에 통과했다. 이 결과가 증명하는 것은 형식 수용이다. 10개 explicit 워크플로와 별칭의 실제 자동 호출 억제는 `NOT RUN`이다. 설치·정의 전체를 검색 후보로 등록하기 전에 Phase 0에서 확인한다. [카탈로그](../../../contracts/skill-catalog.json), [현재 호스트별 호출 제어](../../../packaging/build.ts#L443), [AGY 스킬 활성화](https://antigravity.google/docs/skills/) |
| 훅 차단 | 공식 계약에서 명령 훅의 비정상 종료는 실행 오류로 처리되며 도구 호출을 계속 평가한다. AGY는 정상 차단과 프로세스 내부 비상 차단 모두 exit 0과 `{"decision":"deny","reason":"…"}`로 설계한다. Node 기동 실패·타임아웃·잘못된 stdout은 별도의 호스트 실패 경계다. 네이티브 차단 실측은 `NOT RUN`이다. [현재 비상 차단](../../../hosts/claude/hooks/hook-output.ts#L64), [Google 플러그인 훅 명세](https://antigravity.google/docs/build-plugins/#lifecycle-hooks), [PreToolUse 계약](https://antigravity.google/docs/hooks/#pretooluse) |
| Dashboard 입력 | 기존 캡처(JSONL 11건, SHA-256 `17d30ac7fcc71cdafb198a9297a20c110072f68bf301396bfbde377f52afc15a`)에서 `product=antigravity`, quota 없음과 4개 버킷 수신, `3p-5h` Epoch 0, Gemini 모델의 `effort` 유무를 확인했다. 캡처의 `transcript_path`는 `antigravity/brain/`을 가리키고 해당 파일은 현재 존재하지 않는다. Opus 5.5, transcript 실제 포맷, `usage --json` 데이터 스키마는 `NOT RUN`이다. 현재 모델 위젯은 effort 누락 시 Claude 설정으로 폴백하므로 shim의 단순 필드 복사만으로는 부족하다. [모델 위젯](../../../skills/public/operations/dashboard/scripts/widgets/model.ts#L182), [AGY 상태줄 페이로드](https://antigravity.google/docs/cli/statusline/) |
| 설치 트랜잭션 | 현재 CLI는 jstack 소유 스테이징 디렉터리와 호스트 등록을 별도로 유지한다. AGY 설치 경로는 호스트가 소유하므로 `register()`에 CLI 호출만 추가하면 journal·receipt·rollback이 실제 변경 대상을 추적하지 못한다. 설치 결과의 등록 레코드와 호스트 캐시 트리를 함께 검증하고 복구한다. `checkRelease()`에는 오프라인 검증 계약을 유지한다. [CLI 소유권 검사](../../../cli/install.ts#L113), [현재 복구 흐름](../../../cli/install.ts#L440), [릴리즈 검증](../../../packaging/release.ts#L30), [AGY 설치 경로](https://antigravity.google/docs/ide-plugins#cli-filesystem-location) |
| 공용 경로 | `humanize`의 카탈로그 분류는 `artifacts`다. 표준 AGY 오버라이드 6개는 공개 4개와 조건부 지원 2개다. `validate.yml`은 이미 `hosts/**`를 감시하므로 필요한 변경은 검사 선택·실행 경로다. `check-ai`는 Claude 명령에서 설정하는 별칭이므로 AGY 단독 설치에서 사용할 진입점도 테스트한다. [기존 호스트 오버라이드](../../../hosts/codex/skills), [CI 트리거](../../../.github/workflows/validate.yml#L3), [현재 dashboard 별칭](../../../hosts/claude/commands/dashboard-alias.md#L80) |

## 사용자 시나리오

- AGY 사용자는 동일한 jstack 번들로 설치·업데이트·롤백·제거·복구하고, 식별된 자기 프로필의 `/statusline`에서 현재 모델과 Gemini·Claude 계열의 5h·7d 쿼터를 본다.
- Claude Code와 Codex 사용자는 기존 등록·훅·스킬·설치 경로를 사용하고, CLI가 설치된 환경에서 AGY 계정 쿼터도 조회한다.
- 유지보수자는 빌드 및 파일 검사, 네이티브 설치·발견, 로그인된 세션 동작의 증거를 각각 확인한다.

## 결정과 가정

- **권고 D1 · 단일 번들.** `.claude-plugin/`, `.codex-plugin/`, `.antigravity-plugin/`, 공용 `payload/`를 함께 배포한다. `agy plugin validate --json`에서 오류를 모두 실패 처리하고, 1.5.22에서 재현한 `hooks/hooks.json`의 경고 한 건만 severity·정확한 경로·메시지로 허용한다. 중복·새로운 경고·파싱 실패는 실패한다. 원본 진단과 strict 종료 코드를 보존한다. 호스트별 설치 번들을 만드는 안은 별도 증분 아티팩트와 롤백 호환성이 필요하므로, 단일 번들에서 실제 로딩 충돌이 확인될 때 재검토한다.
- **권고 D2 · `--host all`.** 기존 Claude/Codex 선택·결과는 유지한다. `install`의 암시적·명시적 `all`은 AGY 바이너리가 없고 관리 기록도 없을 때 `skipped: not-installed`를 보고하고 계속한다. `--host agy`는 실행 불가 이유와 오류를 반환한다. AGY가 관리 중이면 바이너리 실종을 상태·복구 결과에 드러내고 소유권 기록과 설치 파일을 보존한다. `update`·`rollback`·`uninstall`·`recover`의 AGY 대상은 기존 설치 기록이나 journal로 결정한다. 단순 바이너리 부재와 실행 불가·버전 오류를 구별한다.
- **권고 D3 · 명시 호출과 읽기 전용.** explicit 제어가 실동작하면 공용 카탈로그와 별칭을 그대로 사용한다. 동작하지 않으면 AGY의 네이티브 수동 노출 수단을 검증한다. 수동 정책과 발견 수를 동시에 만족할 수 없으면 해당 계약을 미충족으로 남겨 정책 결정을 받는다. `route`는 검증된 native transport부터 등록한다. `--mode plan --sandbox` 등의 플래그가 설치되어 있다는 사실과 읽기 전용 강제 여부를 별도로 확인한다. CLI transport와 `second-opinion`은 쓰기·허용되지 않은 도구 호출을 효과 단계에서 거부한 증거가 생길 때 활성화한다.
- **가정 · 버전과 운영 범위.** macOS 네이티브 기준은 `1.5.22`다. Windows는 `agy.exe` 직접 실행, 경로 인자·`cmd /c` 인용 및 shim을 검증하고 네이티브 실측 범위를 따로 기록한다. 상태줄 무이모지 기준은 jstack stdout이다. `stack_with_default`에서 AGY 자체 출력과 합성된 화면은 별도 관찰한다. `Claude`는 AGY의 공유 `3p` 버킷을 읽기 쉽게 표시하는 라벨이며, standalone Anthropic 할당량과 구분한다.

## 실행 순서와 완료 기준

### 0. AGY 네이티브 계약 확정

- 설치 샌드박스에 최소 테스트 번들을 만든다. 바이너리는 직접 호출하고 `HOME`·`USERPROFILE`·XDG·설정·프로젝트를 명시한다. 등록 파일/설치 트리/작업 디렉터리를 확인한다. 로그인된 TUI와 `usage`에는 지정된 테스트 계정을 사용하고, HOME 격리와 계정 격리는 각각 확인한다. 익명화 fixture에 허용된 필드만 추출하고 개인 원본·이메일·세션 ID·대화·자격 증명은 저장소에 넣지 않는다.
- **AGY-00.** explicit 테스트 스킬의 직접 호출과 일반 프롬프트의 자동 호출을 관측하고 같은 설명을 가진 일반 활성화 스킬을 양성 대조로 둔다. 훅 `allow`·`deny`·exit 2를 무해한 파일 마커 생성 여부로 확인한다. `read_file`·`write_file`·`edit_file`·`run_command` 실제 인자와 SessionStart cwd·컨텍스트 주입을 확보한다. `agy usage --json`의 두 모델 그룹별 5h·weekly 조합과 결측·인증 오류를 기록한다. Opus 5.5를 실제 선택해 `id`·`display_name`·`effort`를 확인한다. 모델이 계정에 없으면 해당 계약은 `NOT RUN`으로 남긴다.
- `plugin install/list/uninstall`의 출력과 설치 경로, 동일 버전 재설치와 다른 버전 업그레이드, 실패 시 파일·레지스트리 상태를 확인한다. 글로벌 지침·스킬·훅 발견 순서는 공식 문서 및 임시 HOME에서 확인해 `host-audit`, `skill_store`, `repository-setup`의 입력으로 공유한다. [AGY 설정 탐색](https://antigravity.google/docs/customization-discovery/)

### 1. 단일 번들에서 AGY 스킬 설치·발견

- `packaging/build.ts`와 `runtime/skill_catalog.ts`의 기존 호스트 선택·경로 해석을 확장한다. AGY 원본은 `hosts/agy/skills/{public,support}/…/SKILL.md`, 런타임 사본은 `payload/skills/<owner>/SKILL.agy.md`로 생성한다. 공개 워크플로와 별칭만 매니페스트에 포함하고 조건부 지원 안내는 AGY 변형을 가리킨다. `humanize`는 `public/artifacts/`에 둔다. `svg-diagram`은 공용 본문에서 절차의 핵심을 유지하고 긴 예시·참조를 소유 `references/`로 옮기는 안을 우선한다.
- Claude 에이전트 19개에 명시적 경로를 주고 AGY 자동 발견에서 제외한다. 루트 `AGENTS.md` 이동과 에이전트 재배치의 기존 호스트 영향을 네이티브 프로브로 확인한다. 멤버십, generated surface, `checkPackage`, `checkRelease`, 제품 설명, `package-surface.yaml`, 경로·비용·스위트 선택기를 같은 변경에서 맞춘다. AGY 규칙을 포함한 새 receipt와 기존 2호스트 검증·롤백 호환 계약을 각각 확인한다. 구버전 번들을 Claude/Codex 롤백 입력으로 검증하고, AGY 매니페스트가 있는 번들만 AGY 설치·롤백 대상으로 취급한다.
- **AGY-01.** 격리 HOME에서 번들과 `agy plugin validate --json`을 검사해 오류 0건, 허용 목록 외 경고 0건, AGY native 엔트리 45개와 support 노출 0개, AGY가 발견한 Claude 에이전트 0개를 확인한다. 전체 엔트리의 생성 후 본문이 각각 24,000바이트 이하이고 의도적으로 넘긴 변이에서 검사기가 실패한다. 설치·`plugin list`·스킬 목록·`inspect-root.mjs`를 확인하고, 기존 Claude 에이전트 19개와 Claude/Codex의 공용 훅·레지스트리 동작을 같은 번들에서 재검증한다. 실제 설치와 세션 내 스킬 발견 결과를 각각 기록한다.

### 2. 관리형 설치 및 훅

- `cli/{hosts,install,main,init}.ts`와 설치 receipt/journal 계약에 AGY 등록 어댑터를 추가한다. 공용 스테이징과 락을 재사용하고 AGY 네이티브 경로·plugin ID·버전·활성 상태·트리 digest를 readback한다. 경로를 옵션·환경·네이티브 결과에서 일관되게 해석하고 링크·비관리 설치·드리프트를 보존한다. 설치·제거·복구 직전 AGY 사용자/프로세스 상태를 확인한다. 프로세스 스캔과 파일 변경 사이에 다른 프로세스가 시작될 수 있으므로 이 검사를 트랜잭션의 원자성으로 취급하지 않는다. `init`는 `not-applicable`, `migrate --host agy`는 명시적 미지원이다.
- `hosts/agy/hooks/hooks.json`을 루트에 노출한다. `hook-event` 한곳에서 호스트·이벤트·작업 경로·툴 입력을 정규화하고, 공용 `dispatch`/`hook-policies`가 같은 입력으로 이모지와 HWPX 등을 판정하도록 연결한다. 도구 인자가 빠진 경우와 다중 편집의 신규 텍스트·대상 경로도 검사한다. `hook-output`의 AGY JSON 어댑터와 SessionStart의 `link-jst`·`load-recent-changes`를 실제 등록 및 프로젝트 경로까지 연결한다. 패키지 지문에 AGY 매니페스트·공개 훅을 넣고 기존 위치와 AGY 캐시의 소유 launcher를 식별한다. Claude 자동 상태줄 훅과 `async Stop` 세션 커밋은 AGY 등록 대상에서 제외한다. 사후 진단은 `PostToolUse`가 반환하는 관측 가능 범위와 `PostInvocation` 후속 설계를 계약에 기록한다.
- **AGY-02.** 최초 설치·동일 설치 반복·업그레이드·롤백·제거·재설치·중단 후 복구에서 실제 등록과 digest가 일치하고, 사용자 파일·다른 플러그인·상태줄 설정은 보존된다. 실행 중/판별 불가 프로세스, 외부 변경, 등록 직후 중단, 부분 복사, 검증과 등록 사이 외부 상태 변화에서 실패 또는 안전한 복구를 확인한다. AGY 해석을 제거하는 변이는 `PLUGIN_ROOT`가 설정된 camelCase 입력 테스트에서 실패한다. 네이티브 deny 이벤트로 write/edit/shell 이모지·HWPX 가드를 확인하고 대조 요청은 실행된다. SessionStart는 유효 JSON을 반환하며 문맥 주입과 `jst` launcher 도달을 각각 검증한다.

### 3. AGY 상태줄과 쿼터 조회

- 네이티브 입력과 `agy usage --json` 출력을 동일한 `Gemini`/`3p` × `5h`/`weekly` 표현으로 정규화하되, 렌더와 외부 조회를 별도 진입점으로 유지한다. AGY stdin 인식과 레이아웃 선택을 Claude 설정·API 계산보다 앞에 둔다. `model.effort` 정규화 후 AGY에서 해당 값이 없거나 미지원이어도 Claude 설정을 읽지 않도록 `model` 해석에 호스트 경계를 둔다. 표시명에 이미 들어 있는 effort와 중복하지 않는다. AGY 기본 두 줄은 `model, context, version`과 `antigravityUsage`다. 기존 Claude 기본과 사용자 설정은 기존 경로를 따른다.
- 4개 쿼터를 사용률로 환산하고 `remaining_fraction: 0`과 결측을 구별한다. partial·disabled·비정상 수치·알 수 없는 버킷은 안전하게 처리한다. 구간 0 이하·Epoch 0·잘못된 리셋 시각은 시각을 생략하고 아직 값이 없는 슬롯은 `--`로 표시한다. 기본 레이아웃 및 사용자 지정 AGY 레이아웃의 Anthropic API·`agy usage`·단독 OAuth fallback 호출을 차단한다. 두 AGY 사용량 위젯 진입점과 오류 상태의 이모지 없는 출력도 확인한다. cost·전사 기반 위젯은 AGY 기본 레이아웃에서 제외하고 호환 범위를 문서화한다. [현재 전체 위젯 진입점](../../../skills/public/operations/dashboard/scripts/widgets/antigravity-usage.ts#L81), [현재 Anthropic API 분기](../../../skills/public/operations/dashboard/scripts/statusline.ts#L140)
- 외부 조회는 인자 배열로 실행한 실제 AGY CLI 경로, 제한 시간, 종료 상태를 사용하고 비공식 OAuth/API 의존성을 제거한다. 프로필·실행 파일·캐시 스키마가 다른 워크로드의 쿼터를 섞지 않고 기존 TTL·네거티브 캐시를 활용한다. 표시 문자열·JSON의 그룹별 윈도와 기존 요약/추천 필드의 계약을 검증한다. 미설치·미인증·타임아웃·깨진 JSON·한 버킷 누락을 각각 재현한다.
- `install-statusline.mjs agy status|install|repair [--agy-dir DIR]`는 호스트가 읽는 settings와 실제 플러그인 위치를 같은 프로필에 묶는다. shim은 플러그인 밖에 두고 업그레이드 후 살아 있는 설치를 해석한다. 읽기 전용 `status`, 기존 설정 exit 3, 사용자 `--replace`, 첫 백업과 반복 복구, 원자적 쓰기 및 파일 동시 변경 검사를 기존 설치기에서 재사용한다. `enabled`, `stack_with_default`, `padding` 및 다른 키를 보존하고, 쓰기 전후 렌더를 확인한다. AGY dashboard 엔트리에서 네이티브 `/statusline` 및 AGY 단독 `check-ai` 설정·조회 경로를 제공한다. [AGY 설정 키와 실행 경계](https://antigravity.google/docs/cli/statusline/)
- **AGY-03.** 익명화한 Gemini·Opus·부분/빈 쿼터 fixture에서 기대한 4개 값·리셋·effort·`--`가 나오고 jstack stdout의 이모지 매치는 0건이다. 테스트 더블로 AGY 렌더의 Anthropic 호출 및 `agy usage` 자식 프로세스가 각각 0회임을 확인한다. `--settings`로 격리한 macOS TUI에서 실제 입력에 대한 렌더와 공식 CLI 사용량의 JSON/텍스트 readback은 별도 통과 조건이다. AGY 단독 프로필의 설치·재설치·repair·백업 복원을 검증한다. dashboard Vitest와 계약 스위트에 해당 축을 추가하고, `NOTICE`·`UPSTREAM.sha256`·로컬 변경 목록으로 실제 변경 파일 전체와 재현한 `dist/index.js`·`dist/check-usage.js`를 검증한다.

### 4. 공용 런타임과 호스트별 워크플로

- `project-hooks`·`decision_cli`·`sdlc`에 AGY 상태·기존 receipt를 읽는 경로를 반영한다. `routing`/`route_cli`는 D3에 따라 기능과 권한이 검증된 후보만 선택한다. `skill_store`는 확인된 네이티브 프로필 경로로 연결하고 공유 저장소 소유권과 사용자 스킬을 보존한다. `host-audit`는 `.gemini/config`, CLI의 별도 앱 데이터 경로, 프로젝트 `.agents/`, 네이티브 등록, package surface를 대조한다. 읽는 파일은 선언된 인벤토리 입력으로 한정하고 자격 증명·원문 기록은 인벤토리에서 제외한다. 스킬의 개별 바이트와 공유 listing budget을 각각 다룬다.
- AGY 오버라이드 6개는 `dashboard`, `session-memory`, `humanize`, `skill-creator`, `parallel-execution`, `runtime-adaptation`이다. 앞의 4개는 공개, 뒤의 2개는 조건부 지원이다. 실제 제공되는 하위 에이전트·워크플로·대화 경로를 쓰고, transcript 파서와 세션 식별은 확인된 경로/형식으로 검증한다. `issue-report`의 읽기·스캔·초안은 개인 필드를 제외하고 `repository-setup`의 지침 발견 규칙은 규칙별 precedence·충돌 테스트로 고정한다. `second-opinion`의 실행 가능성은 D3의 검증 결과에 바인딩한다.
- **AGY-04.** 오버라이드 6개가 고유한 소유자에 매핑되고 공개 4개와 참조 전용 2개의 선택이 맞다. `host-audit`·`issue-report`·`repository-setup`·라우팅·프로젝트 훅·스킬 저장소에서 AGY 및 기존 호스트 계약을 통과한다. 네이티브 검증이나 운영 권한이 없는 호출은 결과에 미지원 근거가 남고 실제로 실행되지 않는다.

### 5. 배포 후보 검증과 문서

- `host_probe`·`lifecycle_probe`·`interactive_probe`에 AGY를 연결한다. 최초 호스트 발견, 등록/트리 복구, 로그인된 세션에서 explicit 정책·훅·실제 상태줄을 각각 검증한다. macOS 바이너리 버전, 플랫폼, 명령·종료 코드, 검증 대상 commit/source SHA와 번들 receipt를 묶는다. 일반 CI는 잠긴 의존성과 결정적 fixture로 실행하고 AGY 바이너리/테스트 계정이 있는 레인에서 네이티브 증거를 남긴다. Windows launcher 레인은 `agy.exe`와 경로 인용 테스트를 실제로 선택한다.
- `README.md`·`CAPABILITIES.md`·`contracts/portable-contract.yaml`·`runtime/CLI-PATH.md`에 3호스트 매트릭스와 AGY 설치·권한·statusLine·쿼터·슬래시·viewer mod·사후 진단·async Stop·transcript 한계를 쓴다. 공유 CI/원장/문서 변경은 각 동작을 처음 통과시키는 커밋에 넣어 중간 스냅샷도 빌드 가능하게 유지한다.
- **AGY-05.** 후보의 `npm run build`, `npm run typecheck`, `npm run lint`, 전체 Node 테스트(`npm test`와 CI의 전체 레인), `node dist/scripts/run_suites.js`, 변경 테스트 예산 검사를 통과한다. 인벤토리 검사는 `node dist/packaging/build.js inventory --source . --output <NEW_MANIFEST>` 결과를 검토한 뒤 반영한다. `createRelease` 및 `checkRelease` 성공, Claude/Codex/AGY 격리 프로브, AGY 실제 TUI 4버킷·제로 이모지는 같은 후보에 귀속한다. `NOT RUN`과 실패한 게이트를 후보 상태에 보존한다.

## 의존성과 착수 기준

Phase 0의 비대화형 재현을 먼저 수행하고, Phase 1에서 단일 번들의 **빌드 → 네이티브 설치 → 스킬 발견**을 연결한다. 그 뒤 Phase 2의 등록·훅, Phase 3의 렌더·조회, Phase 4의 호스트별 워크플로는 관련 계약이 확인된 경로부터 진행할 수 있다. Phase 3의 설치기와 Phase 4의 설치 인벤토리는 Phase 2의 프로필·설치 경로 readback에 의존한다. 공유 원장과 스위트 등록은 각 변경의 소유자가 합류 시점에 동기화한다. Phase 5는 1~4의 결과를 묶어 기존 호스트까지 같은 후보에서 검증한다.

현재 확인 범위는 소스와 문서 대조, 기존 캡처의 스키마 확인, `agy 1.5.22` 임시 패키지 검증이다. 네이티브 설치·업그레이드·복구, 모델 호출·훅 실행, Opus 및 `agy usage --json` 실데이터, Windows 실행, 제품 테스트 스위트는 `NOT RUN`이다. v2 구현 검증 계약은 Phase 0에서 대상과 실제 동작을 고정한 뒤 초기화한다.

## 구현 검증 기록

2026-12-03, 위 기준 커밋 위의 로컬 변경을 검사했다. 격리 검증의 입력·출력은 `jstack-agy-validation.bl3pmO` 임시 결과 디렉터리에 묶었다.

- 세 호스트 네이티브 설치·발견에서 공개 엔트리 45개와 설치 파일 readback을 확인했다. Claude 에이전트는 19개, AGY에 노출된 Claude 에이전트는 0개였다. AGY strict 종료 코드 1은 공유 `hooks/hooks.json` 경고 한 건으로 설명된다.
- 기존 상태줄 캡처 11건을 재생했다. 8건은 4개 쿼터를 모두 표시했고 3건은 쿼터 결측을 표시했다. 외부 호출은 0회였다. 공식 CLI 형식 fixture를 쓰는 별도 조회에서 JSON과 텍스트 결과, 캐시 재사용을 확인했다.
- AGY transcript에서 `edit_file.Edits`가 JSON 문자열로 오는 실제 형태를 확인했다. 내용 없이 입력 키와 종류만 검토했고, 배열·직렬화 배열 및 기존 이모지 제거에 대한 검사에 반영했다.
- AGY 런타임의 실제 프로세스 가드는 실행 중인 AGY가 있는 머신에서 관리형 설치를 보류했다. 파일시스템이 격리된 테스트 HOME과 실제 AGY CLI에 대해서는 프로세스 판정만 주입한 생명주기 증거를 별도로 기록한다.
- 로그인된 전용 HOME이 없는 상태에서 AGY 대화형 프로브는 차단됐다. 유지보수자는 전용 테스트 계정을 사용할 수 있을 때 `packaging/interactive_probe.js --host agy`에 해당 HOME과 Opus 모델을 지정해 명시 호출 제어, 실제 훅 차단, 4버킷 TUI, 사용량 실데이터를 다시 확인한다. Windows에서는 Windows launcher 레인과 실제 네이티브 TUI 결과를 구분해 기록한다.

테스트 전용 HOME의 로그인 이후 실제 AGY 응답을 확인했다. 공식 사용량 JSON의
경로는 `command.data.groups[].buckets[]`이며, 초기 최상위 `groups` 가정을 실제
응답으로 교정했다. 수정한 대시보드 CLI가 그 계정에서 `available: true`와 4개
수치를 반환했다. 실제 AGY TUI는 Opus 5.5의 표시명과 `effort=low`, 4개 쿼터를
전달했다. 명시 호출 시험에서는 일반 자동 호출 대조군, 명시 스킬의 자동 호출
억제, 네이티브 슬래시 응답을 순서대로 관찰했다. Gemini TUI의 두 셸 호출
중 이모지 쓰기는 jstack 훅으로 차단됐고 ASCII 파일은 만들어졌다.

SVG는 동결 계약 본문을 그대로 유지하고 생성 AGY 엔트리에서 설치된 공용 본문을
불러오게 했다. 기능별 AGY 오버라이드 6개와 별도로 이 크기 대응을 적용한다.
`--host all`의 AGY 기본 포함은 사용자 답변으로 확정했다. Windows 실측은 해당
실행 환경에서 CI와 네이티브 TUI 프로브를 수행할 때 갱신한다.

통합 대화형 프로브도 `cfa8b504a3884a38848aabefb3db13a0cd23a5667100e3ab69a659979b11482a`
에서 PASS였다. Opus 5.5는 상태줄 확인에, 구독 쿼터가 남아 있는 Gemini는 훅과
스킬 실행에 사용했다. 프로브에서 보너스 크레딧을 끄고 무해한 테스트 명령만
허용했다. 설치·복구 재검증 번들의 source SHA-256은
`7a06612b2f2f53c2efc49ccb8a021c9a1b0d6e39ad60e59a546c5815afd94984`다.
두 번들의 파일 해시를 대조했을 때 차이는 프로브 드라이버 한 파일뿐이었다.
동작 증거는 `interactive-callbacks/summary.json`과
`delivery-byte-comparison.json`에 남겼다.

전달 번들에 포함된 설치 모듈로 별도 HOME에서 AGY 네이티브 설치·복구·업데이트·
롤백·제거·재설치를 확인했다. 중단은 네이티브 복사가 끝난 직후 주입했으며,
이전 프로세스가 종료된 뒤 `recover`가 기존 등록과 파일을 복원했다. 관련 없는
플러그인과 상태줄 설정도 비교했다. 격리 실험의 프로세스 판정은 주입했으며,
실제 프로세스 판정의 보류 결과는 앞 절의 별도 관측으로 유지한다.


전체 계약·삭제 회귀에서 70개 중 68개가 첫 실행에서 통과했다. 두 실패는
별도 증거로 남겼다. Node 26에서 실패한 statechart는 CI와 같은 Node 22.22.0으로
재실행해 26/26 계약을 통과했다. 그 재실행의 upstream 테스트는 367개 중
SIGTERM 경쟁 1건에 기존의 이름 기반 재시도를 적용해 통과했다. CLI 경로
가이드 스위트는 기존 Windows 안내 문장을 보존해 291/291을 통과했다.
두 결과를 최초 기록과 구분해 묶고, AGY 오버라이드 6건의 추가 실측을
원장에 기록한 뒤 삭제 하한 검사 625건을 통과했다.

최종 로컬 번들은 `release-validated/plugins/jstack`이며 source SHA-256은
`3c3d43687fc949635bca25a40972bcfda1bcd36bdc7ed041f66dec364470ddc1`이다.
전체 스위트 번들과 최종 번들 사이의 바이트 차이는 삭제 하한 원장, 통합
프로브 드라이버, CLI 경로 안내 세 파일이었다. 패키지 및 릴리즈 검사에
최종 번들을 사용했고, 제품 런타임의 바이트가 동일함을 검증했다.
