# 중계 서버

`relay.sharely.stream`에서 동작하는 Cloudflare Worker입니다.

## 구성
| 자원 | 역할 |
|---|---|
| Worker (Hono) | 입력 검증, 인증, 요청 제한, 라우팅 |
| `SpaceObject` | 공간별 1개. WebSocket, 항목 순번, 기기 목록, 수신 확인, 만료 처리 |
| `PairingObject` | 연결 코드별 1개. 2분 뒤 스스로 삭제 |
| D1 | 등록키 해시, 공간 목록, 전체 사용량 |
| R2 | 암호화된 파일 조각 |

내부는 `routes → services → repositories`로 나누고, 도메인 규칙은 `core`의 순수 함수로 둡니다.

## HTTP 경로 초안
```
POST   /v1/spaces                          등록키로 공간 만들기
POST   /v1/pairings                        연결 시작
GET    /v1/pairings/:id/socket             연결 절차용 WebSocket
GET    /v1/spaces/:id/socket               실시간 연결
POST   /v1/spaces/:id/blobs                파일 업로드 시작
PUT    /v1/spaces/:id/blobs/:blob/:index   조각 업로드
GET    /v1/spaces/:id/blobs/:blob          올라온 조각 목록
GET    /v1/spaces/:id/blobs/:blob/:index   조각 다운로드
PUT    /v1/spaces/:id/devices/me/push      푸시 주소 등록
DELETE /v1/spaces/:id/devices/:device      기기 해제
GET    /healthz
```

허용하는 출처: `https://app.sharely.stream`, Tauri 앱, Capacitor 앱(정확한 값은 S11, S14에서 확인), 로컬 개발 주소.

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

출처: [Workers 한도](https://developers.cloudflare.com/workers/platform/limits/), [Durable Objects 요금](https://developers.cloudflare.com/durable-objects/platform/pricing/), [R2 요금](https://developers.cloudflare.com/r2/pricing/). 한도를 넘으면 그날 요청이 실패하므로 전체 사용량이 70%를 넘으면 관리자가 알 수 있게 합니다.

## 보관하는 암호 관련 값
| 값 | 이유 |
|---|---|
| 모든 [기기 명단](security.md#기기-명단) | 꺼져 있던 기기와 복구하는 기기가 차례로 검증. 새 명단은 서명과 `core`의 규칙을 확인하고, 번호가 겹치면 거부 |
| 기기별로 봉인된 공간 키 | 꺼져 있던 기기가 놓친 `epoch`마다 하나 |
| 복구 묶음과 찾기 값의 해시 | 복구 코드로 찾기. 찾기 값 자체는 저장하거나 기록하지 않음 |

## 정리 작업
- `SpaceObject` 알람이 만료 항목과 파일을 지웁니다.
- R2 수명 주기 규칙을 추가 안전망으로 둡니다.
- 끝나지 않은 업로드는 24시간 뒤 삭제합니다.

## 기록
남기는 것: 요청 ID, 경로, 상태 코드, 처리 시간, 오류 코드. 남기지 않는 것: 본문, 암호문, 토큰, 등록키, 연결 코드, 기기 이름.

## 관리
`tools/admin`에서 `pnpm admin key create|list|revoke`로 등록키를 관리합니다. 공개된 관리자 웹 화면이나 관리자 API는 만들지 않고, 인증된 `wrangler`로 D1에 직접 접근합니다.

## 배포 순서
D1 변경은 이전 버전과 함께 동작하도록 추가 → 배포 → 정리 순서로 나눕니다. 운영 배포 후 `/healthz`와 가상 기기 전송을 확인하고 실패하면 이전 버전으로 되돌립니다.
