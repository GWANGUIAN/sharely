# 중계 서버

`relay.sharely.stream`에서 동작하는 Cloudflare Worker입니다. S08에서 배포했습니다. 메시지 형식은 [프로토콜](protocol.md)에 있습니다.

## 구성
| 자원 | 역할 |
|---|---|
| Worker (Hono) | 입력 검증, 인증, 요청 제한, 라우팅 |
| `SpaceObject` | 공간별 1개. WebSocket, 항목 순번, 명단, 수신 확인, 만료 처리, 푸시 |
| `PairingObject` | 연결별 1개. 2분 뒤 스스로 삭제 |
| D1 | 등록키 해시, 공간 목록과 사용량, 6자리 코드의 해시, 복구 묶음 |
| R2 | 암호화된 파일 조각 |

| 환경 | Worker, D1, R2 이름 | 주소 | 총량 |
|---|---|---|---|
| 미리보기 | `sharely-relay-preview` | `sharely-relay-preview.<계정>.workers.dev` | 100MiB |
| 운영 | `sharely-relay` | `relay.sharely.stream` | 8GiB |

코드는 `routes`(HTTP), `space`와 `pairing`(Durable Object), `repositories`(D1), `security`, `push`(FCM과 Web Push 전송)로 나누고, 도메인 규칙은 `core`의 순수 함수로 둡니다.

## HTTP 경로
본문 스키마는 `packages/protocol/src/http.ts`에 있습니다. 실패하면 항상 [오류 형식](protocol.md#오류)의 본문을 돌려줍니다.

```
POST   /v1/spaces                                등록키와 첫 명단으로 공간 만들기
GET    /v1/spaces/:space/socket                  실시간 연결
POST   /v1/pairings                              연결 시작            (토큰)
POST   /v1/pairings/find                         6자리 코드로 찾기
GET    /v1/pairings/:pairing/socket              연결 절차용 WebSocket
POST   /v1/spaces/:space/blobs                   업로드 시작          (토큰)
GET    /v1/spaces/:space/blobs/:blob             올라온 조각 목록     (토큰)
DELETE /v1/spaces/:space/blobs/:blob             업로드 취소          (토큰)
PUT    /v1/spaces/:space/blobs/:blob/:index      조각 업로드          (토큰)
GET    /v1/spaces/:space/blobs/:blob/:index      조각 다운로드        (토큰)
PUT    /v1/spaces/:space/recovery                복구 묶음 보관       (토큰)
POST   /v1/recovery/find                         복구 코드로 찾기
POST   /v1/recovery                              새 기기로 복구
POST   /v1/spaces/:space/inbox-tokens            단축어 토큰 만들기   (토큰)
GET    /v1/spaces/:space/inbox-tokens            단축어 토큰 목록     (토큰)
DELETE /v1/spaces/:space/inbox-tokens/:token     단축어 토큰 폐기     (토큰)
POST   /v1/inbox                                 단축어가 보내는 곳   (X-Sharely-Token)
PUT    /v1/spaces/:space/push                    이 기기의 푸시 주소  (토큰)
DELETE /v1/spaces/:space/push                    푸시 그만 받기       (토큰)
GET    /v1/push/key                              공개 VAPID 키
GET    /healthz                                  비밀값과 D1 확인, 배포 버전
```

`(토큰)`은 `Authorization: Bearer`로 보내는 1시간짜리 접속 토큰입니다. 실시간 연결의 `auth.ok`로 받고, `token.request`로 새로 받습니다. 기기 해제는 HTTP가 아니라 `roster.put`입니다.

허용하는 출처: `https://app.sharely.stream`, `tauri://localhost`, `http://tauri.localhost`, `https://localhost`, `capacitor://localhost`. 미리보기는 `http://localhost`의 모든 포트도 받습니다. 앱의 정확한 값은 S11, S14에서 다시 확인합니다.

## 푸시
연결되지 않은 대상 기기를 FCM(Android)이나 Web Push(아이폰 웹앱)로 깨웁니다. 근거와 측정값은 [푸시 측정 결과](../research/push-result.md)에 있습니다.

**주소**는 기기마다 하나이고 다시 등록하면 바뀝니다. 본문은 둘 중 하나입니다.

```json
{ "kind": "fcm", "installationId": "Firebase 설치 ID" }
{ "kind": "web-push", "endpoint": "https://…", "p256dh": "…", "auth": "…" }
```

- FCM은 등록 토큰 대신 **설치 ID(`fid`)** 를 씁니다. `token`은 폐기 예정입니다.
- Web Push는 `*.push.apple.com`과 `fcm.googleapis.com`(Chrome)만 받습니다. 기기가 적은 임의의 주소로 서버가 요청을 보내지 않게 합니다. 다른 브라우저를 지원하려면 `isPushService`에 더합니다.
- 기기를 빼거나 스스로 나가면 주소도 지웁니다.

**내용**은 `{ "v": "1", "itemId": "…" }`뿐입니다. 스키마는 `protocol`의 `pushMessageSchema`입니다. 기기는 ID 하나만 받아 오지 말고 **밀린 것을 모두 동기화**합니다. 묶이거나 대체된 앞의 푸시는 오지 않습니다.

| 상황 | 동작 |
|---|---|
| 보낸 기기, 대상이 아닌 기기 | 보내지 않음. 단축어로 보낸 항목은 토큰을 만든 기기를 보낸 기기로 봄 |
| 연결된 기기 | 45초 뒤에도 수신 확인이 없고 45초 동안 신호(ping 포함)도 없을 때만 보냄. 폰이 앱을 얼리면 연결이 몇 분씩 열린 채 남기 때문 |
| 연결되지 않은 기기 | 바로 보냄. 앞의 푸시에서 5초가 지나지 않았으면 그때까지 모아 가장 새 항목으로 하나만 |
| 꺼져 있던 기기 | FCM `collapse_key`와 Web Push `Topic`으로 가장 새 푸시 하나만 받음 |
| 429, 5xx, 응답 없음 | 10초부터 두 배씩 늘려 8번까지. `Retry-After`가 있으면 지키고, 없는 429는 60초 이상 |
| FCM `UNREGISTERED`, `INVALID_ARGUMENT`, Web Push 404, 410, Apple 400의 `BadWebPushToken`과 `BadDeviceToken` | 주소 삭제. 앱은 켤 때마다 다시 등록해야 함 |
| 그 밖의 오류 | 기록하고 그만둠. 주소는 남김 |

계획은 `SpaceObject`의 저장소에 두고 알람이 보냅니다. 서버가 잠들거나 다시 시작해도 남습니다. 알람은 하나뿐이라 정리 작업과 함께 쓰며, 푸시가 먼저입니다. FCM 접속 토큰(1시간)과 VAPID 토큰(12시간)은 공간마다 저장해 다시 씁니다.

푸시 서버에 요청할 때 `AbortSignal.timeout`을 쓰지 않습니다. 응답이 온 뒤에도 타이머가 남아 `SpaceObject`가 10초 동안 잠들지 못합니다.

## 요청 제한
| 대상 | 한도 |
|---|---|
| 공간 만들기, 코드 찾기, 복구 | IP마다 분당 10회 |
| 연결 시작(코드 만들기) | 공간마다 분당 10회 |
| WebSocket 열기, 단축어 주소 | IP마다 분당 600회 |
| 파일 | 횟수 대신 [용량 한도](protocol.md#기본-한도)로 제한. 토큰이 있어야 함 |
| 단축어 | 공간마다 분당 30회, 한 번에 8MiB, 토큰 5개 |
| 실시간 메시지 | 연결마다 한꺼번에 300개, 이후 초당 20개. 넘으면 `RATE_LIMITED`와 기다릴 시간 |
| 크기 | HTTP 본문과 실시간 메시지 512KiB, 연결 절차 메시지 128KiB |
| 6자리 코드 | 다섯 번까지 찾을 수 있고 그다음에는 폐기 |
| 기다리는 텍스트 | 공간마다 100MiB |

Cloudflare의 요청 제한은 접속 지점(데이터 센터)마다 따로 세므로 정확한 값이 아니라 남용을 막는 장치입니다. 등록키 횟수와 코드 횟수는 D1과 Durable Object에서 정확히 셉니다.

## 무료 한도 (2026-12-30 확인)
| 항목 | 한도 | 설계 대응 |
|---|---|---|
| Workers 요청 | 하루 100,000 | 파일 조각을 크게 |
| Workers CPU | 요청당 10ms | 파일은 해석 없이 흘려보냄 |
| Durable Objects 요청 | 하루 100,000. 받은 WebSocket 메시지는 20개당 1회 | 휴면 연결, 자동 응답 |
| Durable Objects 실행 시간 | 하루 13,000 GB-s | WebSocket 휴면 API 필수 |
| Durable Objects 쓰기 | 하루 100,000행(삭제 포함) | 수신 확인을 묶어 저장 |
| Durable Objects 저장 | 계정 합계 5GB | 텍스트 7일 만료 |
| R2 | 월 10GB, 쓰기 100만, 읽기 1,000만, 송신 무료 | 받으면 삭제, 24시간 만료, 총량 상한 |

출처: [Workers 한도](https://developers.cloudflare.com/workers/platform/limits/), [Durable Objects 요금](https://developers.cloudflare.com/durable-objects/platform/pricing/), [R2 요금](https://developers.cloudflare.com/r2/pricing/). 한도를 넘으면 그날 요청이 실패합니다. 저장한 파일이 총량의 70%를 넘으면 `storage.nearly_full`을 기록하고, `pnpm admin usage`로도 볼 수 있습니다. R2 무료 용량은 **같은 계정의 다른 버킷과 함께** 씁니다.

S08에서 잰 CPU 시간은 조각 업로드와 다운로드가 1~4ms, Durable Object가 0~6ms였습니다. Worker가 처음 깨어나는 요청 몇 개는 14~15ms로 10ms를 넘었지만 거부되지 않았습니다. S13에서 잰 푸시 알람은 0~4ms였습니다.

## 보관하는 암호 관련 값
| 값 | 이유 |
|---|---|
| 모든 [기기 명단](security.md#기기-명단) | 꺼져 있던 기기와 복구하는 기기가 차례로 검증. 새 명단은 서명과 `core`의 규칙을 확인하고, 번호가 겹치면 거부 |
| 기기별로 봉인된 공간 키 | 꺼져 있던 기기가 놓친 `epoch`마다 하나 |
| 접속 토큰을 서명하는 키 | Worker secret `SESSION_SIGNING_KEY` |
| FCM 접속 토큰과 VAPID 토큰 | 서명 횟수 절약. 각각 최대 1시간, 12시간이고 푸시를 보내는 데만 쓸 수 있음 |
| 복구 묶음과 찾기 값의 해시 | 복구 코드로 찾기. 찾기 값 자체는 저장하거나 기록하지 않음 |

## 정리 작업
- `SpaceObject` 알람이 만료 항목과 파일을 지웁니다.
- 마지막 기기가 나가면 공간 전체를 지웁니다. D1에는 등록키 사용 횟수를 세기 위한 공간 ID만 남습니다.
- R2 수명 주기 규칙(2일 지난 객체 삭제)을 추가 안전망으로 둡니다.
- 끝나지 않은 업로드는 24시간 뒤 삭제합니다.

## 기록
`src/log.ts`만 기록합니다. Cloudflare의 자동 요청 기록(`invocation_logs`)은 헤더와 IP가 들어가므로 껐습니다. 남기는 것: 요청 ID, 경로의 형식(ID 제외), 상태 코드, 처리 시간, 오류 코드, 푸시의 종류와 결과. 남기지 않는 것: 본문, 암호문, 토큰, 등록키, 연결 코드, 기기 이름, 푸시 주소.

## 관리
공개된 관리자 웹 화면이나 관리자 API는 만들지 않습니다. 인증된 `wrangler`의 `default` 프로필로 D1에 직접 접근하고, `sharely.stream`을 가진 계정이 아니면 멈춥니다.

| 명령 | 하는 일 |
|---|---|
| `pnpm admin key create --memo "받는 사람" [--uses 1] [--days 30]` | 등록키 발급. 이때 한 번만 보임 |
| `pnpm admin key list` / `key revoke <id>` | 목록 / 폐기 |
| `pnpm admin usage` | 공간 수와 파일 용량 |
| `pnpm --filter @sharely/relay secrets <환경>` | **없는** 비밀값만 만들어 등록. 화면에 나오지 않음. FCM 키는 [M-09](../manual-tasks.md#m-09-firebase와-fcm) |
| `pnpm --filter @sharely/relay release <환경>` | 아래 순서로 배포. 배포와 되돌리기 코드는 웹앱과 함께 `tools/admin`에 있음 |
| `pnpm --filter @sharely/relay smoke <환경> <주소>` | 가상 기기로 전체 흐름을 확인하고 공간 삭제 |

`pnpm admin`에 `--env preview`를 붙이면 미리보기에서 실행합니다. 등록키를 발급하려면 `~/.sharely/relay-<환경>.pepper`가 필요합니다([M-14](../manual-tasks.md#m-14-web-push-키와-서버-비밀값)).

등록키는 만든 공간 수만큼 줄어들고, 공간을 지워도 돌아오지 않습니다. 다 쓴 키는 `REGISTRATION_KEY_USED`, 없거나 폐기되거나 만료된 키는 구분 없이 `REGISTRATION_KEY_INVALID`입니다.

## 배포 순서
`main`에 병합되면 `.github/workflows/deploy.yml`이 relay가 바뀌었을 때만 테스트한 뒤 `release production`을 실행합니다: D1 변경 → 배포 → `/healthz`가 새 버전으로 답하는지 최대 2분 확인 → 실패하면 이전 버전으로 되돌림.

- D1 변경은 이전 버전과 함께 동작하도록 추가 → 배포 → 정리 순서로 나눕니다. 되돌려도 D1, Durable Object, R2의 내용은 그대로입니다.
- Durable Object 클래스를 추가하거나 지우는 배포(`migrations`)는 이전 버전으로 되돌릴 수 없습니다. 다른 변경과 섞지 않습니다.
- 새 도메인을 만든 직후에는 컴퓨터의 DNS 서버가 "없는 주소"라는 답을 최대 30분 기억할 수 있습니다. 그때는 `sharely.stream`의 DNS 서버에 직접 물어 확인합니다(`tools/admin/src/lookup.ts`).
- 거기에도 주소가 없으면 되돌리지 않고 실패로만 끝냅니다. 버전의 문제가 아니기 때문입니다.
