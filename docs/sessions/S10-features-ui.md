# S10. 공용 화면

[← S09](S09-client-sdk.md) · [세션 목록](README.md) · [S11 →](S11-windows-app.md)

## 목표
승인된 프로토타입을 실제 데이터와 연결된 공용 화면으로 만든다.

## 작업 환경
Windows · 브랜치 `feat/shared-features`

## 선행 조건
- S04, S09 병합
- 가능하면 [M-03 이미지](../manual-tasks.md#m-03-이미지-생성) A-01 ~ A-04

## 먼저 읽을 문서
- [product/ux.md](../product/ux.md)
- [product/pairing.md](../product/pairing.md)
- [product/feature-matrix.md](../product/feature-matrix.md)
- [architecture/packages.md](../architecture/packages.md)
- [architecture/client.md](../architecture/client.md)

## 범위
**포함**

- `features`: 첫 실행, 연결, 타임라인, 작성, 받는 기기, 빠른 패널, 설정, 기기 관리
- PC와 폰 배치

**제외**

- 실제 OS 기능(가짜 어댑터 사용)

## S04에서 넘어온 것
- 승인된 화면은 [UX 설계](../product/ux.md)와 Storybook의 `Flows`에 있습니다.
- **재사용:** `packages/features/src`의 표시 부품과 순수 함수. **삭제:** `apps/storybook/src/flows`의 상태(`world*.ts`)와 가짜 화면. 필요한 예시는 가짜 어댑터로 옮깁니다.
- 1,000개를 끝까지 넘기면 한 프레임이 최대 약 0.4초 걸렸습니다(개발 모드). 줄을 60개씩 더 그리는 임시 방법이라 화면에 보이는 줄만 그리도록 바꿔야 합니다. 측정: `node scripts/walk-flows.mjs <폴더> <주소> thousand`(`apps/storybook`)
- 복구 코드를 덜 입력하면 "등록키가 모자라요"라고 나옵니다. 복구 코드용 문구로 나눕니다.
- 단축키가 겹치는 앱 목록과 설정의 스위치는 화면만 있고 동작하지 않습니다.

## S07에서 넘어온 것
- 6자리 연결의 **새 기기 화면에 확인 단계**를 추가합니다. "기존 기기에 연결됐다고 나왔나요?" `네` / `아니요`. [이유](../architecture/security.md#연결-절차)
- 그림은 0~255 번호로 옵니다. 순서가 고정된 그림 256개와 한/영 이름을 만들어야 합니다. 앱 버전마다 달라지면 서로 다른 그림이 나오므로 한 번 정하면 바꾸지 않습니다. 헷갈리는 그림은 피하고, 한 묶음에 같은 그림이 두 번 나올 수 있으니 React `key`로 그림 이름을 쓰지 않습니다.
- 등록키와 복구 코드의 문자와 길이는 `core`의 `start-code.ts`에 있습니다. `start-entry.ts`의 같은 상수를 이것으로 바꿉니다.
- 모르는 종류의 항목은 `{ kind: "unknown" }`으로 옵니다.

## S09에서 넘어온 것
- 공개 API와 예제는 [클라이언트 SDK](../architecture/client.md)에 있습니다. `Observable`은 `useSyncExternalStore`에 그대로 넣습니다.
- 항목 상태는 `item.state` 하나입니다. "다시 시도"는 `canRetry`, "보냄"은 `step`으로 정하고, `deliveredTo`가 비어 있어도 실패로 보이지 않게 합니다.
- 받는 파일이 20MiB(`autoDownloadBytes`)를 넘으면 `offered`로 멈춰 있으므로 "받기" 버튼이 필요합니다.
- `failed`의 이유(`ItemFailure`)와 `JoinFailure`, `CreateSpaceError`, 연결의 `StopReason`마다 문구가 필요합니다. `replaced`에는 "여기서 쓰기"(`start`), `openClient`의 `damaged`와 `removed`에는 다시 연결하는 길(`forgetSpace`, `forget`)을 줍니다.
- 가짜 데이터로 그릴 때는 `testing`의 `FakeRelay`에 실제 `client`를 붙일 수 있습니다. 전체 흐름의 상대는 `pnpm device`를 씁니다.
- 복구 코드, 단축어 토큰, 링크 미리보기 만들기는 `client`에 없습니다. 이미지 미리보기도 화면이 만들어 `sendFile`의 `preview`로 넘깁니다.

## 작업
1. 화면 상태와 표시를 분리하고 `client` 구독과 연결
2. 기능 여부(`capabilities`)에 따라 화면 구성
3. 항목 종류별 표시 부품 등록 방식. 텍스트, 링크, 이미지, 파일, 알 수 없음
4. 목록 가상화, 검색, 필터, 고정
5. 전송 진행, 재시도, 취소
6. 단축키 설정, 예외 앱, 자동 복사, 알림 미리보기, 보관 기간
7. 링크 미리보기는 **보내는 기기에서만** 생성하고 끌 수 있게 함
8. 한/영 문구 완성, 날짜와 용량 형식
9. S04 프로토타입 중 대체된 코드 삭제

## 완료 기준
- [x] 가짜 어댑터로 모든 흐름 동작
- [x] 1,000개 항목에서 스크롤과 검색이 끊기지 않음
- [x] 접근성 자동 검사 오류 0, 키보드만으로 완료
- [x] 번역 누락 0

## 검증 방법
- 실제 relay에 브라우저 두 개를 연결해 확인
- 375, 768, 1280px에서 한/영 캡처 비교

## 위험과 대안
- 플랫폼별 분기가 늘어남 → 기능 여부로만 나누고 앱별 추가 영역은 슬롯으로 제공

## 다음 세션에 넘길 것
- 앱이 구현해야 할 어댑터 목록
- 화면 진입점

## 복사용 프롬프트

```text
Sharely S10 "공용 화면" 세션을 진행해 줘.

먼저 CLAUDE.md와 docs/sessions/S10-features-ui.md를 읽고, 이어서 아래 문서를 읽어 줘.
- docs/product/ux.md
- docs/product/pairing.md
- docs/product/feature-matrix.md
- docs/architecture/packages.md
- docs/architecture/client.md

목표: 승인된 프로토타입을 실제 데이터와 연결된 공용 화면으로 만든다.

이번 세션에서 특히 중요한 점:
S04에서 승인한 흐름을 지키면서 빈 상태, 로딩, 오류, 오프라인까지 완성도 있게 만들어 줘. 화면 파일에 통신이나 암호화 로직이 들어가지 않게 해 줘.

진행 방법:
1. 선행 조건이 끝났는지 실제로 확인하고, 빠진 것이 있으면 먼저 알려 줘.
2. 저장소의 현재 코드와 문서를 비교하고, 달라진 라이브러리와 플랫폼 제한은 공식 문서로 다시 확인해 줘.
3. 짧은 구현 계획을 세운 뒤 최신 main에서 `feat/shared-features` 브랜치를 만들어 진행해 줘.
4. 세션 문서의 "제외" 항목은 하지 말고, 필요해 보이면 제안만 해 줘.
5. 완료 기준을 하나씩 실제로 검증해 줘. 확인하지 못한 것은 이유와 함께 그대로 적어 줘.
6. 세션 문서의 "세션 결과", docs/README.md의 진행표, 바뀐 설계 문서와 다음 세션 문서를 갱신해 줘.
7. PR을 열고 내가 직접 할 일을 정리해 줘. 병합은 내가 할게.
```

## 세션 결과
PR: [#14](https://github.com/GWANGUIAN/sharely/pull/14) · 2026-12-31, Windows 11, Node 24

**완료한 것**
- `features`: 화면 없는 상태(`state/`)와 표시를 나누고 실제 `client`에 연결. 진입점은 `openApp`과 `SharelyApp`
- 빈 상태, 로딩, 저장소 손상과 가득 참, 오프라인, 다른 창에서 사용 중, 연결 해제됨, 업데이트 필요 화면
- `platform`: 화면에 필요한 인터페이스와 가짜 구현. `client`: `reconnect`
- `i18n`: 문구, 날짜와 용량 형식, 순서가 고정된 확인용 그림 256개
- Storybook의 `Flows`: 가짜 서버에 실제 `client`를 붙인 기기들로 교체. S04의 상태와 가짜 화면은 삭제
- 화면 파일에 통신이나 암호화 코드가 들어가면 실패하는 린트 규칙

구조, 진입점, 어댑터 목록은 [공용 화면](../architecture/features.md)에 있습니다.

**완료 기준 확인**
| 기준 | 결과 |
|---|---|
| 가짜 어댑터로 모든 흐름 | 통과. 스토리 테스트와 `walk-flows.mjs`(연결 두 가지, 타임라인, 파일, 단축키, 설정) |
| 1,000개에서 스크롤과 검색 | 통과. 프레임 중앙값 17ms, 95% 20ms, 최대 23ms(S04는 최대 약 400ms). 검색은 글자마다 7~39ms. 그리는 줄은 최대 30개. 이 PC의 Chromium, 개발 모드 |
| 접근성 자동 검사, 키보드 | 통과. 두 테마에서 오류 0. 6자리 연결과 타임라인, 설정을 키보드만으로 끝냄 |
| 번역 누락 | 0. 타입과 테스트로 확인 |

- **실제 중계 서버:** 이 PC에서 `wrangler dev`로 켠 서버에 분리된 브라우저 두 개를 연결했습니다. 6자리와 그림 확인, 양방향 텍스트와 도착 표시, 12MB 파일, 연결 해제 알림까지 됐습니다. 배포된 서버에는 등록키를 새로 만들어야 해서 연결하지 않았습니다.
- **캡처 비교:** 375, 768, 1280px 한/영을 S04 화면과 비교했습니다. 의도한 차이(설정 추가, 복구 코드 없음, 실제 사진 미리보기)만 있고 잘리는 곳은 없습니다.

**계획과 달라진 것**
- 복구 코드는 `client`에 기능이 없어 화면에서 숨겼습니다. 병합 뒤 [#16](https://github.com/GWANGUIAN/sharely/pull/16)에서 [완성했습니다](../product/pairing.md#복구-코드).
- `capabilities`의 `globalHotkeys`, `receiveFromShareSheet`를 없앴습니다. 어댑터가 있는지로 알 수 있습니다.
- 링크 제목은 인터페이스와 설정만 있습니다. 실제로 읽는 것은 S11부터 앱이 구현합니다.
- 이미지 A-01~A-04가 없어 아이콘을 씁니다.

**확인하지 못한 것**
- 실제 OS 기능(단축키, 클립보드, 알림, 카메라): 이 세션에서 제외. 가짜 어댑터로만 확인
- 실제 폰과 Safari: 앱이 아직 없음. Chromium의 폰 크기로만 확인
- 스크린리더로 직접 듣기: 자동 검사와 이름, 역할만 확인
- 256개 그림이 서로 헷갈리지 않는지 여러 사람에게 확인
