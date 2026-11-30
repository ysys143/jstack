---
name: handdrawn-figures
description: "Excalidraw풍 손그림 도식·xkcd 차트 SVG 생성. Triggers: 손그림 도식, xkcd 차트"
---

# 손그림풍 도식 만들기

Excalidraw 앱은 쓰지 않는다. rough.js가 도형을 그리고, Excalidraw의 글꼴 Virgil을 글리프 윤곽선(path)으로 넣어 SVG를 만든다. 글꼴이 없는 환경과 PPTX에서도 모양이 같다.

## 먼저 고른다

| 대상 | 방식 |
|---|---|
| 개념 그림(상자, 빗금, 화살표, 라벨 몇 개) | 손그림 |
| 글씨가 많은 도식 | clean: 직선 + Arial 윤곽선. 글씨가 많은 도식은 필기체보다 깔끔한 도식이 낫다 |
| 측정값 차트 | matplotlib xkcd + Virgil |

글씨가 많은 clean 도식과 구조 검증이 필요한 도식은 `diagram` skill이 맡는다. 손그림·xkcd 스타일 요청만 이 본문이 처리한다.

## 준비

글꼴 파일은 저장소에 두지 않는다(SIL OFL 1.1, <https://github.com/excalidraw/virgil>). 작업용 디렉터리(scratchpad)에서 준비한다.

```bash
npm install roughjs@4.6.6 opentype.js@1.3.4
# Virgil.woff2를 받은 뒤 OTF로 변환
uv run --with fonttools --with brotli python -c 'from fontTools.ttLib import TTFont; f=TTFont("Virgil.woff2"); f.flavor=None; f.save("Virgil.otf")'
```

## 개념 그림

[scripts/handdrawn.js](scripts/handdrawn.js)를 require해 그림마다 스크립트를 쓴다. [scripts/example.js](scripts/example.js)가 최소 예다.

```bash
NODE_PATH=<dir>/node_modules node <figure>.js <Virgil.otf> <outdir>
```

- `init(fontPath, outDir, {clean: [이름...]})` 후 `new Fig(name, w, h, seed)`.
- 도형: `box line arrow dashed dashedPath dashedBox circle dashedCircle polygon curveArrow star num`. 글자: `text lines`, 폭 계산 `textWidth`, 줄바꿈 `wrap`.
- `f.save()`는 경고 수를 돌려준다.

지켜야 할 것:

- 슬라이드에 놓일 크기로 그린다(1280x720 슬라이드에서 SVG 1단위 = 1픽셀).
- 글자는 20px 이상(미만이면 오류), 의미를 담은 글자는 24px.
- 경고 0까지 고친다. 검사는 캔버스 밖 글자, 글자끼리 겹침, 선이 글자에 닿음이다. 통과한 뒤에도 PNG로 렌더해 눈으로 확인한다.
- seed를 고정한다. 단계별 공개 프레임은 같은 seed와 같은 그리기 순서로 만들어야 선이 흔들리지 않는다.
- Virgil에 없는 글리프는 오류가 난다. 화살표(U+2192), 근사(U+2248), 크거나 같음(U+2265)은 라이브러리가 대신 그린다.
- 색은 의미로 쓴다. 예시 규칙: 주황 `#d9622b` = 질의 시점 GPU, 파랑 `#1f4e8c` = 빌드만 GPU, 회색 = CPU — 이런 식으로 작업마다 의미-색 대응을 정한다.
- 그림에 넣는 수치는 스크립트 머리 주석에 출처를 적는다.

## 측정 차트

matplotlib xkcd 모드에 Virgil을 등록하고 글자를 경로로 뽑는다:

```python
import matplotlib
matplotlib.use("Agg")
from matplotlib import pyplot as plt, font_manager
font_manager.addfont("Virgil.otf")
plt.rcParams["font.family"] = "Virgil"
plt.rcParams["svg.fonttype"] = "path"   # 글리프를 윤곽선으로 — 글꼴 없는 환경에서도 동일
plt.rcParams["svg.hashsalt"] = "fixed"  # 재현성
with plt.xkcd(scale=0.8, length=120, randomness=2):
    # 그리기
    ...
```

차트도 SVG로 저장하고 라벨 겹침을 확인한다. 정확한 수치·단위를 제목이나 축에 남긴다.
