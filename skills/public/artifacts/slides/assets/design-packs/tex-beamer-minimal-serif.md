# TeX 비머 미니멀 세리프 — TeX 디자인 팩

> **TeX 비머 미니멀 세리프** — XeLaTeX Beamer로 조판하는 강연형 학술 발표 양식. 전면 세리프, 딥 네이비 한 계열과 무채색, 평면 직각, 명사구 제목, 넓은 여백의 1단 세로 중앙 흐름으로 구성한다.
> 시작 파일: `assets/templates/minimal-serif-beamer-ko.tex` (5쪽: 표지, 불릿, 도식, 표, 결론)
> 산출물: `.tex`와 `.pdf`. 편집 가능한 `.pptx`가 아니며, marp와 office 경로를 쓰지 않는다.

수식이 들어가거나 인쇄 품질의 학술 조판이 필요한 구두 발표용이다. 강연장에서 읽히는 밀도(슬라이드당 핵심 메시지 하나)를 기준으로 삼고, 카드·그림자·곡선·제2 색 같은 장식은 모두 뺀다. `ppt-academic-beamer-basic`은 pptx로 Beamer 모양을 흉내 내는 팩이고, 이 팩은 실제 TeX 조판이라 서로 다른 경로다.

## 0. 사용법

1. `${JSTACK_PLUGIN_ROOT}/skills/deck/assets/templates/minimal-serif-beamer-ko.tex`를 작업 폴더의 `presentation.tex`로 복사한다.
2. 발표자·소속·대회명·세션·일자를 원자료에서 확인해 `\title`, `\author`, `\institute`, `\date`를 채운다. 확인되지 않은 값은 추정하지 않고 사용자에게 묻거나 자리표시자로 남긴다.
3. 슬라이드를 편집한 뒤 `node ${JSTACK_PLUGIN_ROOT}/skills/deck/scripts/beamer_check.js presentation.tex --build --png preview`로 빌드와 검증을 한다. 사용법과 종료 코드는 `SKILL.md` Phase 5와 같다.
4. 조판 오류와 경고의 원인과 해법은 `references/xelatex-beamer.md`에 있다.

## 1. 고정 규칙 (사용자가 명시적으로 해제하지 않는 한)

1. **전면 세리프.** `XeLaTeX` + `kotex` + `Noto Serif CJK KR`(Regular·Bold) + `\usefonttheme{serif}` + `\usefonttheme{professionalfonts}` + `\RequirePackage{fix-cm}`. `pdffonts`에 산세리프와 모노 글꼴이 하나도 없어야 한다.
2. **단일 색상계열.** 유채색은 `Primary` 한 계열(기본 딥 네이비 `#1B365D`)의 명도 변주뿐이고, 나머지는 흑·먹·회·백이다. 빨강·청록·황토 같은 제2 유채색은 쓰지 않는다. 강조는 `\kw{...}`(Primary 볼드)로 한다.
3. **무카드·무커브·무그림자·무좌측강조선.** `tcolorbox`, 색칠된 카드 상자, `rounded corners`, `arc=`, `ellipse`, `bend`, 드롭 섀도, 그라데이션, 좌측 굵은 세로선을 쓰지 않는다. 도표는 흰 바탕 직각 와이어프레임과 직선 화살표만 쓴다.
4. **명사구 프레임 제목.** 모든 프레임 제목을 간결한 명사구로 쓴다. `~다`, `~이다`, `~한다` 같은 서술형 문장 제목은 쓰지 않는다.
5. **강연 밀도.** 16:9, 10pt, 세로 중앙(`[c]`) 1단 흐름, 좌우 여백 13mm, 상단 섹션 내비게이션 없음. 슬라이드당 3~4개 불릿(항목당 2줄 이내) 또는 도표 1개와 불릿 2개. `\pause` 애니메이션은 기본으로 쓰지 않는다.
6. **메타데이터 청결.** 발표자·소속·대회명·세션·일자를 정확히 기입하고, 내부 작업 버전 표기(`v15`, `정본`, `초안` 등)를 본문·표지·각주에 남기지 않는다.

## 2. 타이포그래피와 여백

| 항목 | 표준값 | 근거 |
|---|---|---|
| 용지·비율 | `aspectratio=169` (160mm × 90mm = 453.54 × 255.12 pts) | 현대 프로젝터와 온라인 발표 표준 |
| 본문 | 10pt, `Noto Serif CJK KR` `Scale=0.86`, `\linespread{1.24}` | 한글 약 34~38자/행 |
| 수직 정렬 | `[c]` | 시각 중심을 한가운데에 둔다 |
| 좌우 여백 | 13mm (`\textwidth` 134mm) | 가장자리 압박 방지 |
| 상단 제목 띠 | 전폭 평면 Primary, 총 9.8mm, 12pt 흰 볼드, 우측 끝에 7.5pt 연한 장 표시 | |
| 하단 푸터 | 총 4.8mm 2분할: 좌 `.36\paperwidth` 무채색 흑(발표자), 우 `.64\paperwidth` Primary(짧은 제목, `n / N`) | 평면, 무그라데이션 |
| 각주선 | 폭 49mm, 0.45pt 먹색 선 위에 6.4pt 회색 1줄 | 각주는 1줄 이내(`\sourcenote`) |

영문 전용 발표라면 `kotex`와 한글 글꼴 지정을 빼고 세리프 글꼴을 지정한다.

```latex
\setmainfont{STIX Two Text} % 또는 EB Garamond, TeX Gyre Termes
\setsansfont{STIX Two Text}
```

## 3. 색

| 토큰 | 기본값 | 쓰는 곳 |
|---|---|---|
| `Primary` | `#1B365D` | 제목 띠, 푸터 우측, `\kw`, 핵심 도식 테두리, 표 강조. 대안: 딥 포레스트 `#1B4332`, 딥 슬레이트 `#2B3A4A`, 먹색 `#1F2328` |
| `FootBlack` | `#141619` | 푸터 좌측 |
| `Ink` | `#191C20` | 본문 |
| `Muted` | `#596068` | 각주, 보조 글자 |
| `RuleGray` | `#C6CCD3` | 얇은 구분선 |

문장 내 강조는 `\kw{...}`와 `\emphk{...}`(Ink 볼드) 두 단계만 쓰고, 불릿당 1~2곳으로 절제한다. 색을 바꿀 때는 `Primary` 정의 한 줄만 교체하며, 검증기는 다른 유채색이 `Primary`와 색상각 15도 안에 있는지로 단일 계열을 판정한다.

## 4. 슬라이드 밀도 예산

- **불릿 슬라이드:** 최대 4개, 불릿당 최대 2줄(한글 약 65~72자).
- **도식 슬라이드:** 도식 높이 13~22mm에 불릿 2~3개(각 1.5~2줄).
- **표 슬라이드:** `booktabs` 3열 4~6행, 7pt 또는 8pt 정수 크기, 표 아래 1~2줄 요약. 셀 안 줄바꿈은 `\newline`.
- **쓰지 않는 구성:** 2단 6.5pt 핸드아웃 벽, 4칸 카드 그리드, 상단 섹션 진행 막대, 장식 아이콘과 배지.

한글은 `\XeTeXlinebreakpenalty=10000`과 `\raggedright`로 어절 단위로 줄바꿈하고, 엠대시 대신 콜론·가운뎃점·괄호를 쓴다.

## 5. 직각 와이어프레임 도식

템플릿이 `wfbox`(얇은 먹색 테두리), `wfnavy`(두꺼운 Primary 테두리), `wfarr`, `wfarrn` 스타일을 정의한다. 핵심 단계만 `wfnavy`로 구분한다.

### 패턴 A: 수평 흐름도 (3~5단계)

| 단계 수 | `text width` | `node distance` |
|---|---|---|
| 3 | 34~38mm | 5mm |
| 4 | 25.5~27mm | 3.6mm |
| 5 | 20.6~21mm | 2.2~3.0mm |

### 패턴 B: 방사형 목표 분화 도식

중심 활동 하나가 여러 목표로 갈라지는 구조를 보일 때 쓴다. 타원 대신 직각 사각형을 쓴다.

```latex
\begin{tikzpicture}[
  goal/.style={draw=Ink!75, line width=0.65pt, fill=white, text width=30.5mm, minimum height=7.0mm, align=center, inner sep=2.0pt, font=\fontsize{7.0}{8.4}\selectfont},
  goaln/.style={draw=Primary, line width=0.9pt, fill=white, text width=30.5mm, minimum height=7.0mm, align=center, inner sep=2.0pt, font=\fontsize{7.0}{8.4}\selectfont}
]
  \node[wfnavy, text width=30.5mm, minimum height=8.2mm] (c) at (0,0) {{\bfseries\color{Primary}중심 활동}};
  \node[goal]  (g1) at (-4.3,  0.96) {목표 1};
  \node[goaln] (g2) at ( 0.0,  1.12) {목표 2};
  \node[goaln] (g3) at ( 4.3,  0.96) {목표 3};
  \node[goal]  (g4) at (-4.3, -0.96) {목표 4};
  \node[goaln] (g5) at ( 0.0, -1.12) {목표 5};
  \node[goaln] (g6) at ( 4.3, -0.96) {목표 6};
  \draw[wfarr]  (c.north west) -- ($(c.north west)!0.72!(g1.south east)$);
  \draw[wfarrn] (c.north)      -- ($(c.north)!0.76!(g2.south)$);
  \draw[wfarrn] (c.north east) -- ($(c.north east)!0.72!(g3.south west)$);
  \draw[wfarr]  (c.south west) -- ($(c.south west)!0.72!(g4.north east)$);
  \draw[wfarrn] (c.south)      -- ($(c.south)!0.76!(g5.north)$);
  \draw[wfarrn] (c.south east) -- ($(c.south east)!0.72!(g6.north west)$);
\end{tikzpicture}
```

### 패턴 C: 상하 2층위 대비

이중 층위 분석틀은 전폭 116mm 흰 직각 상자 2개를 상하(`y=1.30`, `y=-0.45`)로 놓고, 좌우 대칭 수직 화살표(±28mm)로 잇는다.

화살표 위에 한글 라벨을 얹을 때 상자 테두리와 겹치면 해당 구간만 `node distance=8.5mm` 이상으로 벌리고 `above=2pt`를 준다.

## 6. 슬라이드 구성 (시작 파일 5쪽)

| # | 장 | 구성 |
|---|---|---|
| 1 | 표지 | 전폭 평면 Primary 제목 배너, 그 아래 발표자·대회·일자, 하단 2분할 푸터 |
| 2 | 불릿 | 불릿 3개와 `\kw`·`\emphk` 강조, `\sourcenote` 1줄 |
| 3 | 도식 | `wfbox`·`wfnavy` 흐름도 1개와 불릿 2개 |
| 4 | 표 | `booktabs` 3열 표와 한 문장 해석 |
| 5 | 결론 | 핵심 문장, 귀결 2개, 향후 과제, 마무리 인사 |

## 7. 검증 기준

`beamer_check.js`가 다음을 모두 0건으로 통과해야 완료다.

- 소스: 금지 구성, 제2 유채색, 내부 버전 표기, 서술형 제목
- 로그: `Overfull`·`Underfull \vbox`, `Warning`, `Missing character`
- PDF: 16:9, 목표 쪽수, 산세리프·모노 글꼴 0건

서술형 제목은 정해 둔 종결 어미 목록(`이다`, `한다`, `된다`, `니다` 등)으로 찾는다. 목록 밖 어미로 끝나는 제목은 통과하므로, 모든 제목이 명사구인지 직접 읽어서 확인한다.

자동 검증이 통과해도 완료가 아니다. 렌더링한 PNG를 모든 쪽에서 직접 열어 텍스트와 각주선의 겹침, 화살표 라벨 충돌, 외톨이 줄, 여백 균형을 확인한다. 외톨이 줄은 스크립트가 잡지 못한다.
