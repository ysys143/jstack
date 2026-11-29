# 아카데믹 비머 베이식 — PPT 디자인 팩

> **아카데믹 비머 베이식** — LaTeX Beamer 기본 테마의 투박한 골격(섹션 내비게이션 바, 프레임 제목 바, 블록 박스, 3칸 footline)에 청록·살구 팔레트를 얹은 학술 대회 발표 템플릿.
> 시작 파일: `assets/templates/academic-beamer-basic.pptx` (11장, 편집 가능한 네이티브 객체)

학회 구두 발표용이다. 실증 연구의 흐름(배경 → 가설 → 자료와 방법 → 결과 → 논의 → 결론 → 참고문헌)을 그대로 따른다. 새로 그리기보다 시작 파일을 복사해 자리표시(`[X]`, `[Y]`, `0.000`)를 채우는 것이 기본 경로다.

## 0. 사용법

1. `assets/templates/academic-beamer-basic.pptx`를 작업 위치로 복사한다.
2. `office` 스킬(OfficeCLI)로 텍스트·표·차트 값을 바꾼다. 슬라이드를 늘릴 때는 같은 구조의 장을 복제한다.
3. 아래 색·글꼴·레이아웃 규칙을 벗어나는 요소를 더하지 않는다.

## 1. 정체성

1. **Beamer 골격.** 상단 0.32in 섹션 내비게이션 바(현재 섹션만 흰 굵은 글씨), 그 아래 기본색 프레임 제목 바(24pt 흰 글씨), 바로 아래 0.05in 진행 막대(쪽수 비례, 강조색).
2. **블록 박스.** 정의·가설·모형·요약은 block(기본색), 기여·후속 연구는 exampleblock(초록), 주의·한계는 alertblock(코랄)에 담는다. 제목 띠 0.4in, 본문은 옅은 바탕.
3. **학술 표기.** booktabs식 3선 표, `Figure N:`·`Table N:` 캡션, 기울임체 `Notes:` 주석, ▸ 글머리, 번호 공(목차).

## 2. 캔버스

- 16:9, 13.333 × 7.5in. 좌우 여백 0.55in.
- 하단 footline 0.26in를 3등분: 저자(소속) · 짧은 제목 · 학회명과 `n / 전체`.
- 내비게이션 기호(◁ ▷ ≡ ↺)는 넣지 않는다. PowerPoint에서는 동작하지 않는 장식이다.

## 3. 색

| 토큰 | hex | 쓰는 곳 |
|---|---|---|
| primary | `#1A8FA0` | 프레임 제목 바, 블록 제목, 표지 제목 상자, 차트 주 계열 |
| primary-dark | `#117684` | 섹션 내비게이션 바, footline 왼쪽 |
| primary-mid | `#1683A6` | footline 가운데·오른쪽 |
| block-body | `#EAF6F8` | block 본문 바탕 |
| accent | `#F2994A` | 진행 막대, ▸ 글머리, 목차 현재 항목, 표지 제목 아래 선, 차트 비교 계열 |
| example | `#3DAA78` / `#EAF7F0` | exampleblock 제목 / 본문 |
| alert | `#EF6A5B` / `#FDEEEC` | alertblock 제목 / 본문 |
| ink | `#2B3A42` | 본문 글자, 표 괘선 |
| muted | `#7D8B93` | 보조 글자, 주석 |

## 4. 글꼴

- 라틴·숫자: **Latin Modern Roman**, 코드: **Latin Modern Mono** (GUST Font License). 한글: **나눔명조**(OFL)를 ea 슬롯에 지정한다.
- 모든 런에 latin·ea를 지정하고 테마의 major·minor eastAsia도 나눔명조로 둔다. 차트 XML의 `<a:ea>`도 확인한다.
- Latin Modern이 없는 기기에서는 영문·숫자가 대체 글꼴로 보인다. 사용자에게 설치를 안내한다.

| 역할 | 크기 |
|---|---|
| 표지 제목 / 부제 | 30pt / 17pt |
| 프레임 제목 | 24pt |
| 본문 글머리 | 15–18pt |
| 블록 제목 / 본문 | 15pt / 14–17pt |
| 표 | 14–15pt |
| 캡션 / 주석 | 13–14pt / 12pt |
| 내비게이션·footline | 9pt |

## 5. 슬라이드 구성 (시작 파일 11장)

| # | 장 | 구성 |
|---|---|---|
| 1 | 표지 | 둥근 기본색 상자 안 제목·부제, 강조색 짧은 선, 저자·소속·학회·일자 가운데 정렬 |
| 2 | Outline | 번호 공 4개 + 섹션명, 현재 섹션 강조색 |
| 3 | 연구 배경 | 왼쪽 ▸ 글머리 3개, 오른쪽 Research Question block, 아래 Contribution exampleblock |
| 4 | 선행연구와 가설 | Hypothesis 1–3 block 세로 배치, 오른쪽 선행연구 글머리 |
| 5 | 자료와 추정 모형 | 자료 표 + Model block(수식) + 글머리 + 코드 주소(모노) |
| 6 | 결과 I | 네이티브 꺾은선 차트 + `Figure 1:` 캡션, Result block, Caveat alertblock |
| 7 | 결과 II | 회귀표(계수·표준오차 2행 구조) + `Notes:` |
| 8 | 결과 III | 강건성 표 + Remark block |
| 9 | 논의 | 기여 / 한계 2단 |
| 10 | 결론 | Summary block + Future Work exampleblock |
| 11 | References | 참고문헌 목록 + `Thank you! Questions?` |

## 6. 하지 말 것

- 그라디언트, 그림자, 스톡 이미지, 아이콘 세트.
- 컨설팅식 라벨(EXHIBIT, IMPLICATION 등)과 거대 숫자 표지.
- 블록 밖 색면 카드, 원색 빨강·파랑으로 되돌리기.
- 한 장에 블록 네 개 이상.

## 7. 납품 전 점검

1. `office` 스킬의 `check_cjk_font.js`로 한글 ea가 나눔명조인지 확인한다.
2. `officecli validate`를 통과하는지 확인한다.
3. 블록 본문과 표 셀이 넘치지 않는지 렌더링으로 확인한다.
4. footline의 `n / 전체`와 진행 막대 길이가 실제 장 수와 맞는지 확인한다.
