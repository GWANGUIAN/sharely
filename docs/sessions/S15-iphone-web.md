# S15. 아이폰 웹앱

[← S14](S14-android-app.md) · [세션 목록](README.md) · [S16 →](S16-release.md)

## 목표
홈 화면에 설치해 쓰는 아이폰 웹앱을 `app.sharely.stream`에 배포한다.

## 작업 환경
Windows + iPhone · 브랜치 `feat/iphone-web`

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
- 설치 안내, 알림, 단축어(채택 시)

**제외**

- App Store 앱

## S06에서 넘어온 것
iPhone이 없어 확인하지 못했습니다. 만들기 전에 실제 iPhone에서 먼저 확인합니다. S06b에서 확인된 것은 건너뜁니다.

- 홈 화면에 설치한 웹앱과 Safari의 저장 공간이 나뉘는지
- 카메라 앱으로 찍은 QR이 어디서 열리는지, 웹앱 안 카메라가 동작하는지
- 클립보드 읽기와 쓰기에 뜨는 시스템 확인
- Web Push 수신과 눌렀을 때 이동(잠금 화면 포함)
- 단축어를 공유 시트에 추가하는 과정(S06b에서 채택한 경우)
- 길게 누르기와 문자 인증 코드 자동 완성

## S07에서 넘어온 것
- 기기 키는 `generateDeviceKeys({ extractable: false })`로 만들어 IndexedDB에 `CryptoKeyPair` 그대로 저장합니다. 공간 키는 자기 교환 키로 봉인해(`sealSpaceKey`) 저장합니다.
- 꺼낼 수 없는 키를 IndexedDB에 넣고 다시 읽는 것은 **확인하지 않았습니다**. 실제 iOS에서 앱을 껐다 켠 뒤에도 서명과 키 교환이 되는지 먼저 확인합니다.

## 작업
1. 서버에서 Android 접속을 구분해 앱 코드 대신 APK 다운로드 화면만 응답. 정적 파일보다 Worker가 먼저 실행되도록 설정
2. 캐시가 Android용과 아이폰용 응답을 섞지 않게 처리
3. 홈 화면 아이콘(`apple-touch-icon.png` 180px)이 실제 iPhone에서 선명한지 확인. Safari 설치 안내: iOS 버전별 실제 버튼 위치, 카카오톡 등 앱 안 브라우저에서는 Safari로 열기 안내
4. 설치된 상태에서만 등록과 연결
5. 웹앱 안 QR 스캔과 6자리 대안
6. 알림 권한 요청, 서비스 워커 수신, 누르면 해당 항목과 큰 복사 버튼
7. 클립보드 보내기: 시스템 확인이 뜬다는 점을 미리 안내
8. 이미지와 파일은 공유 시트로 저장
9. 단축어: 채택 시 설치 링크, 전송 전용 토큰, 폐기, 암호화 차이 안내
10. 오프라인 화면과 안전한 업데이트, CSP
11. 화면 가장자리, 키보드, 뒤로 가기 동작

## 완료 기준
- [ ] 실제 iPhone에서 설치 → 연결 → 알림 → 복사 완료
- [ ] Android 접속 시 APK 버튼만 보이고 앱 파일을 받을 수 없음(일반 접속 기준)
- [ ] 앱을 닫았다가 하루 뒤 열어도 연결 유지
- [ ] 첫 JS 200KB 이하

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
_세션이 끝나면 작성합니다: 완료한 것, 계획과 달라진 것, 확인하지 못한 것, PR 링크._
