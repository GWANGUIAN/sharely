# S15. 아이폰 웹앱

[← S14](S14-android-app.md) · [세션 목록](README.md) · [S16 →](S16-release.md)

## 목표
홈 화면에 설치해 쓰는 아이폰 웹앱을 `app.sharely.stream`에 배포한다.

## 작업 환경
MacBook + Xcode 시뮬레이터(iPhone이 없어 바꿈) · 브랜치 `feat/iphone-web`

## 선행 조건
- [S06b](S06b-spike-iphone.md), S10, S13 병합
- [M-07 iPhone](../manual-tasks.md#m-07-테스트용-iphone). 없으면 시작하지 않습니다.

## 먼저 읽을 문서
- [decisions/0006-iphone-web.md](../decisions/0006-iphone-web.md)
- [product/pairing.md](../product/pairing.md)
- [product/feature-matrix.md](../product/feature-matrix.md)
- [architecture/security.md](../architecture/security.md)

## 범위
**포함**

- `apps/web`과 접속 기기 확인 Worker
- 설치 안내, 알림, 단축어

**제외**

- App Store 앱

## S06b에서 넘어온 것
[시뮬레이터 측정](../research/iphone-result.md)으로 정한 것입니다.

- Safari와 웹앱의 저장 공간은 나뉩니다. 설치 후에만 연결합니다.
- iOS 27.3 Safari의 설치 순서: 페이지 메뉴 → 공유 → 더 보기 → 홈 화면에 추가 → 추가
- 내려받기나 복호화를 기다리는 "복사" 버튼은 `ClipboardItem`에 Promise를 넘깁니다. 누른 뒤 6초를 기다렸다가 쓰면 거부됩니다.
- 단축어를 채택했습니다. 토큰은 `텍스트` 동작에 두고 가져오기 질문을 붙인 뒤 헤더에 변수로 넣습니다. 이미지와 파일은 공유 시트의 "더 보기" 안에 나온다고 안내합니다.

## 실제 iPhone에서 먼저 확인할 것
시뮬레이터로 알 수 없었던 것입니다. iPhone이 없어 [M-23](../manual-tasks.md#m-23-iphone-직접-확인)으로 옮겼습니다.

- 카메라 앱으로 찍은 QR이 어디서 열리는지, 웹앱 안 카메라가 동작하는지
- Web Push 구독, 수신, 눌렀을 때 이동(잠금 화면 포함)
- 단축어를 iCloud 링크로 설치하고 토큰을 넣는 전체 과정, 사진 앱에서 보내기(HEIC, 큰 사진과 동영상)
- 6자리 칸의 문자 인증 코드 자동 완성, 길게 누르기
- 하루 이상 닫아 둔 뒤 연결과 저장 공간 유지
- 저장 공간 분리와 클립보드 확인이 시뮬레이터 결과와 같은지 한 번씩

## S07에서 넘어온 것
- 기기 키는 `generateDeviceKeys({ extractable: false })`로 만들어 IndexedDB에 `CryptoKeyPair` 그대로 저장합니다. 공간 키는 자기 교환 키로 봉인해(`sealSpaceKey`) 저장합니다.
- 꺼낼 수 없는 키를 IndexedDB에 넣고 다시 읽는 것은 **확인하지 않았습니다**. 실제 iOS에서 앱을 껐다 켠 뒤에도 서명과 키 교환이 되는지 먼저 확인합니다.
- 단축어 켜기는 `createInbox`로 만든 키를 넣은 명단을, 끄기는 `inbox: null`인 명단을 올리는 것입니다. 받은 항목은 `openInboxItem`으로 열고 "단축어로 받음"을 표시합니다.

## S09에서 넘어온 것
- `DatabasePort`, `SecureStorePort`, `FilePort`를 만들고 [계약 테스트](../architecture/client.md#어댑터-계약-테스트)를 통과시킵니다. `SecureStorePort`는 `accepts: "key"`로 만들고 `CryptoKeyPair`를 그대로 저장합니다. 가짜 저장소로는 확인했고 실제 IndexedDB로는 하지 않았습니다.
- `FilePort`는 순서 없이 쓰기와 다시 열기가 필요합니다. Safari의 OPFS가 이것을 지원하는지 공식 문서와 실제 기기로 먼저 확인합니다.
- 화면이 가려지면 타이머가 늦어지거나 멈춥니다. `visibilitychange`를 `resumed`로, `online` 이벤트를 `online`으로 넘깁니다.
- `setShortcut`은 봉인 키만 켜고 끕니다. 전송 전용 토큰의 발급과 폐기는 `client`에 추가해야 합니다.

## S10에서 넘어온 것
- 화면은 `openApp(ports)`와 `<SharelyApp>`으로 그립니다. 구현할 어댑터 목록과 주의점은 [공용 화면](../architecture/features.md)에 있습니다.
- 설치 전 안내(`InstallGuide`)와 앱 받기(`GetApp`)는 `LocaleProvider`로 감싸서 따로 그립니다.
- 웹에서는 다른 사이트의 제목을 읽을 수 없으므로 `linkTitles`는 `null`입니다. `shortcuts`, `updater`도 `null`입니다.
- 이미지 미리보기는 Safari에서 JPEG로 만듭니다. 실제 iPhone에서 HEIC 사진과 함께 확인합니다.
- CSP의 `img-src`에 `data:`가 필요합니다.

## S13에서 넘어온 것
푸시의 동작과 형식은 [중계 서버](../architecture/relay.md#푸시)에 있습니다. 수신부는 `apps/web/sw`에 있습니다.

- 공개 VAPID 키는 `GET /v1/push/key`로 받아 `applicationServerKey`에 넣습니다. 환경마다 다르므로 앱에 적어 두지 않습니다.
- `PushSubscription.toJSON()`의 `endpoint`, `keys.p256dh`, `keys.auth`를 `PUT /v1/spaces/:space/push`로 등록합니다. 앱을 켤 때마다 다시 보내고, 서버의 공개 키가 구독할 때와 다르면 다시 구독합니다.
- 서비스 워커는 푸시를 받을 때마다 **반드시 알림을 띄웁니다**. 띄우지 않으면 Safari가 알림 권한을 거둡니다. 항목을 가져오지 못했을 때도 일반 문구로 띄웁니다.
- 알림 권한은 버튼을 누른 순간에만 물을 수 있습니다.
- 웹앱이 가려지면(`visibilitychange`) 연결을 직접 닫는 것이 좋습니다. 열어 둔 채 얼면 푸시가 최대 45초 늦어집니다.
- Declarative Web Push(iOS 18.4 이상)는 제목을 서버가 보내야 해서 쓰지 않았습니다. 실제 iPhone에서 서비스 워커 방식이 불안정할 때만 고려합니다.
- 끝나면 `spikes/push/web`과 `spikes/push/check.ts`를 지웁니다.

## 작업
1. 서버에서 Android 접속을 구분해 앱 코드 대신 APK 다운로드 화면만 응답. 정적 파일보다 Worker가 먼저 실행되도록 설정
2. 캐시가 Android용과 아이폰용 응답을 섞지 않게 처리
3. 홈 화면 아이콘(`apple-touch-icon.png` 180px)이 실제 iPhone에서 선명한지 확인. Safari 설치 안내: iOS 버전별 실제 버튼 위치, 카카오톡 등 앱 안 브라우저에서는 Safari로 열기 안내
4. 설치된 상태에서만 등록과 연결
5. 웹앱 안 QR 스캔과 6자리 대안
6. 알림 권한 요청, 서비스 워커 수신, 누르면 해당 항목과 큰 복사 버튼
7. 클립보드 보내기: 시스템 확인이 뜬다는 점을 미리 안내
8. 이미지와 파일은 공유 시트로 저장
9. 단축어(기본 꺼짐): 설치 링크, 전송 전용 토큰, 폐기, 암호화 차이 안내
10. 오프라인 화면과 안전한 업데이트, CSP
11. 화면 가장자리, 키보드, 뒤로 가기 동작

## 완료 기준
- [ ] 실제 iPhone에서 설치 → 연결 → 알림 → 복사 완료
- [x] Android 접속 시 APK 버튼만 보이고 앱 파일을 받을 수 없음(일반 접속 기준)
- [ ] 앱을 닫았다가 하루 뒤 열어도 연결 유지
- [x] 첫 JS 200KB 이하

## 검증 방법
- 실제 iPhone 확인. WebKit 자동 테스트만으로 통과 처리하지 않음
- S20+의 Chrome과 삼성 인터넷으로 차단 확인
- 운영 배포 후 응답 헤더와 캐시 확인

## 위험과 대안
- iOS 버전마다 설치 메뉴가 다름 → 버전별 안내와 문자 설명 병행
- 새 배포 뒤 예전 파일이 없어 깨짐 → 이전 파일 일정 기간 유지

## 다음 세션에 넘길 것
- 운영 주소와 배포 방법
- 랜딩에서 쓸 설치 안내

## 복사용 프롬프트

```text
Sharely S15 "아이폰 웹앱" 세션을 진행해 줘.

먼저 CLAUDE.md와 docs/sessions/S15-iphone-web.md를 읽고, 이어서 아래 문서를 읽어 줘.
- docs/decisions/0006-iphone-web.md
- docs/product/pairing.md
- docs/product/feature-matrix.md
- docs/architecture/security.md

목표: 홈 화면에 설치해 쓰는 아이폰 웹앱을 `app.sharely.stream`에 배포한다.

이번 세션에서 특히 중요한 점:
아이폰에서 안 되는 기능을 되는 것처럼 보이게 하지 말고, 할 수 있는 가장 짧은 방법을 친절하게 안내해 줘. 실제 아이폰에서 내가 눌러야 할 것은 한 단계씩 알려 줘. Android로 접속하면 APK 다운로드 버튼만 보여야 해.

진행 방법:
1. 선행 조건이 끝났는지 실제로 확인하고, 빠진 것이 있으면 먼저 알려 줘.
2. 저장소의 현재 코드와 문서를 비교하고, 달라진 라이브러리와 플랫폼 제한은 공식 문서로 다시 확인해 줘.
3. 짧은 구현 계획을 세운 뒤 최신 main에서 `feat/iphone-web` 브랜치를 만들어 진행해 줘.
4. 세션 문서의 "제외" 항목은 하지 말고, 필요해 보이면 제안만 해 줘.
5. 완료 기준을 하나씩 실제로 검증해 줘. 확인하지 못한 것은 이유와 함께 그대로 적어 줘.
6. 세션 문서의 "세션 결과", docs/README.md의 진행표, 바뀐 설계 문서와 다음 세션 문서를 갱신해 줘.
7. PR을 열고 내가 직접 할 일을 정리해 줘. 병합은 내가 할게.
```

## 세션 결과
PR: [#25](https://github.com/GWANGUIAN/sharely/pull/25) · 2026-12-31, MacBook과 iOS 27.3, 17.0, 15.2 시뮬레이터. 운영 주소 `https://app.sharely.stream`에 배포함

**완료한 것**
- `apps/web`: 홈 화면 앱, 서비스 워커, 접속 기기 확인 Worker. 구조는 [아이폰 웹앱](../architecture/web.md)
- iOS 버전별 설치 안내, Android용 APK 버튼 페이지, 옛 iOS용 업데이트 안내
- 앱을 열면 그동안 온 최신 항목과 큰 복사 버튼, "붙여넣기" 미리 안내, 공유 시트로 파일 저장
- `client.shortcut`(토큰 발급과 폐기)과 단축어 설정 화면. **운영에서는 숨김**
- `spikes/push` 삭제, 배포와 되돌리기 코드를 `tools/admin`으로 모음

**완료 기준 확인**
| 기준 | 결과 |
|---|---|
| 실제 iPhone에서 설치 → 연결 → 알림 → 복사 | **미달.** iPhone이 없음. iOS 27.3 시뮬레이터와 로컬 중계 서버로 설치 → 6자리 연결 → 보내기(글, 클립보드, 사진) → 받기(글, 파일) → 복사, 공유 시트까지 확인. 알림은 시뮬레이터에 푸시 서비스가 없어 확인하지 못했고, 실패했다고 표시하는 것만 확인 |
| Android에는 APK 버튼만 | 통과(일반 접속 기준). 운영 주소에 Chrome과 삼성 인터넷의 `User-Agent`로 접속. 링크 하나, 앱 파일은 모두 404. 아이폰이 먼저 받아 캐시된 파일도 404. S20+가 연결되어 있지 않아 실제 기기로는 보지 못함 |
| 하루 뒤에도 연결 유지 | **미확인.** 앱 종료와 시뮬레이터 재부팅 뒤 다시 연결 없이 열리는 것까지 확인 |
| 첫 JS 200KB 이하 | 통과. 압축 후 176KB. 연결된 뒤의 첫 화면은 이어서 약 60KB를 더 받음(설치 때 받아 두므로 다시 열 때는 내려받지 않음) |

그 밖에 확인한 것: 웹 서버를 끈 상태에서 열기, 새 버전으로 바뀌기, 바깥을 눌러 닫기, 키보드 위의 입력창, 운영 응답 헤더와 캐시.

**시뮬레이터에서 찾아 고친 것**
- 입력칸을 누르면 화면이 확대됨. `field`라는 글자 크기와 색의 이름이 겹쳐 크기가 적용되지 않았음. 다른 앱의 입력칸도 함께 고쳐짐
- 아래에 상태 표시줄 높이의 빈 띠, 바깥을 눌러도 닫히지 않는 설정 창, iOS 15에서 빈 화면
- 설치 안내의 버튼 모양이 iOS 27의 실제 화면과 다름

**계획과 달라진 것**
- 알림을 눌렀을 때 그 항목이 아니라 **가장 최근에 온 항목**을 보여 줍니다. iOS가 누른 알림을 알려 주지 않을 때가 있습니다.
- 옛 파일을 서버에 남기지 않습니다. 앱이 한 버전을 통째로 받아 두고, 다시 켤 때만 바꿉니다.

**확인하지 못한 것**
- 카메라로 QR 찍기, 실제 알림, HEIC 사진, 아이콘의 선명함, 길게 누르기: [M-23](../manual-tasks.md#m-23-iphone-직접-확인)
- 운영 중계 서버와 실제로 연결하기. 운영 등록키를 새로 만들어야 해서 하지 않았고, 새 주소의 요청을 허용하는 것(CORS)만 확인
- 앱을 열 때 iOS의 흰 시작 화면이 잠깐 보입니다(부하가 걸린 시뮬레이터에서 약 2.4초). 실제 iPhone에서 길면 시작 이미지를 넣습니다.
- iOS 16.4 미만의 iPad에서는 빈 화면이 나옵니다.

**제안**
- `relay.sharely.stream`은 `http://`에도 답합니다. 앱은 `https`만 쓰지만, Cloudflare에서 `sharely.stream` 전체에 "항상 HTTPS 사용"을 켜는 것이 좋습니다.
