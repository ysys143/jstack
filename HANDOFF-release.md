# HANDOFF — handdrawn-figures 릴리즈 최종 단계 (2026-11-30 갱신4)

## 확정된 최종 커밋
- jstack: c844759 (master, #45 merge) — v0.0.4 릴리즈 대상
- wdl: 04986610 (master, #228 squash) — v0.9.20 릴리즈 대상

## 진행 중인 백그라운드
- jstack 최종 계약: shell 340fc5, 로그 /private/tmp/j004-final.log, 증거 /private/tmp/j004-final-evidence
- wdl 최종 계약: shell 6d2666, 로그 /private/tmp/wdl0920-final.log, 증거 /private/tmp/wdl0920-final-evidence
- 둘 다 "Full contracts with deletion controls: Full coverage" 정상 기동 확인, ~40분 소요
- jstack host probe: shell 80b5b5 (/private/tmp/rel-j004/hostprobe.log)

## 완료된 패키징 산출물 (최종 커밋 기준, 재생성 완료)
- /private/tmp/rel-j004/: ysys143-jstack-0.0.4.tgz, marketplace/, jstack-marketplace-0.0.4.zip (32.4MB)
  - inventory identical, release check True, build check True
- /private/tmp/rel-wdl-0920/: wedatalab-wdl-0.9.20.tgz, marketplace/, wdl-marketplace-0.9.20.zip (39.5MB)
  - wdl inventory identical, release/build check True
- 전임: /private/tmp/pred/pred-jstack/jstack-marketplace, /private/tmp/pred/pred-wdl/wdl-marketplace

## 남은 작업 순서
1. host_probe 완료 확인(양쪽 passed) → wdl host probe도 실행:
   cd /private/tmp/wdl-hf && node dist/packaging/host_probe.js --package /private/tmp/rel-wdl-0920/marketplace/plugins/wdl --host both --output /private/tmp/rel-wdl-0920/host-probe
2. lifecycle_probe(양쪽):
   node dist/packaging/lifecycle_probe.js --previous /private/tmp/pred/pred-jstack/jstack-marketplace --package <new pkg> --output <dir>
   wdl: --previous /private/tmp/pred/pred-wdl/wdl-marketplace --package /private/tmp/rel-wdl-0920/marketplace/plugins/wdl
   lifecycle probe는 장시간 — shell 백그라운드로
3. mod 테스트(claude plugin test) + claude plugin validate(경고 허용)
4. tarball 격리 검증 + zip 재추출 검증
5. 계약 완료 대기: exit 0, summary.json exitCode 0, validationMode full, deletionSkipped false 확인
   - 실패 시: 원인 분석 → 수정 PR → 최종 커밋 갱신 → 계약+패키징 전면 재실행
6. SHA256SUMS + RELEASE-EVIDENCE.md 작성, 3방향 digest 일치(계약 summary sourceSha256 = release.json = zip 재추출)
7. 태그 v0.0.4(jstack)·v0.9.20(wdl) → draft 릴리즈 4개 자산 → canary(draft 자산 다운로드+체크섬+임시프로필 설치+롤백드릴) → 발행
8. 롤아웃: rollout-runbook — Mac mini 3프로필+codex, MacBook ssh. wdl은 관리형 경로(wdl update) 사용
9. 머지된 브랜치·worktree·대용량 임시 산출물 정리

## 함정 메모
- grep -c 0매칭은 exit 1 — && 체인에 넣지 말 것
- wdl은 squash 머지만 허용, wdl 라벨 필수
- 계약 실행 증거 디렉터리는 비어있어야 함
- 삭제 측정 플로어: 스위트 통과가 선행(오염된 실측은 무효)
