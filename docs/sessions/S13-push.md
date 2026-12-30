# S13. 알림 서버

[← S12](S12-macos-app.md) · [세션 목록](README.md) · [S14 →](S14-android-app.md)

## 목표
앱이 꺼진 Android와 아이폰에도 새 항목을 알린다.

## 작업 환경
Windows · 브랜치 `feat/push`

## 선행 조건
- S08 병합
- [M-09 Firebase](../manual-tasks.md#m-09-firebase와-fcm)

## 먼저 읽을 문서
- [architecture/security.md](../architecture/security.md)
- [architecture/relay.md](../architecture/relay.md)
- [product/ux.md](../product/ux.md)

## 범위
**포함**

- relay의 FCM과 Web Push 전송
- 푸시 주소 등록과 정리

**제외**

- Android와 웹앱의 수신 화면(S14, S15)

## S06b에서 넘어온 것
- iOS 시뮬레이터에서는 Web Push 구독이 되지 않았습니다([이유](../research/iphone-result.md#web-push)). 아이폰 수신은 실제 iPhone으로만 확인합니다.

## S08에서 넘어온 것
- 푸시 주소를 등록하는 경로와 저장소는 아직 없습니다. 접속 토큰으로 인증하는 경로를 더하고, `SpaceObject`가 항목을 저장할 때 연결되지 않은 대상 기기를 골라 보냅니다.
- 비밀값은 `apps/relay/scripts/secrets.ts`로 등록합니다. 새 이름은 `wrangler.jsonc`의 `secrets.required`에도 넣어야 하고, 넣은 뒤에는 값이 등록되기 전까지 배포가 실패합니다. 병합하기 전에 등록합니다.

## 작업
1. `PushSender` 인터페이스와 FCM HTTP v1, Web Push 구현
2. FCM 접속 토큰을 만료 전까지 재사용해 CPU와 요청 절약
3. VAPID 서명과 Web Push 암호화. Workers에서 동작하는 방식 확인
4. 실시간 연결된 기기와 보낸 기기에는 보내지 않음
5. 짧은 시간에 여러 개면 묶기, 재시도, 만료된 주소 삭제
6. 내용 없이 항목 ID만 전송
7. 비밀값 생성 스크립트(화면 출력 없음)
8. 최소 수신 페이지와 테스트 앱으로 실제 도착 확인

## 완료 기준
- [x] 앱을 닫은 S20+에 도착
- [x] 가능하면 홈 화면 웹앱에 도착(iPhone 없으면 PC 브라우저로 확인하고 미검증 표시) → PC Chrome으로 확인, **iPhone 미검증**
- [x] 무효 주소는 다음 전송부터 제외
- [x] 요청 내용에 평문, 기기 이름, 파일 이름 없음

## 검증 방법
- 가짜 FCM/Web Push 서버로 오류 응답 테스트
- 실제 기기 도착 시간 10회 측정

## 위험과 대안
- 무료 CPU 한도에서 서명이 느림 → 토큰 재사용과 측정
- 배터리 절약으로 지연 → 우선순위와 안내

## 다음 세션에 넘길 것
- 푸시 데이터 형식
- 공개 VAPID 키 위치

## 복사용 프롬프트

```text
Sharely S13 "알림 서버" 세션을 진행해 줘.

먼저 CLAUDE.md와 docs/sessions/S13-push.md를 읽고, 이어서 아래 문서를 읽어 줘.
- docs/architecture/security.md
- docs/architecture/relay.md
- docs/product/ux.md

목표: 앱이 꺼진 Android와 아이폰에도 새 항목을 알린다.

이번 세션에서 특히 중요한 점:
알림에는 어떤 내용도 넣지 말고 항목 ID만 보내 줘. Firebase 화면은 내장 브라우저로 열어서 진행하고, 로그인과 비공개 키 등록은 내가 할게.

진행 방법:
1. 선행 조건이 끝났는지 실제로 확인하고, 빠진 것이 있으면 먼저 알려 줘.
2. 저장소의 현재 코드와 문서를 비교하고, 달라진 라이브러리와 플랫폼 제한은 공식 문서로 다시 확인해 줘.
3. 짧은 구현 계획을 세운 뒤 최신 main에서 `feat/push` 브랜치를 만들어 진행해 줘.
4. 세션 문서의 "제외" 항목은 하지 말고, 필요해 보이면 제안만 해 줘.
5. 완료 기준을 하나씩 실제로 검증해 줘. 확인하지 못한 것은 이유와 함께 그대로 적어 줘.
6. 세션 문서의 "세션 결과", docs/README.md의 진행표, 바뀐 설계 문서와 다음 세션 문서를 갱신해 줘.
7. PR을 열고 내가 직접 할 일을 정리해 줘. 병합은 내가 할게.
```

## 세션 결과
PR: [#21](https://github.com/GWANGUIAN/sharely/pull/21) · 2026-12-31, Windows 11, Galaxy S20+

측정값과 방법은 [푸시 측정 결과](../research/push-result.md)에, 동작은 [중계 서버](../architecture/relay.md#푸시)에 있습니다.

**완료한 것**
- FCM HTTP v1과 Web Push 전송(`apps/relay/src/push`), 묶기와 재시도(`src/space/push.ts`), 접속 토큰 재사용
- 푸시 주소 등록과 삭제, 공개 VAPID 키 경로
- 없는 비밀값만 만드는 스크립트. 상태 확인(`/healthz`)이 푸시 비밀값의 형식도 봄
- 측정용 테스트 앱과 페이지(`spikes/push`)

**완료 기준 확인** (preview 중계 서버)
| 기준 | 결과 |
|---|---|
| 앱을 닫은 S20+에 도착 | 통과. 10/10, 중앙값 456ms. 강제 Doze에서도 5/5 |
| 홈 화면 웹앱에 도착 | **iPhone 미검증**(기기 없음). PC Chrome으로 확인: 10/10, 중앙값 154ms |
| 무효 주소 제외 | 통과. Google과 Apple의 실제 응답으로 확인 |
| 평문, 기기 이름, 파일 이름 없음 | 통과. 요청 전체를 검사하는 테스트와, 폰에 실제로 온 데이터로 확인 |

**계획과 달라진 것**
- FCM 주소로 등록 토큰 대신 설치 ID(`fid`)를 씁니다. `token`이 폐기 예정입니다.
- 연결이 열려 있어도 45초 동안 신호가 없으면 푸시를 보냅니다. 얼어붙은 앱의 연결이 몇 분씩 남기 때문입니다.
- Apple은 모르는 주소에 400으로 답합니다. 이유까지 읽어 주소를 지웁니다.

**확인하지 못한 것**
- 실제 iPhone 도착과, 쓰다가 해지된 iPhone 주소의 응답
- 밤새 둔 폰, 모바일 데이터, 삼성의 절전 앱 목록에 든 앱
- 운영 서버. 비밀값 등록과 배포는 병합할 때 합니다.
