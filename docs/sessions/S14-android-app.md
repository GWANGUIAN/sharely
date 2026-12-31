# S14. Android 앱

[← S13](S13-push.md) · [세션 목록](README.md) · [S15 →](S15-iphone-web.md)

## 목표
React 웹뷰 화면과 Kotlin 네이티브 기능을 합친 Android 앱을 완성한다.

## 작업 환경
Windows + Galaxy S20+ · 브랜치 `feat/android-app`

## 선행 조건
- S06, S10, S13 병합
- [M-08 폰 연결](../manual-tasks.md#m-08-android-폰-연결), [M-10 서명키](../manual-tasks.md#m-10-android-배포-서명키)

## 먼저 읽을 문서
- [decisions/0005-android-clipboard.md](../decisions/0005-android-clipboard.md)
- [product/feature-matrix.md](../product/feature-matrix.md)
- [architecture/security.md](../architecture/security.md)

## 범위
**포함**

- `apps/android`와 Kotlin 플러그인
- 서명된 APK

**제외**

- Google Play 출시

## S12에서 넘어온 것
- CI의 데스크톱 작업 이름이 `desktop (windows-latest)`, `desktop (macos-latest)`로 바뀌었습니다. 병합에 필요한 검사는 여전히 `check` 하나입니다.

## S06에서 넘어온 것
측정값과 주의점은 [Android 측정 결과](../research/mobile-result.md)에 있습니다.

필요한 네이티브 기능:

| 기능 | 결론 | 주의 |
|---|---|---|
| 공유 시트, 텍스트 선택 메뉴 | 채택 | 선택 메뉴는 `⋮` 안에 나올 수 있음 |
| 빠른 설정 타일 | 채택, 앱 밖에서 보내는 주된 방법 | 창이 포커스를 얻은 뒤 읽기 |
| 클립보드 자동 저장 | 채택, 켜고 끄기 | 화면이 꺼진 상태의 결과를 붙여 넣어 확인 |
| 알림에서 복사 | 채택 | 앱을 열지 않는 `복사` 버튼도 가능 |
| 자동 공유(접근성) | 실험 기능, 기본 꺼짐 | 일반 사용으로 8시간 유지 확인, 멈추면 알림 |
| 자동 공유(adb 로그) | 만들지 않음 | |

- 서명된 APK를 브라우저로 설치해 "제한된 설정 허용" 단계를 실제로 확인하고 안내 화면에 반영합니다.
- 앱이 직접 쓴 내용은 다시 보내지 않습니다.
- 앱 안의 파일 버튼에서 카메라로 찍은 사진이 돌아오는지 확인합니다.
- 최신 Android 에뮬레이터 `sharely-spike-37`이 이 PC에 있습니다. `-no-window`로 켜야 PC와 클립보드를 공유하지 않습니다.

## S07에서 넘어온 것
- 테스트 벡터는 [`packages/crypto/vectors/v1.json`](../../packages/crypto/vectors/v1.json), 설명은 같은 폴더의 README에 있습니다. 확인할 순서는 `packages/crypto/src/vectors.test.ts`를 그대로 따르면 됩니다.
- 뒤에서 받을 때 필요한 것은 항목 풀기(HKDF, AES-GCM)뿐입니다. 키가 교체됐으면 명단 검증(ECDSA)과 HPKE도 필요합니다. 이것까지 Kotlin으로 만들지, 앱을 열 때 처리할지 정합니다.
- Java의 ECDSA는 기본으로 DER 서명을 쓰므로 `r‖s` 64바이트로 바꿔야 합니다.
- 자기가 클립보드에 쓴 내용은 `core`의 `decideShare`와 같은 규칙으로 거릅니다. 마지막으로 알고 있는 내용은 앱이 꺼져도 남아야 하며, 원문 대신 해시로 저장합니다.

## S09에서 넘어온 것
- `DatabasePort`, `SecureStorePort`, `FilePort`를 만들고 [계약 테스트](../architecture/client.md#어댑터-계약-테스트)를 통과시킵니다. 
- `client`는 데이터베이스를 자기만 쓴다고 가정하고 상태를 메모리에 둡니다. 네이티브가 뒤에서 항목을 받으면 웹뷰의 `client`가 모르므로, 어느 쪽이 소유자인지와 넘겨주는 방법을 먼저 정합니다. 같은 기기가 두 번 연결하면 서버가 먼저 있던 쪽을 끊습니다(`replaced`).
- `client`의 전송은 웹뷰가 살아 있을 때만 진행됩니다. 앱을 바꾸면 멈췄다가 `resumed`에서 이어집니다.

## S10에서 넘어온 것
- 화면은 `openApp(ports)`와 `<SharelyApp>`으로 그립니다. 구현할 어댑터 목록과 주의점은 [공용 화면](../architecture/features.md)에 있습니다.
- `shortcuts`는 `null`, `shareIntake`와 `scanner`는 구현합니다. 카메라 화면은 `slots.viewfinder`에 넣습니다.
- `backgroundClipboardWrite`가 켜져 있으면 받은 텍스트를 자동으로 복사하는 설정이 나옵니다.
- 알림을 누르면 `NotificationPort.onOpen`에 항목 ID를 넘깁니다.
- 모바일 데이터일 때 자동으로 받지 않는 기능은 없습니다. 지금은 크기로만 정합니다.

## S13에서 넘어온 것
푸시의 동작과 형식은 [중계 서버](../architecture/relay.md#푸시)에, 주의점은 [측정 결과](../research/push-result.md)에 있습니다. 수신부의 본보기는 `spikes/push/android`입니다.

- 매니페스트에 `firebase_messaging_installation_id_enabled`를 `true`로 넣어야 `register()`와 `onRegistered(설치 ID)`가 동작합니다. 없으면 `IllegalStateException`이 납니다. `getToken()`과 `onNewToken`은 폐기 예정인 방식입니다.
- 받은 설치 ID를 `PUT /v1/spaces/:space/push`로 등록합니다. 서버가 무효 주소를 지우므로 **앱을 켤 때마다** 다시 보냅니다. 같은 값이면 서버는 아무것도 쓰지 않습니다. 이 요청을 보내는 함수는 `client`에 아직 없습니다.
- 데이터는 `{ v: "1", itemId }`입니다. `pushMessageSchema`와 같은 규칙으로 검증하고, 그 항목만이 아니라 밀린 것을 모두 가져옵니다.
- 급한 푸시를 받고도 알림을 띄우지 않으면 Google이 우선순위를 낮출 수 있습니다. 클립보드에만 저장하고 알림을 끄는 설정을 둘지 정할 때 고려합니다.
- 앱이 뒤로 가면(`paused`) 연결을 직접 닫는 것이 좋습니다. 열어 둔 채 얼면 푸시가 최대 45초 늦어집니다.
- 테스트 앱은 진짜 앱과 패키지 이름이 같고 서명이 다릅니다. 폰에 남아 있으면 `adb uninstall app.sharely.android`로 먼저 지웁니다.
- 끝나면 `spikes/push/android`를 지웁니다.

## 작업
1. 공유 시트(텍스트, 파일 여러 개)와 텍스트 선택 메뉴. **앱 화면을 열지 않고** 작은 시트에서 기기를 고르고 전송
2. 자주 보내는 기기를 공유 시트에 직접 표시
3. 빠른 설정 타일
4. S06에서 채택한 자동 공유와 자동 클립보드 저장. 각각 켜고 끄기
5. FCM 수신 → 네이티브에서 가져와 복호화 → 클립보드 저장 → 알림. 웹뷰 없이 동작
6. Kotlin 복호화가 S07 테스트 벡터 통과
7. Android Keystore, 로컬 데이터베이스를 웹뷰와 네이티브가 안전하게 공유
8. 큰 파일은 네이티브에서 전송하고 진행 알림 표시, 다운로드 폴더 저장
9. QR 스캔, 뒤로 가기, 키보드, 화면 가장자리, 글자 크기. S01의 `android-*.svg`를 VectorDrawable로 바꾸고 앱 아이콘, 테마 아이콘, 알림 아이콘을 폰에서 확인(24dp 기준도 공식 문서로 재확인)
10. 새 버전 확인과 APK 설치 안내
11. 버전 코드 관리와 배포 서명

## 완료 기준
- [x] 다른 앱에서 공유 → PC 도착까지 두 번 이하의 탭
- [x] 앱이 꺼진 상태에서 PC가 보낸 텍스트를 바로 붙여넣기(자동 저장을 켠 경우)
- [x] 재부팅 후와 화면이 꺼진 상태에서 수신
- [x] 200MB 파일을 앱을 전환하면서 전송
- [ ] 서명된 APK 설치와 덮어 설치 업데이트 — 일부만 확인. [세션 결과](#세션-결과)

## 검증 방법
- 실제 S20+에서 확인하고 `adb` 로그로 오류 확인
- 최신 Android 에뮬레이터에서 주요 흐름 확인
- APK 서명 지문 확인

## 위험과 대안
- 삼성 배터리 관리로 수신 지연 → 확인 방법과 설정 안내
- 웹뷰와 네이티브가 동시에 키 사용 → 네이티브를 단일 소유자로

## 다음 세션에 넘길 것
- APK 생성 명령
- 개발자 등록용 APK([M-11](../manual-tasks.md#m-11-구글-android-개발자-등록))

## 복사용 프롬프트

```text
Sharely S14 "Android 앱" 세션을 진행해 줘.

먼저 CLAUDE.md와 docs/sessions/S14-android-app.md를 읽고, 이어서 아래 문서를 읽어 줘.
- docs/decisions/0005-android-clipboard.md
- docs/product/feature-matrix.md
- docs/architecture/security.md

목표: React 웹뷰 화면과 Kotlin 네이티브 기능을 합친 Android 앱을 완성한다.

이번 세션에서 특히 중요한 점:
S20+가 USB로 연결되어 있으니 실제 폰에서 확인하면서 진행해 줘. 공유할 때 앱 전체가 열리지 않고 가볍게 끝나는 경험이 중요해. 폰에 있는 예전 Sharely는 서명이 달라 삭제해야 하니 지우기 전에 알려 줘.

진행 방법:
1. 선행 조건이 끝났는지 실제로 확인하고, 빠진 것이 있으면 먼저 알려 줘.
2. 저장소의 현재 코드와 문서를 비교하고, 달라진 라이브러리와 플랫폼 제한은 공식 문서로 다시 확인해 줘.
3. 짧은 구현 계획을 세운 뒤 최신 main에서 `feat/android-app` 브랜치를 만들어 진행해 줘.
4. 세션 문서의 "제외" 항목은 하지 말고, 필요해 보이면 제안만 해 줘.
5. 완료 기준을 하나씩 실제로 검증해 줘. 확인하지 못한 것은 이유와 함께 그대로 적어 줘.
6. 세션 문서의 "세션 결과", docs/README.md의 진행표, 바뀐 설계 문서와 다음 세션 문서를 갱신해 줘.
7. PR을 열고 내가 직접 할 일을 정리해 줘. 병합은 내가 할게.
```

## 세션 결과
> 세션이 끝난 뒤 패키지 이름을 `app.sharely.android`에서 `stream.sharely.app`으로 바꿨습니다. [이유](../manual-tasks.md#m-11-구글-android-개발자-등록)

PR: [#22](https://github.com/GWANGUIAN/sharely/pull/22) · 2026-12-31, Galaxy S20+(Android 13)와 Android 17 에뮬레이터

**완료한 것**
- 앱을 열지 않는 보내기: 공유 창과 글자 선택 메뉴의 작은 창, 공유 창에 기기 바로 표시, 빠른 설정 타일, 자동 보내기(실험 기능, 기본 꺼짐)
- 웹뷰 없이 받기: FCM으로 깨어나 Kotlin이 받아서 풀고 클립보드, 알림, `Download` 폴더에 넣음. S07 벡터 통과
- 화면과 네이티브가 데이터베이스 하나를 [번갈아 씀](../architecture/client.md#android-화면과-네이티브가-번갈아-쓰기)
- 서명된 APK를 만드는 `pnpm --filter @sharely/android apk`, CI의 `android` 작업
- `spikes/push/android` 삭제

**완료 기준 확인** (3회씩, 표시가 없으면 S20+)
| 기준 | 결과 |
|---|---|
| 공유 → PC 도착까지 2번 이내 | 통과. 3/3, 앱이 종료된 상태에서 약 1초 |
| 앱이 꺼진 상태에서 바로 붙여넣기 | 통과. 3/3, 알림까지 1.2~3.6초(9회) |
| 재부팅 후, 화면이 꺼진 상태 | 통과. 재부팅 후 잠금을 한 번 풀고 앱을 열지 않은 채 3/3(3.0~3.5초). 화면이 꺼진 상태 3/3(1.6~2.4초, 1회는 강제 절전) |
| 앱을 전환하며 200MB | 통과. 보내기와 받기 각각 3/3. USB로 연결한 로컬 서버로 잼 |
| 서명된 APK | **일부.** 실제 키의 APK를 S20+에 설치해 시작 화면까지 확인. 덮어 설치는 임시 키로 에뮬레이터에서 확인했고 연결이 유지됨 |

**계획과 달라진 것**
- 기본 Android 17에서는 화면 내용 권한 없이 복사를 알아채지 못합니다. 권한을 늘리지 않고 한계로 둡니다([결정 0005](../decisions/0005-android-clipboard.md#a를-실험-기능으로-제공할-때)).
- 앱을 열었을 때 새 클립보드를 보낼지 제안하는 기능은 넣지 않았습니다. 보내기 버튼으로 대신합니다.
- 큰 파일을 보내는 중에 앱을 열거나 닫으면 진행 중이던 조각(8MiB씩 최대 3개)은 다시 보냅니다.

**확인하지 못한 것**
- 서명한 앱으로 운영 서버에 연결하기(운영 등록키 필요), 카메라로 실제 QR 찍기, 브라우저로 받은 APK의 "제한된 설정 허용", S20+에서 이 앱의 자동 보내기. [M-22](../manual-tasks.md#m-22-android-앱-직접-확인)에서 확인합니다.
- 새 버전 내려받기. 아직 릴리스가 없어 S16에서 확인합니다.
- 재부팅 후 잠금을 풀기 전의 수신

**제안**
- 웹뷰와 네이티브를 잇는 코드가 데스크톱과 비슷합니다. 세 번째로 필요해지면 합칩니다.
