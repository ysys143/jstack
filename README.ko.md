# jstack

English: [README.md](README.md)

jstack은 Claude Code, Codex, Antigravity CLI, Devin CLI용 스킬 팩입니다. 소프트웨어 변경을 계획하고
검증하며, 질문을 조사하고, 문서를 만들고, 에이전트 설정을 관리하는 데 씁니다.
세 호스트는 같은 플러그인 패키지를 설치합니다. 이 패키지는 공용 스킬 원본에서 만들어지며,
호스트마다 진입점만 따로 둡니다.

## jstack의 동작 방식

각 스킬은 에이전트가 무엇을 살펴보고, 무엇을 결과로 내고, 작업을 끝났다고 하려면 어떤 증거가
필요한지를 정합니다. 스킬은 하나만 따로 써도 됩니다. 작업에 코드 계약이 필요하면 jstack은
프로젝트의 `.jstack/tasks/` 아래에 인수 기준과 검증 증거를 기록합니다. 스킬은 필요할 때
보조 절차를 불러옵니다.

요구 사항 정리부터 구현, 리뷰, 검증, 합의한 릴리스 단계까지 이어서 진행할 소프트웨어 변경이라면
요청을 `jstack:sdlc`로 시작하세요. 요구 사항을 확인한 뒤에 워크플로가 시작됩니다.

## 스킬

평소 말투로 요청하거나 요청에 스킬 이름을 넣으면 됩니다. 예: “`jstack:review`로 이 diff의
결함을 찾고 관련 줄을 인용해 줘.”

<a href="docs/images/skill-map.ko.svg"><img src="docs/images/skill-map.ko.svg" alt="jstack 스킬 지도: 스킬 54개를 여섯 분류(워크플로 15, 엔지니어링 15, 산출물 7, 조사 2, 운영 7, 보조 8)로 나누고, 각 스킬의 짧은 한국어 설명과 스킬 이름을 보여 줍니다. 이름을 불러야만 실행되는 스킬에는 직접 배지가 붙어 있습니다." width="880"></a>

이 그림은 `scripts/render_skill_map.ts`가 `contracts/skill-catalog.json`에서 생성합니다. 그림을 누르면 원본 크기로 열립니다. 아래 표는 각 스킬의 용도를 덧붙입니다.

### 워크플로

| 스킬 | 용도 |
|---|---|
| `plan` | 요청을 인수 기준이 있는 구현 가능한 명세로 바꿉니다. |
| `reframe` | 만들고 있는 것을 가리키는 전문 용어를 알려 주고, 그 용어로 요청을 다시 씁니다. |
| `in-your-own-words` | 작업을 시작하기 전에 목표, 문제, 성공 기준을 자기 말로 되짚어 말합니다(직접 호출). |
| `requirements-interview` | 숨은 가정을 드러내고 명세에 영향을 주는 결정을 기록합니다. |
| `test-driven-development` | 실패를 테스트로 먼저 보이고, 변경을 작은 단위로 나누어 구현합니다. |
| `review` | 기존 작업의 결함을 찾아 증거와 함께 보고합니다. 리뷰는 읽기만 합니다. |
| `verify` | 시험한 입력에 묶인 증거로 결과가 요구 사항을 충족하는지 확인합니다. |
| `journey-qa` | 깨끗한 환경에서 설치와 온보딩 문서를 그대로 따라 하며 어디서 막히는지 기록합니다. |

### 엔지니어링

| 스킬 | 용도 |
|---|---|
| `refactor` | 동작을 유지하면서 코드 구조를 개선합니다. |
| `repository-setup` | 프로젝트 규칙을 적용하고, 다른 환경으로 옮길 수 있는 에이전트 지침과 스킬을 설정합니다. |
| `skill-creator` | 반복되는 절차를 스킬로 만들거나, 기존 스킬과 그 동작 검사를 개선합니다. |
| `upstream-maintenance` | 업스트림 변경을 라이선스, 출처와 함께 검토하고 반영합니다. |
| `web-interface` | 화면 동작과 접근성을 검토합니다. |

### 글쓰기와 산출물

| 스킬 | 용도 |
|---|---|
| `humanize` | 뜻을 유지하며 글을 다듬거나, ASD-STE100 지침을 적용하거나, 조사 메모를 보고서로 만듭니다. |
| `office-documents` | DOCX, XLSX, PPTX 파일을 만들고 편집하고 살펴봅니다. |
| `hwpx-document` | HWPX 문서를 만들고 검증합니다. |
| `slides` | 발표 자료를 디자인하고 렌더링합니다. |
| `svg-diagram` | 구조화된 SVG 다이어그램을 그리고 도형 배치를 검증합니다. |
| `image-generation` | 래스터 이미지를 생성하거나 편집합니다. |

### 조사

| 스킬 | 용도 |
|---|---|
| `research` | 추적할 수 있는 출처와 인용으로 질문을 조사합니다. |
| `scientific-tools` | 작업에 맞는 과학 방법과 도구를 고릅니다. |

### 운영

| 스킬 | 용도 |
|---|---|
| `session-memory` | 이전 세션에서 관련 맥락을 찾고, 중단된 작업을 되살립니다. |
| `agent-maintenance` | 에이전트 프로필, 플러그인 항목, 프로젝트 세션 기록을 관리합니다. |
| `disk-manager` | 디스크 사용량이 늘어난 원인을 진단하고, 저장 공간 사용 이력을 추적하고, 선택한 공간을 확보합니다. |
| `wrapup` | 로컬 기록으로 개인 일일 또는 주간 업무 보고 초안을 씁니다. |

전체 공개 스킬 목록은 `jst catalog list`로 볼 수 있습니다. 호스트 지원 범위와 선택 의존성은
[기능 카탈로그](CAPABILITIES.md)에 정리되어 있습니다.

## 설치

Node.js 20 이상과 호스트가 하나 이상 필요합니다. 호스트는 Claude Code(`claude`), Codex
(`codex`), Antigravity CLI(`agy`, Windows에서는 네이티브 `agy.exe`)입니다. jstack `0.0.19`는
[GitHub 릴리스](https://github.com/ysys143/jstack/releases/tag/v0.0.19)를 통해 검사를 마친
로컬 마켓플레이스로 배포됩니다.

### 코딩 에이전트에게 요청하기(권장)

Claude Code, Codex, Antigravity CLI의 코딩 에이전트에게 다음과 같이 요청하세요.

```text
Install the latest jstack release from https://github.com/ysys143/jstack following its README.
```

이후 릴리스로 올릴 때는 같은 요청에서 "Install"을 "Update"로 바꿉니다. 에이전트는 아래 지침을
따르며, 다른 프로필에 설치하거나 무엇인가를 지우기 전에는 먼저 묻습니다.

<details>
<summary>에이전트용 설치와 업데이트 절차</summary>

#### 에이전트를 위한 지침

다음 단계를 순서대로 따릅니다. 설치하려고 저장소를 복제하지 마세요. `master`는 원본 소스
트리이고 마켓플레이스가 아닙니다. 공개된 릴리스에서 검사를 마친 자산만 설치합니다.

1. **전제 조건 확인.** 최신 릴리스와 자산을
   `gh release view -R ysys143/jstack --json tagName,assets` 또는
   `curl -s https://api.github.com/repos/ysys143/jstack/releases/latest`로 찾습니다. 저장소가
   공개되어 있으므로 로그인은 필요 없습니다. Node.js 20 이상인지, 그리고 PATH에 어떤 호스트
   CLI(`claude`, `codex`, `agy`)가 있는지 확인합니다.
2. **프로필 찾기.** 현재 호스트 프로필은 `CLAUDE_CONFIG_DIR`(기본값은 사용자의 `.claude`
   디렉터리) 또는 `CODEX_HOME`(기본값은 `.codex`)입니다. Antigravity CLI에는 프로필 변수가
   없습니다. 설정은 홈 디렉터리의 `.gemini/config`이고, jstack은 `.gemini/config/plugins/jstack`에
   설치됩니다. 현재 프로필에만 설치합니다. 다른 프로필 디렉터리를 찾으면 목록을 보여 주고,
   그곳에서도 단계를 반복할지 먼저 물은 뒤 매번 해당 변수를 명시해 실행합니다.
3. **바꾸기 전에 현황 파악.** 선택한 프로필과 호스트마다
   `claude plugin list --json`과 `claude plugin marketplace list`, 또는
   `codex plugin list --json`과 `codex plugin marketplace list`, 또는
   `agy plugin list --json`을 실행합니다. `jst` CLI가 있으면 `command -v jst`와 `jst status`도
   실행합니다. 찾은 내용을 아래 정리 표에 따라 분류하고, 7단계 전에 사용자에게 보여 줍니다.
4. **내려받고 검증하기.** 최신 릴리스의 `jstack-marketplace-<version>.zip`과 `SHA256SUMS`를 새
   임시 디렉터리에 내려받습니다(`gh release download` 또는
   `curl -LO https://github.com/ysys143/jstack/releases/download/<tag>/<file>`). ZIP을
   `SHA256SUMS`와 대조하고(macOS에서는 `shasum -a 256 -c`, Linux와 Git Bash에서는
   `sha256sum -c`), 같은 곳에 압축을 풉니다.
5. **호스트 설정 점검.** 압축을 푼 `jstack-marketplace/plugins/jstack/payload` 폴더 안의
   `skills/host-audit/SKILL.md`를 읽고 따릅니다. 선택한 프로필마다 `CLAUDE_CONFIG_DIR` 또는
   `CODEX_HOME`을 설정한 상태에서 Node로 `skills/host-audit/scripts/main.js`를
   `--host claude|codex|agy --package <extracted>/jstack-marketplace/plugins/jstack --verify-docs --measure`
   인자와 함께 실행합니다(저장소에 설치할 때는 `--project <dir>`을 더합니다). 이 도구는 기존
   플러그인, 스킬, 명령, 서브에이전트, MCP 서버, 훅을 읽고, jstack을 더했을 때 모델에 보이는
   설명 목록이 호스트 문서의 한도 안에 드는지 추정하고, 근거로 삼는 공식 문서를 다시 확인하며,
   아무것도 바꾸지 않습니다. 7단계 전에 출력을 그대로 보여 줍니다. 종료 코드 1은 차단
   사유(jstack 플러그인 두 개)이므로 정리 표에 따라 먼저 해결합니다. 경고는 사용자가 판단합니다.
6. **마켓플레이스 배치.** Claude Code는 로컬 마켓플레이스를 그 자리에서 읽으므로 계속 유지할
   폴더가 필요합니다. 이미 `jstack`으로 등록된 로컬 폴더가 있으면 그것을 씁니다. 없으면 사용자의
   jstack 상태 디렉터리(홈 디렉터리의 `.jstack`) 아래 `marketplaces` 폴더에 `jstack` 폴더를
   만들어 씁니다. 기존 내용은 옆으로 옮겨 두고, 압축을 푼 `jstack-marketplace`의 내용을 옮겨
   넣은 뒤, 9단계가 성공할 때까지 이전 사본을 보관합니다. Antigravity CLI는 마켓플레이스를
   등록하지 않고, 이 폴더 안의 `plugins/jstack` 디렉터리에서 설치합니다.
7. **설치 또는 업데이트.**
   - Claude Code 첫 설치: `claude plugin marketplace add <folder>`를 실행한 뒤
     `claude plugin install jstack@jstack --scope user`를 실행합니다.
   - Claude Code 업데이트: `claude plugin marketplace update jstack`
     (설치된 플러그인도 함께 업데이트됩니다).
   - Codex 첫 설치: `codex plugin marketplace add <folder>`를 실행합니다. 설치와 업데이트는
     `codex plugin add jstack@jstack`으로 합니다.
   - Antigravity CLI 첫 설치: `jst install --host agy --source <folder>/plugins/jstack`.
     jstack 플러그인 경로나 등록이 아직 없으면 AGY가 열려 있어도 실행할 수 있습니다. 업데이트는
     `jst update --host agy --source <folder>/plugins/jstack`으로 합니다.
     `agy plugin install <folder>/plugins/jstack`은 플러그인을 네이티브로 등록하지만, 그러면
     `jst`가 관리하지 않습니다(`jst`로 업데이트, 롤백, 제거를 할 수 없습니다).
   - 프로필이 jstack 관리 경로를 쓰고 있다면(`jst status`가 그렇게 보고하고, 플러그인 ID가
     `jstack@jstack`, AGY라면 `jstack`인 경우) 그 경로를 유지합니다. jstack을 하나 더 추가하지
     말고, 프로필 변수를 설정한 상태에서
     `jst update --source <folder>/plugins/jstack --host claude|codex|agy|devin`를 실행합니다.
8. **사용자가 승인한 잔여물 정리**(아래 표). 항목마다 하나씩 호스트 자체 명령으로 정리합니다.
9. **확인하고 보고하기.** 각 프로필에 릴리스 버전의 jstack 플러그인이 정확히 하나만 활성화되어
   있어야 합니다. 프로필마다 변수를 설정한 상태에서 `jst host-audit --verify-docs --measure`를
   한 번 더 실행하고, 남은 경고를 보고합니다. PATH 훅은 다음 세션이 시작될 때 실행되므로, 설치를
   진행한 세션에서는 `jst`가 아직 PATH에 없을 수 있습니다. 그럴 때는 6단계의 폴더로
   `node <marketplace folder>/plugins/jstack/payload/skills/host-audit/scripts/main.js --verify-docs --measure [--project <dir>]`
   를 실행합니다. 그런 다음 6단계에서 보관한 이전 마켓플레이스 사본과 임시 다운로드를 지웁니다.
   사용자에게 열린 세션을 다시 시작하라고 안내하고, Codex에서는 `/hooks`에서 jstack 훅을 검토하고
   신뢰하라고 안내합니다. 열려 있는 AGY 대화에서는 `/skills reload`가 스킬 메타데이터를 새로
   고치고, 플러그인 전체를 적용하려면 다시 시작해야 합니다. 무엇을 설치했고, 무엇을 정리했으며,
   무엇을 그대로 두었는지 보고합니다.

#### 이전 버전 정리

| 발견한 것 | 조치 |
|---|---|
| 또 다른 jstack 플러그인(`jstack-dev` 빌드, 또는 다른 마켓플레이스의 `jstack@jstack`) | 훅을 공유하는 플러그인 두 개가 활성화되어 있으면 모든 훅이 두 번 실행됩니다. 어느 것을 남길지 묻고, 다른 하나를 `claude plugin uninstall <id> --scope <scope>`, `codex plugin remove <id>`, `agy plugin uninstall <name>`으로 제거합니다. 관리되지 않는 Claude 설치는 `jst migrate --from <id> --host claude`로 관리 경로로 옮길 수도 있습니다. |
| 설치된 플러그인이 쓰지 않는 마켓플레이스(Claude Code와 Codex만 해당) | 새 등록이 동작한 뒤 `claude plugin marketplace remove <name>` 또는 `codex plugin marketplace remove <name>`으로 지울지 제안합니다. |
| 5단계 점검에서 이름만 나열된다고 보고된 스킬(`listing-over-budget`, `jstack-descriptions-dropped`) | 점검 결과의 수치와 선택지를 보여 줍니다. 결정은 사용자가 합니다. jstack을 포함한 플러그인 스킬은 `skillOverrides`로 낮출 수 없으므로, 선택지는 사용자의 큰 개인 스킬, 쓰지 않는 플러그인(`/plugin`), 쓰지 않는 동기화된 claude.ai 스킬, 또는 더 큰 `skillListingBudgetFraction`입니다. 설정은 승인을 받은 뒤에만 바꿉니다. |
| 플러그인 스킬을 가리키는 `skillOverrides` 항목(`ineffective-override`) | 효과가 없습니다. 승인을 받아 지울지 제안합니다. |
| 동기화된 claude.ai 스킬의 짧은 이름으로 된 `skillOverrides` 항목인데, 그 이름을 다른 명령이 쓰고 있는 경우: 사용자의 개인 스킬이나 명령, 또는 프론트매터에서 그 이름을 쓰는 플러그인 스킬이나 명령(`override-misses-synced-skill`) | 동기화된 스킬은 목록에 그대로 남습니다. 항상 그 스킬에 적용되는 `anthropic-skills:<name>` 키를 승인을 받아 제안합니다. 그 이름을 플러그인 항목만 쓰고 있다면 짧은 이름 항목을 지우는 것도 제안합니다. |
| jstack과 이름이 같은 사용자의 개인 명령이나 스킬(`name-collision`) | 그대로 둡니다. 짧은 이름으로는 사용자의 것이 실행되고, jstack 것은 `/jstack:<name>`으로 부른다고 알려 줍니다. |
| 이전 업데이트가 마켓플레이스 사본 옆에 남긴 폴더(이름에 `pre-stable`이나 `previous`가 있음) | 9단계가 성공한 뒤 휴지통으로 옮길지 제안합니다. |
| PATH에 있는, 예전 패키지를 가리키는 직접 만든 `jst` 래퍼나 링크 | 보고하고, 동의를 받은 경우에만 바꾸거나 지웁니다. 이제 플러그인이 `jst`를 제공하며, 설치된 CLI 패키지가 있으면 그것이 우선합니다. |
| 호스트 플러그인 캐시에 있는 이전 버전 폴더 | 그대로 둡니다. 호스트는 아직 열린 세션을 위해 이 폴더를 보관하고 스스로 지웁니다. 직접 지우면 실행 중인 세션이 망가질 수 있습니다. |

정리 과정에서 다음은 지우거나 고치지 않습니다. `.jstack` 디렉터리 아래의 jstack 상태(보고서,
디스크 이력, 프로필, 백업), 사용자가 만든 스킬, 다른 플러그인과 그 설정, 자격 증명, 세션 기록.
호스트 명령으로 바꿀 수 있는 설정 파일은 손으로 고치지 않습니다. 어떤 단계가 실패하면 멈추고,
백업을 보관하고, 실행한 명령과 오류를 그대로 보고합니다.

</details>

<details>
<summary>네이티브 방식으로 직접 설치하기</summary>

### 호스트 CLI 안에서 설치하기

jstack을 설치할 프로필로 호스트를 엽니다. 네이티브 플러그인 설치는 그 호스트의 현재 설정을
사용하므로, 다른 프로필에도 필요하면 거기서 다시 설치합니다. 플러그인은 jstack npm CLI 없이도
동작하며, 패키지에 든 CLI를 실행하는 런처를 `payload/bin/jst`에 함께 제공합니다. `jst ...` 명령을
실행하는 스킬은 이 런처를 씁니다. Claude Code에서는 jstack SessionStart 훅이 세션마다 이
디렉터리를 Bash 도구의 PATH에 사용자 항목 뒤에 더합니다. 활성화한 뒤에는 세션을 다시 시작하세요.
Codex에서는 `/hooks`에서 그 훅을 신뢰하면 jstack SessionStart 훅이 `~/.local/bin/jst`를 런처에
연결합니다. 이때 `~/.local/bin`이 PATH에 있어야 합니다. Antigravity CLI에서도 jstack SessionStart
훅이 같은 `~/.local/bin/jst` 링크를 씁니다. `JSTACK_NO_PATH_LINK=1`을 설정하면 이 훅들이 꺼집니다.
훅과 MCP 서버는 이 명령을 쓸 수 없고, claude.ai와 Cowork에서는 `jst` 명령 없이 플러그인이
설치됩니다. Windows에서는 런처가 Claude Code의 Git Bash에서 실행되며, Codex에는 링크가 만들어지지
않으므로 CLI 패키지가 필요합니다. Antigravity CLI도 마찬가지입니다. 다음 절의 CLI 패키지(그중
`npm install -g` 단계만)는 여전히 쓸 수 있고, PATH에 있으면 우선합니다(이때 Codex 훅은 jstack
플러그인 캐시를 가리키는 `~/.local/bin/jst` 링크를 지웁니다). 예약된 디스크 스냅숏에는 이 CLI
패키지가 필요합니다.

`0.0.19` 릴리스는 원격 호스팅 마켓플레이스가 아니라 검사를 마친 로컬 마켓플레이스로
배포됩니다. [GitHub 릴리스](https://github.com/ysys143/jstack/releases/tag/v0.0.19)에서
`jstack-marketplace-0.0.19.zip`을 내려받아 계속 유지할 위치에 압축을 풀고, 그 상위 폴더에서
터미널을 엽니다. 이 폴더에는 `.claude-plugin/marketplace.json`, `.agents/plugins/marketplace.json`,
`plugins/jstack/`이 있어야 합니다. 소스 체크아웃 자체는 이 마켓플레이스가 아닙니다.

**Claude Code**

평소 쓰는 프로필 실행 방법으로 그 상위 폴더에서 `claude`를 시작합니다. Claude Code 프롬프트에
다음 명령을 입력합니다.

```text
/plugin marketplace add ./jstack-marketplace
/plugin install jstack@jstack
```

현재 프로필의 모든 프로젝트에서 jstack을 쓰려면 **User** 범위를 고릅니다. `/plugin`을 열고
**Installed** 탭에서 jstack을 확인합니다. 다시 불러오기나 재시작이 필요하면 설치 요약의 안내를
따릅니다.

**Codex**

시작하려는 프로필과 같은 `CODEX_HOME` 설정으로 터미널에서 로컬 마켓플레이스를 한 번 등록합니다.

```bash
codex plugin marketplace add ./jstack-marketplace
```

그 프로필로 Codex를 시작한 뒤 프롬프트에 다음 명령을 입력합니다.

```text
/plugins
```

설정한 마켓플레이스에서 jstack을 찾아 설치를 선택합니다. 설치한 뒤에는 `/plugins`로 상태를
확인하고, `/hooks`에서 활성화할 훅 정의를 검토하고 신뢰합니다. 설치만으로는 훅이 신뢰되지
않습니다. jstack이 목록에 없으면 마켓플레이스 등록과 실행 중인 세션이 같은 프로필을 쓰는지
확인합니다.

**Antigravity CLI**

검사를 마친 로컬 번들에는 `jst install --host agy --source CHECKED_BUNDLE`을 씁니다. 네이티브
등록만 하려면 `agy plugin install CHECKED_BUNDLE`을 씁니다. 여기서 `CHECKED_BUNDLE`은 빌드된
플러그인 디렉터리(로컬 릴리스에서는 `plugins/jstack`)입니다. 네이티브로만 등록한 경우는 `jst`의
수명 주기 관리 밖에 있습니다. 등록 상태는 `agy plugin list --json`으로, 세션의 스킬 인식은
`/skills`로 확인합니다. jstack 경로와 레지스트리 항목이 없으면 첫 관리 설치는 AGY가 열린 상태로
실행할 수 있습니다. 이미 관리 설치가 있으면 `jst update --host agy --source CHECKED_BUNDLE`을
씁니다. 업데이트는 관리 대상 파일과 네이티브 등록을 확인합니다. 열린 대화에서 스킬 메타데이터를
새로 고치려면 `/skills reload`를 실행하고, 플러그인 전체를 적용하려면 다시 시작합니다. 롤백, 복구,
제거 전에는 AGY 세션을 닫습니다.

AGY 상태 줄은 설치된 `dashboard` 스킬로 설정합니다. 렌더러는 AGY 계정의 할당량 버킷 네 개를
stdin에서 읽습니다. `agy usage --json`은 필요할 때 계정을 조회하는 명령입니다. 네이티브 기능과
검증 한계는 [AGY 기능 경계](CAPABILITIES.md)를 보세요.

**Devin CLI**

`devin auth login`으로 로그인한 뒤 `jst install --host devin --source CHECKED_BUNDLE`을 씁니다.
jstack은 관리하는 사본을 `~/.jstack` 아래에 두고 `devin plugins install --local`로 연결합니다. 그래서
플러그인은 이 기기에만 적용되고 Devin 계정에는 추가되지 않습니다. 설치 상태는
`devin plugins info jstack`으로 확인합니다. 업데이트는 `jst update --host devin --source CHECKED_BUNDLE`로
하고 새 세션을 시작합니다. `--host`를 생략하면 Devin이 없거나 로그아웃 상태일 때 건너뛴 것으로
보고합니다. Devin은 플러그인 훅이 실패해도 작업을 계속하므로, jstack 훅을 유일한 안전장치로 삼지 마세요.

공식 [Claude Code 플러그인 안내](https://code.claude.com/docs/en/discover-plugins)와
[Codex 플러그인 탐색 안내](https://developers.openai.com/codex/cli/slash-commands#browse-plugins-with-plugins)를
참고하세요. Antigravity CLI에서는 `agy plugin --help`가 네이티브 플러그인 명령을 보여 줍니다.

</details>

<details>
<summary>jstack CLI로 설치, 업데이트, 롤백하기</summary>

### 다른 방법: jstack CLI로 설치 관리하기

jstack이 관리하는 설치, 업데이트, 롤백에는 이 방법을 씁니다. 프로필마다 한 가지 방법만
고르세요. jstack 설치 프로그램은 충돌하는, 관리되지 않는 jstack 설치를 거부합니다.
`0.0.19` 릴리스는 npm에 공개되어 있지 않습니다.

**먼저 패키지를 받습니다.** [GitHub 릴리스](https://github.com/ysys143/jstack/releases/tag/v0.0.19)에서
`ysys143-jstack-0.0.19.tgz`를 내려받습니다. 이 파일은 npm 레지스트리에 없습니다.

내려받은 tarball과 압축을 푼 `jstack-marketplace` 폴더가 있는 디렉터리에서 터미널을 열고
다음을 실행합니다.

```bash
npm install -g ./ysys143-jstack-0.0.19.tgz
jst install --source ./jstack-marketplace/plugins/jstack --host all
jst status
```

이미 jstack이 관리하는 설치가 있으면 같은 검사된 번들에서 업데이트합니다.

```bash
jst update --source ./jstack-marketplace/plugins/jstack --host all
```

인자 없는 `jst update` 명령은 npm 레지스트리의 `latest` 버전을 고릅니다. `0.0.19`는 npm에
공개되어 있지 않으므로 이 GitHub 릴리스 방법에서는 계속 `--source`를 씁니다. 기계가 읽을 출력이
필요하면 `jst status --json`을 씁니다.

`--host all`이 기본값이며, `agy`를 쓸 수 있으면 Antigravity CLI도 포함합니다. AGY가 없거나
관리되지 않으면 건너뛰었다고 보고합니다. 호스트 하나만 고르려면 `--host claude`,
`--host codex`, `--host agy`를 씁니다. npm CLI를 설치해도 플러그인이 활성화되거나 훅이 신뢰되지는
않습니다. jstack은 관리하는 버전을 `~/.jstack` 아래에 두고, 호스트의 인식 상태와 재시작 필요
여부를 보고합니다. Codex가 숨길 앱과 플러그인 스킬을 고른 뒤에는 그 선택을 다른 환경에서도 쓸 수
있는 개인 기본값으로 저장하고, 플러그인을 업데이트한 뒤나 다른 프로필에서 다시 적용할 수 있습니다.

```bash
jst init --capture-app-defaults --host codex
jst init --host codex
```

첫 번째 명령은 플러그인과 스킬 이름을 절대 경로나 버전 없이 `~/.jstack/preferences` 아래에
저장합니다. 초기화를 다시 해도 명시한 `enabled = true` 설정과 관련 없는 `config.toml` 내용은
그대로 남습니다. 이 기능은 로컬 스킬 인식만 다루며, 계정과 워크스페이스의 앱 권한은 따로
관리됩니다. 이 개인 기본값은 Codex에만 적용됩니다. `jst migrate --from <id>`는 관리되지 않는
Claude Code 설치를 관리 경로로 옮기며, Claude Code만 지원합니다. `jst rollback`은 이전 관리
버전으로 되돌립니다. `jst uninstall`은 비공개 프로필과 사용자가 만든 스킬을 보존하고, 실행 중인
세션이 없다고 확인할 수 없으면 파괴적인 제거를 미룹니다. macOS와 Linux에서는 세션 기록 파일을
교체하거나 되돌리려면 쓰기 중인 프로세스를 찾기 위해 `lsof`가 필요합니다. 최소 구성의 Linux에서는
따로 설치해야 할 수 있습니다. AGY에 대해 `jst rollback`, `jst recover`, `jst uninstall`을 실행하기
전에는 Antigravity CLI 세션을 닫으세요. jstack은 AGY가 실행 중이면 첫 설치와 업데이트를 빼고는 AGY
설치를 바꾸지 않습니다. 선택 기능인 Python 기능은 `jst optional setup <feature>`와 버전을 고정한
격리 환경을 씁니다.

기여자는 저장소 루트에서 다음을 실행합니다. `npm pack`은 패키지 파일을 임시 릴리스 디렉터리에
쓰고, 릴리스 명령은 소스 체크아웃 밖의 새 `jstack-marketplace` 폴더에 검사를 마친 로컬
마켓플레이스를 만듭니다.

```bash
RELEASE_DIR="$(mktemp -d "${TMPDIR:-/tmp}/jstack-release.XXXXXX")"
npm ci --ignore-scripts
npm run build
npm pack --pack-destination "$RELEASE_DIR"
node dist/packaging/release.js --source . --output "$RELEASE_DIR/jstack-marketplace"
```

생성된 마켓플레이스의 이름은 `jstack`이며 jstack 패키지가 들어 있습니다. 호스트에 등록하려면
계속 유지할 경로에 두세요. 로컬 자산을 만드는 것만으로는 공개되지 않습니다. Windows Node 호환성
매트릭스는 통과합니다. 기능별 Windows 증거는 정식 릴리스 뒤에 모읍니다. 호스트 설치, 인식,
실제 모델 실행은 별도 증거로 추적합니다.

</details>

## 참고

<details>
<summary>프로필, 호스트 설정, 런타임, 기여자 검사</summary>

### Node.js 호환성

jstack TypeScript 런타임에는 Node.js **20 이상**이 필요하며, 상한 버전 제한은 없습니다. CI는
Node 20부터 26까지, 최소 버전 20.0.0, 최신 Node 릴리스에 대한 작업을 정의합니다. 런타임과 설치
프로그램 테스트를 컴파일하고 실행하려면 `npm ci` 다음에 `npm test`를 실행합니다. 선택 통합
기능에는 각자의 런타임 요구 사항이 있습니다.

### 호스트 프로필 고르기

네이티브 설치에서는 평소 쓰는 프로필 실행 방법으로 Claude Code, Codex, Antigravity CLI를 시작한
뒤 위의 호스트별 안내를 따릅니다. 아래 예와 설치 프로그램의 제한은 jstack 관리 방법에 해당합니다.

호스트 루트 환경 변수를 따로 지정하지 않으면 jstack은 Claude Code에 `~/.claude`, Codex에
`~/.agents`를 씁니다. AGY는 `~/.gemini/config/plugins/jstack` 아래에 설치됩니다.
`jst install`은 사용할 수 있는 AGY CLI를 기본으로 포함하고, AGY가 없거나 관리되지 않으면
건너뛰었다고 보고합니다. `CLAUDE_CONFIG_DIR`과 `CODEX_HOME`은 모든 설치 수명 주기 명령에서 각
루트를 바꿉니다. AGY에는 이런 변수가 없고, 루트는 항상 선택한 홈 아래의 `.gemini/config`입니다.
`--home DIRECTORY`를 쓰면 이 변수들을 무시하고 `DIRECTORY/.claude`, `DIRECTORY/.agents`,
`DIRECTORY/.gemini/config`를 씁니다.
jstack은 선택한 루트를 호스트 하위 프로세스에 넘깁니다. jstack의 기본 설치를 대상으로 Codex를
직접 실행하려면 `CODEX_HOME="$HOME/.agents" codex`를 씁니다. 이렇게 해도 Codex 자체의 기본 설정
디렉터리는 바뀌지 않습니다.

npm CLI는 한 번만 설치합니다. 기존 호스트 프로필을 고르려면 jstack을 실행할 때와 그 호스트를
시작할 때 모두 해당 설정 디렉터리를 지정합니다. 아래 예는 `.claude-work`와 `.codex-work`라는
프로필을 씁니다. 실제로 쓰는 디렉터리로 바꾸세요.

macOS나 Linux에서는 호스트에 맞는 예를 고릅니다.

```bash
# Claude Code: work profile
CLAUDE_CONFIG_DIR="$HOME/.claude-work" jst install --host claude
CLAUDE_CONFIG_DIR="$HOME/.claude-work" jst status --host claude
CLAUDE_CONFIG_DIR="$HOME/.claude-work" claude
```

```bash
# Codex: work profile
CODEX_HOME="$HOME/.codex-work" jst install --host codex
CODEX_HOME="$HOME/.codex-work" jst status --host codex
CODEX_HOME="$HOME/.codex-work" codex
```

```bash
# Antigravity CLI: no profile variable; the root is ~/.gemini/config
jst install --host agy
jst status --host agy
```

PowerShell에서는 먼저 터미널 세션에 해당 변수를 설정합니다.

```powershell
# Claude Code: work profile
$env:CLAUDE_CONFIG_DIR = Join-Path $env:USERPROFILE ".claude-work"
jst install --host claude
jst status --host claude
claude
```

```powershell
# Codex: work profile
$env:CODEX_HOME = Join-Path $env:USERPROFILE ".codex-work"
jst install --host codex
jst status --host codex
codex
```

이후 `jst update`, `jst rollback`, `jst uninstall` 명령에도 같은 프로필 설정을 씁니다. 호스트
인증은 선택한 프로필에 속하며, jstack은 다른 프로필에서 인증을 복사하지 않습니다.

**현재 제한:** 설치 프로그램은 `~/.jstack/installation.json`에 호스트마다 관리 배포를 하나만
기록하며, 호스트 프로필마다 따로 기록하지 않습니다. 위 명령은 그 배포에 쓸 프로필을 고를 뿐이고,
같은 호스트의 개인 설치와 업무 설치를 따로 관리하는 기능은 지원하지 않습니다. 설치한 뒤 Claude의
설정 디렉터리를 기록된 대상과 다르게 바꾸면 거부됩니다. Codex도 프로필 사이에 배포 기록 하나와
마켓플레이스 하나를 공유합니다. 두 번째 관리 설치를 만들려고 프로필을 바꾸지 마세요.

`--home`은 다른 사용자 홈 전체를 고르며 두 호스트 디렉터리 변수를 모두 무시합니다. 호스트 프로필을
고르는 옵션이 아닙니다. `~/.jstack/profiles/` 아래의 jstack 조직 프로필은 조직 설정을 담을 뿐,
Claude, Codex, AGY 설치를 고르지 않습니다. 네이티브 Windows 기능 피드백은 정식 릴리스 뒤에 받을
계획입니다. CI의 Node 매트릭스가 모든 Windows 설치 동작을 검증하지는 않습니다.

### 호스트와 개인 설정

Claude는 플러그인 스킬, 명령, 에이전트, 훅을 씁니다. `/jstack:doctor`는 의존성과 설치 상태를
점검하고, `/jstack:validate <file>`은 산출물을 검증합니다. `/jstack:test-plugin`으로 플러그인
개발자가 계약 스위트를 실행할 수 있습니다.

Codex에서는 jstack의 네이티브 스킬 항목을 쓰고, 훅은 `/hooks`에서 검토합니다. Claude Code는
jstack 슬래시 명령과 에이전트 등록도 제공합니다. 스킬이 실제 작업에서 동작하는지 확인하려면 대상
호스트에서 직접 써 봅니다.

Antigravity CLI는 jstack의 네임스페이스 스킬을 인식합니다. `/skills`와
`agy plugin list --json`으로 확인합니다. jstack은 AGY에 PreToolUse와 SessionStart 훅을 등록하며,
훅이 실제로 실행되는지는 플러그인 인식과 별개로 실제 세션에서 확인합니다. jstack의 슬래시 명령과
에이전트 등록은 Claude Code 기능이며, AGY에는 뷰어 모드, 비동기 Stop 훅, 편집 후 진단이 없습니다.
`dashboard` 스킬은 AGY의 할당량 데이터로 AGY 상태 줄을 설정합니다. 비용과 대화 기록 위젯에는
검증된 AGY 데이터 출처가 없습니다. [CAPABILITIES.md](CAPABILITIES.md)를 보세요.

조직 설정은 선택한 계정에서 후보를 읽고 확인한 뒤 `~/.jstack/profiles/<name>/`에 저장됩니다.
Claude Code에서는 `/jstack:init`을 씁니다. Codex에서는 `google-workspace`나 `repository-setup`에
조직 설정 초기화를 요청합니다. 작업 계약은 `workflow.js init`으로 초기화합니다. 호스트 인증은
선택한 프로필에 남습니다. 업무 ID와 수신자는 사용자의 비공개 설정에 남습니다.

사용자 스킬을 만들기 전에 프로젝트 범위와 전역 범위 중 하나를 고릅니다. 프로젝트 스킬은
`.agents/skills/`를 정본으로 쓰고, `.claude/skills/`에는 상대 링크를 둡니다. 기본적으로 로컬에만
두며, 공유하려면 명시적으로 요청해야 합니다. 전역 정본은 `~/.agents/skills/`에 있습니다. 기존
지침 파일이나 관련 없는 스킬을 한꺼번에 옮기지 마세요.

자동 세션 커밋과 상태 줄 설정은 사용자가 켜야 동작합니다. 세션 검색과 Google Workspace 설정은 각각
`/jstack:setup-recall`과 `/jstack:setup-workspace`로 요청합니다. 진단이 선택 의존성을 모두 자동으로
설치하지는 않습니다.

고양이 스피너도 사용자가 켜야 나타납니다. 에이전트에게 "고양이 스피너 켜줘"라고 요청하면 Claude Code가
작업하는 동안 스피너 옆에 ASCII 고양이가 나타납니다. 모델이 답을 쓰는 동안에는 달리고, 도구가 실행되는
동안에는 식빵을 굽거나, 기지개를 켜거나, 그루밍하거나, 사냥하거나, 배를 보여 줍니다.

```
          /\^/\   Pondering…
~'~~ '~ "{=owo=}
  "          `
   ~ "` ^~ ~
  '          '
```

`dashboard` 스킬이 `~/.claude/claude-dashboard.local.json`에 `"spinnerCat": true`를 넣어 켜고,
"고양이 스피너 꺼줘"라고 하면 다시 끕니다. 고양이는 다음에 스피너가 그려질 때부터 Claude Code
터미널에서만 보입니다.

### 디스크 진단

`jst disk status`는 macOS와 Linux에서 파일 시스템 용량을 보고합니다. Linux에서
`jst disk scan CATEGORY --fresh`는 분류를 명시해야 합니다. 기본값은 홈이나 루트 전체를 훑지 않고
XDG uv/pip 캐시와 npm을 하나씩 고릅니다. 스냅숏은 비공개 SQLite 이력을 보존하며, 일부만 측정했거나
측정하지 못한 값도 그대로 보고합니다. 자동 수집은 macOS의 launchd나 Linux의 systemd 사용자
타이머로 사용자가 켜야 동작합니다. Windows 수집은 지원하지 않습니다. 범위를 정한 정리는
disk-manager 스킬과 [Linux 범위와 예약](skills/public/operations/disk-manager/references/linux.md)을
보세요.

### 작업 모델 라우팅

`jst route plan --request request.json`은 승인된 작업에 맞는 지원 모델을 고릅니다.
`jst route run --decision decision.json`은 CLI 실행 시도를 예약하고 실행하거나, 네이티브 위임용
지침을 돌려줍니다. 독립 검증은 `jst route record --decision decision.json --result result.json`으로
기록합니다.

라우팅은 명시적인 모델 선택과 호스트 권한을 유지하고, 네이티브 실행을 우선하며, 검증에 실패한
뒤에는 최대 한 번만 전환합니다. 모델 이름이 고정된 등급을 뜻하지는 않습니다. 요청 필드, 증거,
기능 한계, 비공개 상태 저장소는 [라우팅 계약](runtime/ROUTING.md)을 보세요.

### 기여와 검증

원본은 저장소 루트의 `skills/`, `runtime/`, `hosts/`, `packaging/`에 있습니다. 생성된 설치
진입점은 고치지 마세요. 검증 명령과 기여 규칙은 [AGENTS.md](AGENTS.md)를 따릅니다.

```bash
node dist/packaging/run_contracts.js --output /tmp/jstack-contracts
node dist/packaging/run_contracts.js setup workspace --output /tmp/jstack-selected-contracts
```

전체 실행에는 [CI 워크플로](.github/workflows/validate.yml)에 나열된 격리된 전문 테스트 의존성이
필요합니다. 실행기는 새 패키지를 빌드하고, 임시 Git 스냅숏에서 계약과 삭제 회귀 검사를 실행합니다.
개발 기록과 승격 검사는 원래 체크아웃을 읽습니다. 그 인덱스는 스테이징하거나 커밋하지 않으며,
필요한 원본 전용 검사기가 없으면 전체 실행이 실패합니다. 설치 캐시만으로는 전체 원본 검증을
실행했다고 볼 수 없습니다.

### 보안 검증 지원

보안 요청은 먼저 위협 모델과 발견 증거를 정합니다. 실행할 수 있는 프로젝트에서는 작업 검증이 원래
재현, 수정 뒤의 같은 입력, 회귀 검사, 변형 입력을 연결합니다. 판정 방법은 프로젝트가 정하며, 현재
실행은 검토를 마친 `trusted-local` 대상만 지원합니다. OS 격리 어댑터가 아직 없으므로 `isolated`
실행은 막혀 있습니다.

작업 요청, 수정 사항, 실제 실행, 요구 사항 증거는
`jst task capture|observe|assess|status|resume`으로 연결됩니다. [요청 연속성](runtime/TASKS.md)을
보세요.

</details>

## 만든 이와 라이선스

jstack이라는 이름은 영감을 준 두 프로젝트, [gstack](https://github.com/garrytan/gstack)과
Cursor의 [pstack](https://cursor.com/marketplace/cursor/pstack)에서 왔습니다.

jstack의 원저작물은 [MIT 라이선스](LICENSE)를 따릅니다. 가져온 자료는
[NOTICE.md](NOTICE.md)에 적힌 조건을 따릅니다.
