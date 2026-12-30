# S06. Android와 iPhone 제약 검증

[← S05](S05-spike-windows.md) · [세션 목록](README.md) · [S06b →](S06b-spike-iphone.md) · [S07 →](S07-protocol-crypto.md)

## 목표
Android 자동 클립보드 공유와 아이폰 공유 방법의 채택 여부를 실제 기기로 결정한다.

## 작업 환경
Windows + Galaxy S20+ + iPhone · 브랜치 `spike/mobile`

## 선행 조건
- S02 병합
- [M-08 Android 폰](../manual-tasks.md#m-08-android-폰-연결)
- [M-07 iPhone](../manual-tasks.md#m-07-테스트용-iphone)(없으면 해당 항목만 보류)

## 먼저 읽을 문서
- [decisions/0005-android-clipboard.md](../decisions/0005-android-clipboard.md)
- [decisions/0006-iphone-web.md](../decisions/0006-iphone-web.md)
- [research/platform-feasibility.md](../research/platform-feasibility.md)

## 범위
**포함**

- `spikes/android-clipboard` 최소 Kotlin 앱
- `spikes/ios-pwa` 최소 웹앱과 단축어

**제외**

- 제품 UI
- 실제 서버(임시 확인용 주소만 사용)

## S04에서 넘어온 것
- Android 텍스트 알림을 누르면 앱이 열리면서 바로 복사할 수 있는지. 안 되면 항목을 강조하고 한 번 더 누르게 합니다(아이폰과 같은 방식).
- 앱(WebView) 안의 파일 버튼에서도 카메라를 고를 수 있는지. S20+의 Chrome에서는 확인했습니다.
- 길게 누르기는 S20+의 Chrome에서 확인했습니다. 아이폰과 문자 인증 코드 자동 완성은 아직입니다.

## 작업
1. Android 기본 경로: 공유 시트, 텍스트 선택 메뉴, 빠른 설정 타일에서 클립보드 읽기
2. Android 쓰기: 앱이 뒤에 있을 때와 프로세스가 깨어난 직후 클립보드에 쓰기
3. Android 자동 읽기 A(접근성 + 포커스 창)와 B(adb 로그 권한)를 결정 0005의 기준으로 측정
4. 배터리 최적화, 재부팅, 화면 꺼짐, 키보드 입력 중, 직접 설치한 앱의 접근성 권한 제한 확인
5. 최신 Android 에뮬레이터에서 같은 항목 반복
6. 아이폰: 홈 화면 설치 후 저장 공간 분리, 카메라 QR이 어디서 열리는지, 웹앱 안 카메라, 클립보드 읽기/쓰기, Web Push 수신과 눌렀을 때 이동
7. 아이폰 단축어: 공유 시트에서 텍스트/이미지/파일을 POST, 사용자 지정 헤더, 설치와 토큰 입력 과정의 난이도
8. 최신 iOS에서 Web Share Target 지원 여부 재확인

## 완료 기준
- [ ] 결정 0005와 0006의 각 후보에 채택/제외/실험 결론 — 0005는 완료. 0006의 단축어는 **보류**(iPhone 없음, S06b)
- [x] 기기, OS 버전, 시도 횟수와 성공 횟수가 있는 결과표 — [Android 결과](../research/mobile-result.md)
- [x] 기능표의 `검증 필요`가 모두 결론으로 바뀌거나 미검증 사유가 적힘

## 검증 방법
- `docs/research/mobile-result.md`에 결과 저장
- `adb`로 반복 측정하고 화면 녹화로 키보드 깜박임 확인

## 위험과 대안
- 접근성 방식이 최신 Android에서 막힘 → 빠른 설정 타일을 주 방법으로
- 아이폰을 구하지 못함 → 미검증으로 남기고 S15 시작 조건으로 이동

## 다음 세션에 넘길 것
- Android 플러그인 목록(S14)
- 단축어 채택 시 봉인 규격(S07, S08)
- 기능표 갱신

## 복사용 프롬프트

```text
Sharely S06 "Android와 iPhone 제약 검증" 세션을 진행해 줘.

먼저 CLAUDE.md와 docs/sessions/S06-spike-mobile.md를 읽고, 이어서 아래 문서를 읽어 줘.
- docs/decisions/0005-android-clipboard.md
- docs/decisions/0006-iphone-web.md
- docs/research/platform-feasibility.md

목표: Android 자동 클립보드 공유와 아이폰 공유 방법의 채택 여부를 실제 기기로 결정한다.

이번 세션에서 특히 중요한 점:
사용자에게 강한 권한을 요구하는 방식은 성공률뿐 아니라 설정 난이도와 보안 부담까지 비교해서 추천해 줘. 폰의 설정을 바꾸거나 앱을 설치하기 전에 무엇을 할지 알려 주고, 끝나면 테스트 앱과 권한을 정리해 줘. 아이폰에서 해야 할 동작은 한 단계씩 안내해 줘.

진행 방법:
1. 선행 조건이 끝났는지 실제로 확인하고, 빠진 것이 있으면 먼저 알려 줘.
2. 저장소의 현재 코드와 문서를 비교하고, 달라진 라이브러리와 플랫폼 제한은 공식 문서로 다시 확인해 줘.
3. 짧은 구현 계획을 세운 뒤 최신 main에서 `spike/mobile` 브랜치를 만들어 진행해 줘.
4. 세션 문서의 "제외" 항목은 하지 말고, 필요해 보이면 제안만 해 줘.
5. 완료 기준을 하나씩 실제로 검증해 줘. 확인하지 못한 것은 이유와 함께 그대로 적어 줘.
6. 세션 문서의 "세션 결과", docs/README.md의 진행표, 바뀐 설계 문서와 다음 세션 문서를 갱신해 줘.
7. PR을 열고 내가 직접 할 일을 정리해 줘. 병합은 내가 할게.
```

## 세션 결과
PR: [#9](https://github.com/GWANGUIAN/sharely/pull/9) · 측정값: [Android 클립보드 측정 결과](../research/mobile-result.md)

**완료한 것**
- S20+(Android 13)와 Android 17 에뮬레이터에서 기본 경로, 뒤에서 쓰기, 자동 공유 A와 B를 측정했습니다.
- 자동 저장과 알림 복사는 채택, 자동 공유 A는 실험 기능, B는 제외로 정했습니다([결정 0005](../decisions/0005-android-clipboard.md)).
- S04에서 넘어온 것: 알림을 누르면 앱이 열리며 바로 복사됩니다. 앱 안의 파일 버튼에서도 카메라를 고를 수 있습니다.
- 폰의 테스트 앱과 권한을 지우고, 바꾼 설정이 처음 기록한 값과 같은지 확인했습니다.

**계획과 달라진 것**
- 아이폰 작업(6~8번)은 [S06b](S06b-spike-iphone.md)로 나눴습니다. iPhone이 없고 이 PC에서 맥북에 접근할 수 없었습니다. `spikes/ios-pwa`도 S06b에서 만듭니다.
- 8시간 동작 확인은 사용자가 하지 않기로 했습니다. 그래서 A는 측정값이 좋아도 정식 기능으로 올리지 않았습니다.

**확인하지 못한 것**
- 8시간 유지, 화면이 꺼진 상태의 쓰기 결과, 실제 브라우저로 설치한 앱의 접근성 제한 해제, 카메라로 찍어 돌아오는 과정
- 다른 제조사 폰과 Android 14~16, 비밀번호 관리자 앱
- 아이폰 항목 전체와 문자 인증 코드 자동 완성
