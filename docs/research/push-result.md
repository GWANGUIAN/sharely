# 푸시 측정 결과

측정일: 2026-12-31 · 세션: [S13](../sessions/S13-push.md) · 코드: [`spikes/push`](../../spikes/push/README.md)

**결론**
- **앱이 꺼진 S20+에 1초 안에 도착합니다.** 15회 모두 도착했고 가장 느린 것이 813ms였습니다.
- **무효 주소는 한 번 보낸 뒤 지워집니다.** Google과 Apple의 실제 서버로 확인했습니다.
- **실제 iPhone은 미검증입니다.** 가진 기기가 없습니다. Web Push는 PC Chrome으로만 확인했습니다.

## 방법
가상 PC가 preview 중계 서버로 텍스트를 보내고, 오프라인인 가상 폰의 주소로 실제 기기를 등록했습니다. 시간은 PC가 항목을 보내기 시작한 때부터 기기의 코드가 푸시를 받은 때까지입니다. 폰의 시계 차이는 빼고 계산했습니다(오차 ±20ms). 항목 사이에는 6초를 쉬었습니다.

## 도착 시간
| 상황 | 도착 | 가장 빠름 | 중앙값 | 가장 느림 |
|---|---|---|---|---|
| S20+(Android 13), 앱 프로세스 없음, 화면 켜짐 | 10/10 | 440ms | 456ms | 685ms |
| S20+, 앱 프로세스 없음, 화면 꺼짐, 강제 Doze | 5/5 | 415ms | 425ms | 813ms |
| PC Chrome(Windows 11), 시험 페이지 탭이 열린 상태 | 10/10 | 140ms | 154ms | 380ms |

- 앱에 온 것은 `itemId`와 `v`뿐이고, 우선순위는 높음 그대로였습니다.
- Chrome이 푼 내용도 `v`와 `itemId`뿐이었습니다. 탭이나 Chrome을 닫은 상태는 따로 재지 않았습니다.
- Doze는 `dumpsys deviceidle force-idle`로 만들었습니다. 폰은 USB로 연결된 상태였습니다. 밤새 둔 폰, 모바일 데이터, 삼성의 "절전 상태 앱"은 재지 않았습니다.
- 앱은 `am kill`로 껐습니다. 설정에서 **강제 중지**한 앱은 다시 열 때까지 FCM을 받지 못합니다(Android의 제한).

## 무효 주소
발급된 적 없는 주소로 항목을 두 개씩 보냈습니다. 고친 뒤에는 세 서비스 모두 첫 번째만 요청이 나갔습니다.

| 서비스 | 실제 응답 | 처리 |
|---|---|---|
| FCM | `UNREGISTERED` | 삭제 |
| Google Web Push | 410 | 삭제 |
| Apple Web Push | 400 `BadWebPushToken` 또는 `BadDeviceToken` | 삭제 |

Apple이 표준의 404, 410이 아니라 **400**으로 답하는 것은 이번에 알았습니다. 상태 코드만 보던 처음 코드는 주소를 지우지 않아, 이유까지 읽도록 고쳤습니다. 쓰다가 해지된 iPhone 주소의 응답은 확인하지 못했습니다.

## CPU 시간
푸시를 보내는 알람은 처음 4ms, 이후 0~1ms였습니다. FCM 토큰 서명이 들어가는 첫 번째도 무료 한도 10ms 안입니다.

## 공식 문서에서 확인한 것
- FCM HTTP v1의 `token`은 폐기 예정이고 설치 ID(`fid`)로 바뀝니다. Android 앱은 매니페스트에 `firebase_messaging_installation_id_enabled=true`가 있어야 합니다. 없으면 `register()`가 `IllegalStateException`을 냅니다.
- Safari는 푸시를 받고도 알림을 띄우지 않는 웹앱의 권한을 거둡니다.
- Apple은 VAPID 토큰을 한 시간에 한 번보다 자주 바꾸지 말라고 합니다. 그래서 12시간짜리를 저장해 다시 씁니다.

출처: [FCM HTTP v1](https://firebase.google.com/docs/reference/fcm/rest/v1/projects.messages), [Apple Web Push](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers)
