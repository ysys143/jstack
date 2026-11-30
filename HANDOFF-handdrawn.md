# HANDOFF — handdrawn-figures 파이프라인 상태

## 완료
- jstack PR #43 MERGED (master). support 아키텍처: skills/support/handdrawn-figures + svg-diagram 어댑터 라우팅.
- wdl PR #226 OPEN: https://github.com/WeDataLab-AI-Lab/claude-plugins/pull/226 (CI 대기 중)
- wdl worktree: /private/tmp/wdl-hf (branch feat/handdrawn-figures, commit 65859bed, push 완료)

## 핵심 설계 결정
- 리스팅 예산 5000자가 master 4979로 가득 참 → support 본체 + svg-diagram 어댑터(+14폭)가 유일한 무손실 경로
- usedBy는 owner 주소("diagram"), 스킬명 아님
- 경로 프로브 제외표 등록: check_plugin_paths.ts에 Arial.ttf+roughjs 항목(호스트 의존/선택 의존성, FIG_SANS·NODE_PATH)
- 동결본: frontmatter 제외한 body를 whitespace-collapse normalize, 트레일링 newline 없음. wdl은 블롭 해시 다름(별도 생성)

## 남은 파이프라인 (upstream-release-pipeline 스킬)
1. wdl CI green 확인 → 머지
2. 릴리즈 실행 (jstack v0.0.4 / wdl v0.9.20): 최종 커밋 바인딩, specialist 환경, 계약 전면 실행(exit 0만),
   패키징 11단계 프로브, 3방향 다이제스트, 태그→draft→canary→발행. 런북: ~/.agents/skills/upstream-release-pipeline/references/release-runbook.md
   - 주의: diagram-fonts specialist 환경이 이 셸에 없음(양쪽 master에서도 동일) — 계약 실행 전 CI와 동일하게 구축 필요
   - 삭제 측정 플로어: 신규 support 스킬이라 플로어 인구 파일 갱신 필요할 수 있음 (annotations 유사 파일 위치 확인)
3. 롤아웃: 양쪽 머신 프로필 재설치 (rollout-runbook.md). Mac mini 디스크 98% 주의.
