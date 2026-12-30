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
- [ ] 다른 앱에서 공유 → PC 도착까지 두 번 이하의 탭
- [ ] 앱이 꺼진 상태에서 PC가 보낸 텍스트를 바로 붙여넣기(자동 저장을 켠 경우)
- [ ] 재부팅 후와 화면이 꺼진 상태에서 수신
- [ ] 200MB 파일을 앱을 전환하면서 전송
- [ ] 서명된 APK 설치와 덮어 설치 업데이트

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
_세션이 끝나면 작성합니다: 완료한 것, 계획과 달라진 것, 확인하지 못한 것, PR 링크._
