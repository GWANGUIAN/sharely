# S08. 중계 서버와 기기 연결

[← S07](S07-protocol-crypto.md) · [세션 목록](README.md) · [S09 →](S09-client-sdk.md)

## 목표
등록키로 공간을 만들고 기기를 연결해 암호화된 항목과 파일을 전달하는 서버를 배포한다.

## 작업 환경
Windows · 브랜치 `feat/relay`

## 선행 조건
- S07 병합
- [M-04 CLI](../manual-tasks.md#m-04-cloudflare-cli-확인), [M-05 R2](../manual-tasks.md#m-05-r2-켜기), [M-15 환경](../manual-tasks.md#m-15-github-환경과-보호-규칙)
- 작업 중 [M-06 토큰](../manual-tasks.md#m-06-cloudflare-api-토큰)

## 먼저 읽을 문서
- [architecture/relay.md](../architecture/relay.md)
- [architecture/protocol.md](../architecture/protocol.md)
- [architecture/security.md](../architecture/security.md)
- [product/pairing.md](../product/pairing.md)

## 범위
**포함**

- `apps/relay`, `tools/admin`
- 미리보기와 운영 배포, `relay.sharely.stream`

**제외**

- 푸시 전송(S13)
- 앱 화면

## S02에서 넘어온 것
- `wrangler`는 아직 설치하지 않았습니다. `apps/relay`를 만들 때 함께 설치합니다.
- `tools/admin`은 의존 규칙에 없습니다. 필요한 패키지를 정해 `scripts/dependency-rules.mjs`와 의존 규칙 표에 추가합니다.

## S04에서 넘어온 것
- 이미 공간을 만든 등록키가 다시 들어오면 새 공간을 만들지 않고 구분되는 오류 코드를 돌려줍니다. 앱은 첫 기기에서 기기 추가를 누르라고 안내합니다. 여러 번 쓸 수 있는 등록키(최대 사용 횟수)와 어떻게 맞출지 정합니다.
- 5회 실패로 코드가 폐기되면 기존 기기에 알려 새 코드로 바꾸게 합니다.
- 연결 직후 10초 안에 취소하면 새 기기의 접속을 끊습니다.

## S06에서 넘어온 것
- 아이폰 단축어는 [S06b](S06b-spike-iphone.md)에서 채택했습니다. 아래를 따릅니다.

## S06b에서 넘어온 것
단축어용 받는 주소와 전송 전용 토큰을 만듭니다. [보안 설계](../architecture/security.md#예외-아이폰-단축어)가 기준입니다.

- 요청은 `POST`, 토큰은 `X-Sharely-Token` 헤더, 본문은 원본 그대로입니다. 종류는 `Content-Type`으로 구분합니다(`text/plain`, `image/png`, `application/pdf`로 확인).
- 파일 이름은 오지 않습니다. 받은 시각과 형식으로 이름을 정합니다.
- 본문을 메모리에 올려 봉인하므로 이 주소만의 크기 한도를 정합니다. 시험한 크기는 1MB까지입니다.
- 토큰은 발급할 때 한 번만 보여 주고 해시만 저장합니다. 토큰별 요청 제한과 폐기를 넣습니다.
- 로그와 오류 응답에 본문과 토큰이 남지 않는지 시험합니다.

## S07에서 넘어온 것
- 실시간과 연결 절차의 메시지는 `@sharely/protocol`의 `parseClientMessage`, `parsePairingMessage`, `encodeMessage`를 씁니다. HTTP 본문(공간 만들기, 연결 시작, 코드로 찾기, 파일 업로드, 복구 묶음)의 스키마는 없으므로 여기서 정해 `protocol`에 추가합니다.
- 단축어 주소에서는 지금 명단의 `inbox.publicKey`로 `@sharely/crypto/seal`의 `sealForInbox`를 부릅니다. `inbox`가 `null`이면 꺼진 것이므로 거부합니다. 결과의 `item`은 모든 기기에 전달하고, `chunk`가 있으면 `item.blobId`의 0번 조각으로 저장합니다.
- `sealForInbox`는 8MiB까지 받습니다. Workers의 메모리와 CPU 한도에 맞는 실제 한도를 정합니다.
- 봉인 말고는 `crypto`를 가져오지 않습니다. 서명 검증에 필요한 함수가 어디에 있는지는 [패키지](../architecture/packages.md#의존-규칙)에 있습니다. 서명은 `r‖s` 64바이트라 Workers의 WebCrypto에 그대로 넣습니다.
- [보관해야 하는 암호 관련 값](../architecture/relay.md#보관하는-암호-관련-값)과 `EPOCH_OUTDATED`, `REVISION_CONFLICT` 거부를 구현합니다.
- 연결 순서: 기존 기기가 새 기기를 넣은 `roster.put`을 저장한 **뒤에** `pair.welcome`을 보냅니다. 새 기기가 마지막 확인에서 거절하면 `pair.abort`를 전달하고, 기존 기기는 새 명단으로 그 기기를 뺍니다.
- 새 기기에는 연결된 시점 이후의 항목만 보냅니다.
- `device.leave`를 받으면 접속을 바로 막고, 남은 기기 중 하나가 키를 교체할 때까지 다른 기기에 알려야 합니다. 명단 형식에는 이 상태가 없으므로 알리는 방법을 정합니다.

## 작업
1. Durable Objects와 Workers 최신 문서와 관련 스킬 확인
2. `SpaceObject`: 휴면 WebSocket, 서명 인증, 순번, 재동기화, 수신 확인 묶음 저장, 알람 만료
3. `PairingObject`: 연결 절차 중계, 2분 만료, 5회 제한
4. R2 조각 업로드/다운로드, 이어받기, 한도, 삭제
5. 등록키 발급/폐기 도구. 해시만 저장하고 발급 때 한 번만 표시
6. 요청 제한, 출처 제한, 본문 크기 제한, 오류 코드
7. 기기 해제와 공간 키 교체 전달
8. 기존 DNS 레코드를 확인한 뒤 사용자 지정 도메인 연결
9. 배포 워크플로: 병합 시 D1 변경 → 배포 → 상태 확인 → 실패 시 되돌리기

## 완료 기준
- [ ] 가상 기기 두 대가 운영 서버로 연결부터 텍스트와 파일 전달까지 완료
- [ ] 등록키가 없거나 폐기, 만료, 사용 초과면 공간 생성 실패
- [ ] 해제된 기기는 즉시 연결이 끊기고 다시 들어올 수 없음
- [ ] 서버 저장소와 로그 어디에도 평문과 비밀값 없음
- [ ] 휴면 상태에서 깨어나도 연결과 순번 유지

## 검증 방법
- Workers 런타임에서 통합 테스트
- 운영 배포 후 가상 기기로 실제 확인하고 테스트 공간 삭제
- 로그를 직접 검색해 민감한 값이 없는지 확인

## 위험과 대안
- 무료 CPU 10ms 초과 → 조각을 해석 없이 흘려보내고 측정
- 다른 Cloudflare 계정에 배포 → 배포 전 `whoami`와 계정 ID 비교를 스크립트에 포함

## 다음 세션에 넘길 것
- 확정된 API와 한도
- 등록키 발급 방법
- 운영/미리보기 주소

## 복사용 프롬프트

```text
Sharely S08 "중계 서버와 기기 연결" 세션을 진행해 줘.

먼저 CLAUDE.md와 docs/sessions/S08-relay.md를 읽고, 이어서 아래 문서를 읽어 줘.
- docs/architecture/relay.md
- docs/architecture/protocol.md
- docs/architecture/security.md
- docs/product/pairing.md

목표: 등록키로 공간을 만들고 기기를 연결해 암호화된 항목과 파일을 전달하는 서버를 배포한다.

이번 세션에서 특히 중요한 점:
Cloudflare는 반드시 default 프로필의 계정만 사용하고, sharely.stream이 있는 계정인지 확인한 뒤 배포해 줘. 운영 자원을 만들거나 도메인을 연결하기 전에는 무엇을 만들지 요약해서 확인받아 줘. 토큰 값은 내가 직접 입력할게.

진행 방법:
1. 선행 조건이 끝났는지 실제로 확인하고, 빠진 것이 있으면 먼저 알려 줘.
2. 저장소의 현재 코드와 문서를 비교하고, 달라진 라이브러리와 플랫폼 제한은 공식 문서로 다시 확인해 줘.
3. 짧은 구현 계획을 세운 뒤 최신 main에서 `feat/relay` 브랜치를 만들어 진행해 줘.
4. 세션 문서의 "제외" 항목은 하지 말고, 필요해 보이면 제안만 해 줘.
5. 완료 기준을 하나씩 실제로 검증해 줘. 확인하지 못한 것은 이유와 함께 그대로 적어 줘.
6. 세션 문서의 "세션 결과", docs/README.md의 진행표, 바뀐 설계 문서와 다음 세션 문서를 갱신해 줘.
7. PR을 열고 내가 직접 할 일을 정리해 줘. 병합은 내가 할게.
```

## 세션 결과
_세션이 끝나면 작성합니다: 완료한 것, 계획과 달라진 것, 확인하지 못한 것, PR 링크._
