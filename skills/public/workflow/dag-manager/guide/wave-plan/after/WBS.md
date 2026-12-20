# Lumen 노트 2.0 출시 (가상 샘플)

> 자동 생성 문서입니다. 손으로 고치지 말고 `wbs.json`을 `wbs.py`로 갱신한 뒤 다시 생성하세요.

- 갱신 시각: `2026-12-08T19:56:32+09:00`
- 목표: 동기화와 AI 기능을 포함한 2.0을 스토어에 출시한다
- 전체 진척률(잎 기준): **26/59 (44.1%)** (`wip` 4 · `open` 21[이 중 `ready` 11] · `waiting_gate` 3 · `blocked` 5 · `failed` 0 · `cancelled` 0)
- Wave 계획: 현재 Wave 0 · 불변식 통과
- 잔여 크리티컬 패스 (4단계): `2.6 -> 2.8 -> 6.6 -> 6.7`

## 1. 실시간 HOTL 대시보드

| 구분 | 현재 상태 |
| --- | --- |
| 진행 중 (`wip`) | `3.1.5`, `4.5`(정체 50.8h), `5.4`, `2.6`(정체 59.5h) |
| 즉시 착수 가능 (`ready`) | `2.7`(뒤 사슬 3), `4.7`(뒤 사슬 3), `4.8`(뒤 사슬 3), `1.6`(뒤 사슬 0), `1.7`(뒤 사슬 0), `2.9`(뒤 사슬 0), `3.1.6`(뒤 사슬 0), `3.1.7`(뒤 사슬 0), `3.2.4`(뒤 사슬 0), `4.6`(뒤 사슬 0), `5.5`(뒤 사슬 0) |
| 정체 의심 (`wip`, `>= 2h`) | `2.6`(정체 59.5h), `4.5`(정체 50.8h) |
| 승인 대기 (`waiting_gate` / `ready_gate`) | `1.9`, `6.4`, `5.6` |
| 별 모양 대기 경보 (`>= 12h`) | 없음 |
| 결정 대기 (`blocked`) | `5.8`, `3.2.5` |
| 일정 대기 (`blocked`) | `4.9`, `6.3`, `1.8` |

### 기준 축

- 동기화 안정성 우선
- AI 기능은 비용 상한 결정 뒤 노출

### 미확인 전제 (Unknowns)

- 공급자 한도 증액 승인 시점
- 법무 회신 시점

## 2. 선결조건 DAG

> 잎 노드가 59개로 많아 활성 노드 및 직접 선행 43개만 표시합니다. 전체 트리는 아래 표와 `WBS.html`을 참조하세요.

```mermaid
flowchart TD
    classDef done fill:#e7f5ec,stroke:#257a52,color:#102638,stroke-width:2px;
    classDef active fill:#eaf1ff,stroke:#2454a3,color:#102638,stroke-width:2.5px;
    classDef gate fill:#fff6e6,stroke:#b86214,color:#102638,stroke-width:2px;
    classDef ready fill:#f0fdf4,stroke:#15803d,color:#102638,stroke-dasharray:5 3;
    classDef blocked fill:#fef9c3,stroke:#ca8a04,color:#102638,stroke-width:2px;
    classDef failed fill:#fef2f2,stroke:#dc2626,color:#102638,stroke-width:2px;
    classDef pending fill:#ffffff,stroke:#64748b,color:#102638;
    classDef cancelled fill:#f8fafc,stroke:#94a3b8,color:#64748b,stroke-dasharray:4 4;
    subgraph SG_1["기반 · 인프라"]
        N_1_2e_6["1.6 비용 알림 설정 (READY)"]
        N_1_2e_9{"1.9 데이터 보존 기간 결정 (WAITING_GATE)"}
        N_1_2e_3["1.3 스테이징 환경 (DONE)"]
        N_1_2e_7["1.7 백업 · 복구 리허설 (READY)"]
        N_1_2e_8["1.8 부하 시험 환경 구축 (BLOCKED)"]
    end
    subgraph SG_2["계정 · 동기화"]
        N_2_2e_9["2.9 동기화 지연 지표 (READY)"]
        N_2_2e_5["2.5 충돌 해결 규칙 구현 (DONE)"]
        N_2_2e_6["2.6 오프라인 쓰기 대기열 (WIP STALE)"]
        N_2_2e_7["2.7 재시도 · 백오프 (READY)"]
        N_2_2e_8["2.8 다기기 동기화 시험 (OPEN)"]
    end
    subgraph SG_3["편집기"]
        N_3_2e_1_2e_1["3.1.1 블록 모델 (DONE)"]
        N_3_2e_1_2e_6["3.1.6 임베드 블록 (READY)"]
        N_3_2e_1_2e_7["3.1.7 서식 단축키 (READY)"]
        N_3_2e_1_2e_5["3.1.5 체크리스트 블록 (WIP)"]
        N_3_2e_2_2e_2["3.2.2 동시 편집 병합 (DONE)"]
        N_3_2e_2_2e_3["3.2.3 댓글 스레드 (DONE)"]
        N_3_2e_2_2e_5["3.2.5 편집 이력 보기 (BLOCKED)"]
        N_3_2e_2_2e_4["3.2.4 멘션 알림 (READY)"]
        N_3_2e_2_2e_6["3.2.6 이력 복원 (OPEN)"]
        N_3_2e_2_2e_7["3.2.7 협업 부하 시험 (OPEN)"]
    end
    subgraph SG_4["모바일 앱"]
        N_4_2e_1["4.1 iOS 셸 (DONE)"]
        N_4_2e_2["4.2 Android 셸 (DONE)"]
        N_4_2e_6["4.6 Android 위젯 (READY)"]
        N_4_2e_7["4.7 접근성 점검 (READY)"]
        N_4_2e_8["4.8 스토어 메타데이터 (READY)"]
        N_4_2e_5["4.5 iOS 위젯 (WIP STALE)"]
        N_4_2e_9["4.9 모바일 딥링크 (BLOCKED)"]
        N_4_2e_10["4.10 딥링크 시험 (OPEN)"]
    end
    subgraph SG_5["검색 · AI"]
        N_5_2e_1["5.1 검색 색인 (DONE)"]
        N_5_2e_3["5.3 요약 API (DONE)"]
        N_5_2e_5["5.5 의미 검색 (READY)"]
        N_5_2e_4["5.4 태그 추천 (WIP)"]
        N_5_2e_6{"5.6 AI 비용 상한 결정 (WAITING_GATE)"}
        N_5_2e_8["5.8 개인정보 검토 (BLOCKED)"]
        N_5_2e_7["5.7 AI 기능 기본 노출 (OPEN)"]
        N_5_2e_9["5.9 AI 약관 문구 (OPEN)"]
    end
    subgraph SG_6["출시 준비"]
        N_6_2e_1["6.1 릴리스 체크리스트 (DONE)"]
        N_6_2e_4{"6.4 가격 정책 확정 (WAITING_GATE)"}
        N_6_2e_3["6.3 문서 사이트 번역 (BLOCKED)"]
        N_6_2e_5["6.5 스토어 심사 제출 (OPEN)"]
        N_6_2e_8["6.8 번역 문서 반영 (OPEN)"]
        N_6_2e_6{"6.6 출시 승인 (OPEN)"}
        N_6_2e_7["6.7 공지 · 메일 발송 (OPEN)"]
    end
    N_3_2e_1_2e_1 --> N_3_2e_1_2e_5
    N_4_2e_1 --> N_4_2e_5
    N_4_2e_2 --> N_4_2e_9
    N_5_2e_1 --> N_5_2e_5
    N_5_2e_3 --> N_5_2e_4
    N_5_2e_3 --> N_5_2e_6
    N_5_2e_3 --> N_5_2e_8
    N_6_2e_1 --> N_6_2e_3
    N_4_2e_7 --> N_6_2e_5
    N_4_2e_8 --> N_6_2e_5
    N_6_2e_4 --> N_6_2e_5
    N_2_2e_5 --> N_2_2e_6
    N_2_2e_5 --> N_2_2e_7
    N_3_2e_2_2e_2 --> N_3_2e_2_2e_3
    N_3_2e_2_2e_2 --> N_3_2e_2_2e_5
    N_4_2e_9 --> N_4_2e_10
    N_5_2e_6 --> N_5_2e_7
    N_5_2e_8 --> N_5_2e_9
    N_6_2e_3 --> N_6_2e_8
    N_1_2e_3 --> N_1_2e_7
    N_1_2e_3 --> N_1_2e_8
    N_2_2e_6 --> N_2_2e_8
    N_2_2e_7 --> N_2_2e_8
    N_3_2e_2_2e_3 --> N_3_2e_2_2e_4
    N_3_2e_2_2e_5 --> N_3_2e_2_2e_6
    N_3_2e_2_2e_2 --> N_3_2e_2_2e_7
    N_1_2e_8 --> N_3_2e_2_2e_7
    N_6_2e_5 --> N_6_2e_6
    N_5_2e_7 --> N_6_2e_6
    N_2_2e_8 --> N_6_2e_6
    N_6_2e_6 --> N_6_2e_7
    class N_1_2e_6 ready;
    class N_1_2e_9 gate;
    class N_2_2e_9 ready;
    class N_3_2e_1_2e_1 done;
    class N_3_2e_1_2e_6 ready;
    class N_3_2e_1_2e_7 ready;
    class N_4_2e_1 done;
    class N_4_2e_2 done;
    class N_4_2e_6 ready;
    class N_4_2e_7 ready;
    class N_4_2e_8 ready;
    class N_5_2e_1 done;
    class N_5_2e_3 done;
    class N_6_2e_1 done;
    class N_6_2e_4 gate;
    class N_2_2e_5 done;
    class N_3_2e_1_2e_5 active;
    class N_3_2e_2_2e_2 done;
    class N_4_2e_5 active;
    class N_4_2e_9 blocked;
    class N_5_2e_5 ready;
    class N_5_2e_4 active;
    class N_5_2e_6 gate;
    class N_5_2e_8 blocked;
    class N_6_2e_3 blocked;
    class N_6_2e_5 pending;
    class N_1_2e_3 done;
    class N_2_2e_6 active;
    class N_2_2e_7 ready;
    class N_3_2e_2_2e_3 done;
    class N_3_2e_2_2e_5 blocked;
    class N_4_2e_10 pending;
    class N_5_2e_7 pending;
    class N_5_2e_9 pending;
    class N_6_2e_8 pending;
    class N_1_2e_7 ready;
    class N_1_2e_8 blocked;
    class N_2_2e_8 pending;
    class N_3_2e_2_2e_4 ready;
    class N_3_2e_2_2e_6 pending;
    class N_3_2e_2_2e_7 pending;
    class N_6_2e_6 pending;
    class N_6_2e_7 pending;
```

### Wave 배치 (남은 작업)

| Wave | 카드 |
| --- | --- |
| Wave 0 · 현재 | `2.6`, `2.7`, `3.1.5`, `4.5`, `5.4` |
| Wave 1 | `2.8`, `4.7`, `4.8`, `5.6`, `6.4` |
| Wave 2 | `1.6`, `1.7`, `1.9`, `5.7`, `6.5` |
| Wave 3 | `2.9`, `3.1.6`, `3.1.7`, `3.2.4`, `6.6` |
| Wave 4 | `4.6`, `5.5`, `6.7` |
| Wave 5 | `3.2.6`, `3.2.7`, `4.10`, `5.9`, `6.8` |
| Wave 미배정 (5장) | `1.8`, `3.2.5`, `4.9`, `5.8`, `6.3` |

## 3. WBS 간트 (Wave 축)

| WBS | 항목 | 담당 | 상태 · 진척 | 완료 | W0 · 현재 | W1 | W2 | W3 | W4 | W5 | Wave 미배정 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `1` | **기반 · 인프라** |  | **5/9** | ▬▬ | ▬▬ | ▬▬ | ▬▬ | ▬▬ | ▬▬ | ▬▬ | ▬▬ |
| `1.6` | &nbsp;&nbsp;비용 알림 설정 | lane-ops | `open` |  |  |  | ██ |  |  |  |  |
| `1.7` | &nbsp;&nbsp;백업 · 복구 리허설 | lane-ops | `open` |  |  |  | ██ |  |  |  |  |
| `1.8` | &nbsp;&nbsp;부하 시험 환경 구축 | lane-ops | `blocked` (일정 대기) |  |  |  |  |  |  |  | ██ |
| `1.9` | &nbsp;&nbsp;데이터 보존 기간 결정 | human:pm | `waiting_gate` |  |  |  | ██ |  |  |  |  |
| `2` | **계정 · 동기화** |  | **5/9** | ▬▬ | ▬▬ | ▬▬ | ▬▬ | ▬▬ |  |  |  |
| `2.6` | &nbsp;&nbsp;오프라인 쓰기 대기열 | lane-sync | `wip` (정체 59.5h) |  | ██ |  |  |  |  |  |  |
| `2.7` | &nbsp;&nbsp;재시도 · 백오프 | lane-sync | `open` |  | ██ |  |  |  |  |  |  |
| `2.8` | &nbsp;&nbsp;다기기 동기화 시험 | lane-sync | `open` |  |  | ██ |  |  |  |  |  |
| `2.9` | &nbsp;&nbsp;동기화 지연 지표 | lane-ops | `open` |  |  |  |  | ██ |  |  |  |
| `3` | **편집기** |  | **7/14** | ▬▬ | ▬▬ | ▬▬ | ▬▬ | ▬▬ | ▬▬ | ▬▬ | ▬▬ |
| `3.1` | &nbsp;&nbsp;**블록 편집** |  | **4/7** | ▬▬ | ▬▬ | ▬▬ | ▬▬ | ▬▬ |  |  |  |
| `3.1.5` | &nbsp;&nbsp;&nbsp;&nbsp;체크리스트 블록 | lane-editor | `wip` |  | ██ |  |  |  |  |  |  |
| `3.1.6` | &nbsp;&nbsp;&nbsp;&nbsp;임베드 블록 | lane-editor | `open` |  |  |  |  | ██ |  |  |  |
| `3.1.7` | &nbsp;&nbsp;&nbsp;&nbsp;서식 단축키 | lane-editor | `open` |  |  |  |  | ██ |  |  |  |
| `3.2` | &nbsp;&nbsp;**협업** |  | **3/7** | ▬▬ | ▬▬ | ▬▬ | ▬▬ | ▬▬ | ▬▬ | ▬▬ | ▬▬ |
| `3.2.4` | &nbsp;&nbsp;&nbsp;&nbsp;멘션 알림 | lane-editor | `open` |  |  |  |  | ██ |  |  |  |
| `3.2.5` | &nbsp;&nbsp;&nbsp;&nbsp;편집 이력 보기 | lane-editor | `blocked` (결정 대기) |  |  |  |  |  |  |  | ██ |
| `3.2.6` | &nbsp;&nbsp;&nbsp;&nbsp;이력 복원 | lane-editor | `open` |  |  |  |  |  |  | ██ |  |
| `3.2.7` | &nbsp;&nbsp;&nbsp;&nbsp;협업 부하 시험 | lane-editor | `open` |  |  |  |  |  |  | ██ |  |
| `4` | **모바일 앱** |  | **4/10** | ▬▬ | ▬▬ | ▬▬ | ▬▬ | ▬▬ | ▬▬ | ▬▬ | ▬▬ |
| `4.5` | &nbsp;&nbsp;iOS 위젯 | lane-mobile | `wip` (정체 50.8h) |  | ██ |  |  |  |  |  |  |
| `4.6` | &nbsp;&nbsp;Android 위젯 | lane-mobile | `open` |  |  |  |  |  | ██ |  |  |
| `4.7` | &nbsp;&nbsp;접근성 점검 | lane-mobile | `open` |  |  | ██ |  |  |  |  |  |
| `4.8` | &nbsp;&nbsp;스토어 메타데이터 | lane-mobile | `open` |  |  | ██ |  |  |  |  |  |
| `4.9` | &nbsp;&nbsp;모바일 딥링크 | lane-mobile | `blocked` (일정 대기) |  |  |  |  |  |  |  | ██ |
| `4.10` | &nbsp;&nbsp;딥링크 시험 | lane-mobile | `open` |  |  |  |  |  |  | ██ |  |
| `5` | **검색 · AI** |  | **3/9** | ▬▬ | ▬▬ | ▬▬ | ▬▬ | ▬▬ | ▬▬ | ▬▬ | ▬▬ |
| `5.4` | &nbsp;&nbsp;태그 추천 | lane-ai | `wip` |  | ██ |  |  |  |  |  |  |
| `5.5` | &nbsp;&nbsp;의미 검색 | lane-ai | `open` |  |  |  |  |  | ██ |  |  |
| `5.6` | &nbsp;&nbsp;AI 비용 상한 결정 | human:pm | `waiting_gate` |  |  | ██ |  |  |  |  |  |
| `5.7` | &nbsp;&nbsp;AI 기능 기본 노출 | lane-ai | `open` |  |  |  | ██ |  |  |  |  |
| `5.8` | &nbsp;&nbsp;개인정보 검토 | lane-ai | `blocked` (결정 대기) |  |  |  |  |  |  |  | ██ |
| `5.9` | &nbsp;&nbsp;AI 약관 문구 | lane-ai | `open` |  |  |  |  |  |  | ██ |  |
| `6` | **출시 준비** |  | **2/8** | ▬▬ | ▬▬ | ▬▬ | ▬▬ | ▬▬ | ▬▬ | ▬▬ | ▬▬ |
| `6.3` | &nbsp;&nbsp;문서 사이트 번역 | lane-ops | `blocked` (일정 대기) |  |  |  |  |  |  |  | ██ |
| `6.4` | &nbsp;&nbsp;가격 정책 확정 | human:pm | `waiting_gate` |  |  | ██ |  |  |  |  |  |
| `6.5` | &nbsp;&nbsp;스토어 심사 제출 | lane-mobile | `open` |  |  |  | ██ |  |  |  |  |
| `6.6` | &nbsp;&nbsp;출시 승인 | human:pm | `open` |  |  |  |  | ██ |  |  |  |
| `6.7` | &nbsp;&nbsp;공지 · 메일 발송 | lane-ops | `open` |  |  |  |  |  | ██ |  |  |
| `6.8` | &nbsp;&nbsp;번역 문서 반영 | lane-ops | `open` |  |  |  |  |  |  | ██ |  |

> 끝난 항목 26개와 모두 끝난 그룹 0개는 숨겼습니다. 전체는 아래 계층 트리를 보세요.

## 4. WBS 계층 트리 및 상태

| 코드 | 작업명 | 상태 / 진척 | 선행 (`after`) | 담당 · 검증 | 상세 · 대기 · 증거 |
| --- | --- | --- | --- | --- | --- |
| `1` | **기반 · 인프라** | **5/9** (wip 0) | - | - | - |
| `1.1` | &nbsp;&nbsp;모노레포 정리 | `done` | - | lane-ops | - |
| `1.2` | &nbsp;&nbsp;CI 파이프라인 | `done` | `1.1` | lane-ops | - |
| `1.3` | &nbsp;&nbsp;스테이징 환경 | `done` | `1.2` | lane-ops | - |
| `1.4` | &nbsp;&nbsp;관측 대시보드 | `done` | `1.3` | lane-ops | - |
| `1.5` | &nbsp;&nbsp;비밀 관리 이전 | `done` | `1.2` | lane-ops | - |
| `1.6` | &nbsp;&nbsp;비용 알림 설정 | `open` (`ready`) | - | lane-ops | - |
| `1.7` | &nbsp;&nbsp;백업 · 복구 리허설 | `open` (`ready`) | `1.3` | lane-ops | - |
| `1.8` | &nbsp;&nbsp;부하 시험 환경 구축 | `blocked` | `1.3` | lane-ops | **대기(schedule):** 클라우드 공급자 한도 증액 승인 (2026-12-05 10:00~) |
| `1.9` | &nbsp;&nbsp;데이터 보존 기간 결정 | `waiting_gate` | - | human:pm | - |
| `2` | **계정 · 동기화** | **5/9** (wip 1) | - | - | - |
| `2.1` | &nbsp;&nbsp;로그인 API | `done` | - | lane-sync | - |
| `2.2` | &nbsp;&nbsp;OAuth 연동 | `done` | `2.1` | lane-sync | - |
| `2.3` | &nbsp;&nbsp;세션 관리 | `done` | `2.1` | lane-sync | - |
| `2.4` | &nbsp;&nbsp;동기화 프로토콜 설계 | `done` | - | lane-sync | - |
| `2.5` | &nbsp;&nbsp;충돌 해결 규칙 구현 | `done` | `2.4` | lane-sync | - |
| `2.6` | &nbsp;&nbsp;오프라인 쓰기 대기열 | `wip` | `2.5` | lane-sync | - |
| `2.7` | &nbsp;&nbsp;재시도 · 백오프 | `open` (`ready`) | `2.5` | lane-sync | - |
| `2.8` | &nbsp;&nbsp;다기기 동기화 시험 | `open` | `2.6`, `2.7` | lane-sync | - |
| `2.9` | &nbsp;&nbsp;동기화 지연 지표 | `open` (`ready`) | - | lane-ops | - |
| `3` | **편집기** | **7/14** (wip 1) | - | - | - |
| `3.1` | &nbsp;&nbsp;**블록 편집** | **4/7** (wip 1) | - | - | - |
| `3.1.1` | &nbsp;&nbsp;&nbsp;&nbsp;블록 모델 | `done` | - | lane-editor | - |
| `3.1.2` | &nbsp;&nbsp;&nbsp;&nbsp;표 블록 | `done` | `3.1.1` | lane-editor | - |
| `3.1.3` | &nbsp;&nbsp;&nbsp;&nbsp;코드 블록 | `done` | `3.1.1` | lane-editor | - |
| `3.1.4` | &nbsp;&nbsp;&nbsp;&nbsp;이미지 붙여넣기 | `done` | `3.1.1` | lane-editor | - |
| `3.1.5` | &nbsp;&nbsp;&nbsp;&nbsp;체크리스트 블록 | `wip` | `3.1.1` | lane-editor | - |
| `3.1.6` | &nbsp;&nbsp;&nbsp;&nbsp;임베드 블록 | `open` (`ready`) | - | lane-editor | - |
| `3.1.7` | &nbsp;&nbsp;&nbsp;&nbsp;서식 단축키 | `open` (`ready`) | - | lane-editor | - |
| `3.2` | &nbsp;&nbsp;**협업** | **3/7** (wip 0) | - | - | - |
| `3.2.1` | &nbsp;&nbsp;&nbsp;&nbsp;실시간 커서 | `done` | - | lane-editor | - |
| `3.2.2` | &nbsp;&nbsp;&nbsp;&nbsp;동시 편집 병합 | `done` | `3.2.1` | lane-editor | - |
| `3.2.3` | &nbsp;&nbsp;&nbsp;&nbsp;댓글 스레드 | `done` | `3.2.2` | lane-editor | - |
| `3.2.4` | &nbsp;&nbsp;&nbsp;&nbsp;멘션 알림 | `open` (`ready`) | `3.2.3` | lane-editor | - |
| `3.2.5` | &nbsp;&nbsp;&nbsp;&nbsp;편집 이력 보기 | `blocked` | `3.2.2` | lane-editor | **대기(decision):** 이력 보관 정책 결정 (2026-12-04 15:00~) |
| `3.2.6` | &nbsp;&nbsp;&nbsp;&nbsp;이력 복원 | `open` | `3.2.5` | lane-editor | - |
| `3.2.7` | &nbsp;&nbsp;&nbsp;&nbsp;협업 부하 시험 | `open` | `3.2.2`, `1.8` | lane-editor | - |
| `4` | **모바일 앱** | **4/10** (wip 1) | - | - | - |
| `4.1` | &nbsp;&nbsp;iOS 셸 | `done` | - | lane-mobile | - |
| `4.2` | &nbsp;&nbsp;Android 셸 | `done` | - | lane-mobile | - |
| `4.3` | &nbsp;&nbsp;푸시 알림 인프라 | `done` | `4.1` | lane-mobile | - |
| `4.4` | &nbsp;&nbsp;오프라인 저장소 | `done` | `4.1` | lane-mobile | - |
| `4.5` | &nbsp;&nbsp;iOS 위젯 | `wip` | `4.1` | lane-mobile | - |
| `4.6` | &nbsp;&nbsp;Android 위젯 | `open` (`ready`) | - | lane-mobile | - |
| `4.7` | &nbsp;&nbsp;접근성 점검 | `open` (`ready`) | - | lane-mobile | - |
| `4.8` | &nbsp;&nbsp;스토어 메타데이터 | `open` (`ready`) | - | lane-mobile | - |
| `4.9` | &nbsp;&nbsp;모바일 딥링크 | `blocked` | `4.2` | lane-mobile | **대기(schedule):** 도메인 소유 검증 대기 (2026-12-06 09:00~) |
| `4.10` | &nbsp;&nbsp;딥링크 시험 | `open` | `4.9` | lane-mobile | - |
| `5` | **검색 · AI** | **3/9** (wip 1) | - | - | - |
| `5.1` | &nbsp;&nbsp;검색 색인 | `done` | - | lane-ai | - |
| `5.2` | &nbsp;&nbsp;검색 화면 | `done` | `5.1` | lane-ai | - |
| `5.3` | &nbsp;&nbsp;요약 API | `done` | - | lane-ai | - |
| `5.4` | &nbsp;&nbsp;태그 추천 | `wip` | `5.3` | lane-ai | - |
| `5.5` | &nbsp;&nbsp;의미 검색 | `open` (`ready`) | `5.1` | lane-ai | - |
| `5.6` | &nbsp;&nbsp;AI 비용 상한 결정 | `waiting_gate` | `5.3` | human:pm | - |
| `5.7` | &nbsp;&nbsp;AI 기능 기본 노출 | `open` | `5.6` | lane-ai | - |
| `5.8` | &nbsp;&nbsp;개인정보 검토 | `blocked` | `5.3` | lane-ai | **대기(decision):** 법무 회신 대기 (2026-12-05 17:30~) |
| `5.9` | &nbsp;&nbsp;AI 약관 문구 | `open` | `5.8` | lane-ai | - |
| `6` | **출시 준비** | **2/8** (wip 0) | - | - | - |
| `6.1` | &nbsp;&nbsp;릴리스 체크리스트 | `done` | - | lane-ops | - |
| `6.2` | &nbsp;&nbsp;베타 피드백 정리 | `done` | - | lane-ops | - |
| `6.3` | &nbsp;&nbsp;문서 사이트 번역 | `blocked` | `6.1` | lane-ops | **대기(schedule):** 번역 업체 계약 대기 (2026-12-03 11:00~) |
| `6.4` | &nbsp;&nbsp;가격 정책 확정 | `waiting_gate` | - | human:pm | - |
| `6.5` | &nbsp;&nbsp;스토어 심사 제출 | `open` | `4.7`, `4.8`, `6.4` | lane-mobile | - |
| `6.6` | &nbsp;&nbsp;출시 승인 | `open` | `6.5`, `5.7`, `2.8` | human:pm | - |
| `6.7` | &nbsp;&nbsp;공지 · 메일 발송 | `open` | `6.6` | lane-ops | - |
| `6.8` | &nbsp;&nbsp;번역 문서 반영 | `open` | `6.3` | lane-ops | - |

## 7. 이해 확인

미확인 26 · 재확인 대상 0 · 확인 0 · 건너뜀 0

| 카드 | 상태 | 무엇을 | 왜 |
| --- | --- | --- | --- |
| `1.1` 모노레포 정리 | 미확인 | - | - |
| `2.1` 로그인 API | 미확인 | - | - |
| `2.4` 동기화 프로토콜 설계 | 미확인 | - | - |
| `3.1.1` 블록 모델 | 미확인 | - | - |
| `3.2.1` 실시간 커서 | 미확인 | - | - |
| `4.1` iOS 셸 | 미확인 | - | - |
| `4.2` Android 셸 | 미확인 | - | - |
| `5.1` 검색 색인 | 미확인 | - | - |
| `5.3` 요약 API | 미확인 | - | - |
| `6.1` 릴리스 체크리스트 | 미확인 | - | - |
| `6.2` 베타 피드백 정리 | 미확인 | - | - |
| `1.2` CI 파이프라인 | 미확인 | - | - |
| `2.2` OAuth 연동 | 미확인 | - | - |
| `2.3` 세션 관리 | 미확인 | - | - |
| `2.5` 충돌 해결 규칙 구현 | 미확인 | - | - |
| `3.1.2` 표 블록 | 미확인 | - | - |
| `3.1.3` 코드 블록 | 미확인 | - | - |
| `3.1.4` 이미지 붙여넣기 | 미확인 | - | - |
| `3.2.2` 동시 편집 병합 | 미확인 | - | - |
| `4.3` 푸시 알림 인프라 | 미확인 | - | - |
| `4.4` 오프라인 저장소 | 미확인 | - | - |
| `5.2` 검색 화면 | 미확인 | - | - |
| `1.3` 스테이징 환경 | 미확인 | - | - |
| `1.5` 비밀 관리 이전 | 미확인 | - | - |
| `3.2.3` 댓글 스레드 | 미확인 | - | - |
| `1.4` 관측 대시보드 | 미확인 | - | - |
