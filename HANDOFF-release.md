# HANDOFF — handdrawn-figures 릴리즈 파이프라인 (2026-11-30 갱신2)

## 현재 상태
- jstack: #43 handdrawn + #44 버전 0.0.4 머지 완료. **PR #45 OPEN** (fix: help맵/CAPABILITIES/경계그래프/스위트심화) — CI 대기
- wdl: #226 handdrawn + #227 버전 0.9.20 머지 완료. **PR #228 OPEN** (같은 수정 이식)
- 정찰 계약 실행 2건 진행 중(구 트리 대상이라 무효지만 정찰 가치): j=shell 8627b2, w=shell 409f66
  - 발견된 실패 2종은 #45/#228로 수정 완료: ①help맵+경계그래프+CAPABILITIES 미등록 ②스위트 심도(커버리지 16/17, 삭제감도 16/40)
  - **완주 시 deletion floor 측정값이 나옴 → deletion-floors.json에 skills/handdrawn-figures 행 추가 필요(양쪽)** — 측정값은 recon 로그 끝의 parity 실패 출력에서 추출
- worktree: /private/tmp/jstack-hf (detached, fix 브랜치 커밋 ff86258), /private/tmp/wdl-hf (fix/handdrawn-contract-gaps)

## 검증된 사실
- 강화 스위트: 양쪽 handdrawn-figures 47/47, help 88/88 통과
- 삭제 감도 하한은 28로 보수 설정 — 전체 실행 측정 후 정확값으로 상향 가능
- wdl은 squash 머지만 허용, 라벨 필수(bug+@agent 또는 dependencies+@infra)
- 브랜치 삭제 시 열린 PR auto-close — 머지 후에만 삭제

## 환경 (계약 실행용)
- JSTACK_SPECIALIST_HOME=/private/tmp/jstack-specialists, WDL_SPECIALIST_HOME=/private/tmp/wdl-specialists
- STATECHART_NODE=/private/tmp/statechart-node/bin/node, TLA2TOOLS=/private/tmp/tla2tools.jar, JAVA=/opt/homebrew/opt/openjdk@17/bin/java
- 실행: node dist/packaging/run_contracts.js --deletion --output <빈증거디렉터리>

## 남은 파이프라인
1. recon 완주 → floor 측정값 추출 → deletion-floors.json 갱신을 #45/#228에 추가(또는 후속 PR)
2. #45/#228 머지 → 최종 커밋 확정
3. 양쪽 최종 전체 계약 실행(--deletion, exit 0 필수) — ~40분 병렬
4. 패키징 11단계(일부 이미 준비: /private/tmp/rel-j004, /private/tmp/rel-wdl-0920 — 단 최종 커밋 바뀌므로 전면 재생성 필수)
5. SHA256SUMS+RELEASE-EVIDENCE.md, 3방향 digest, 태그→draft→canary→발행 (jstack v0.0.4, wdl v0.9.20)
6. 롤아웃: 양 머신 프로필 재설치(rollout-runbook). MacBook ssh 연결됨.
