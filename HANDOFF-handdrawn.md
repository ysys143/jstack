# HANDOFF — handdrawn-figures jstack 반입 (support 아키텍처)

## 상태 (갱신: support 전환 후 검증 중)
- worktree: /private/tmp/jstack-hf, branch feat/handdrawn-figures, base master f63d8c7
- 커밋됨: 1b69cc3 (public 버전) — 이후 support 전환은 미커밋 작업 트리 상태
- 전환 사유: Claude 리스팅 예산 5000자 중 master가 4979 — 여유 21자, 엔트리 최소 비용 29자라
  어떤 public 스킬도 추가 불가. support 본체 + svg-diagram 어댑터 경로가 유일한 무손실 해법.
- 전환 내용:
  - skills/public/artifacts/handdrawn-figures → skills/support/handdrawn-figures (git mv)
  - 카탈로그: visibility support, usedBy ["diagram"] (owner 주소 사용 — 스킬명 아님!)
  - svg-diagram: description에 "손그림, xkcd" 트리거 추가(+14폭, 예산 4993 예상), 본문에 라우팅 절 추가
  - 테스트 import 깊이 수정: _suite_lib ../../../, runtime/entry ../../../../
  - 인벤토리 재생성 완료(5408), 빌드 통과
- 남은 것: 스위트 통과 확인(handdrawn-figures·svg-diagram·host-audit) → svg-diagram 동결본 재동결 필요할 것
  → 커밋 → PR → 머지 → wdl 이식 → 릴리즈 파이프라인(upstream-release-pipeline 스킬)
- 함정: FREEZE_REFS=1은 의도적으로 1회 실패; refs 커밋 후 재실행. host-audit 예산은 display width 기준.
