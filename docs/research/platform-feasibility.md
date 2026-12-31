# 플랫폼 가능 여부 조사

조사일: 2026-12-30. "실제 확인"으로 적은 것 외에는 **문서 조사 결과이며 실제 기기로 확인한 것은 아닙니다.** 확인 상태를 항목마다 구분했습니다.

- **문서 확인**: 공식 문서나 소스에서 확인
- **검증 필요**: 간접 근거만 있거나 기기마다 다를 수 있음

## Android
실제 확인 내용은 [측정 결과](mobile-result.md)에 있습니다.

| 항목 | 결과 | 상태 |
|---|---|---|
| 백그라운드에서 클립보드 읽기 | 포커스 앱과 기본 키보드가 아니면 불가 | 문서 확인 |
| 클립보드 변경 알림 받기 | 읽기 권한이 없는 앱에는 전달되지 않고 거부 기록만 남음 | **실제 확인** |
| 백그라운드에서 클립보드 쓰기 | 가능. 꺼진 앱이 깨어난 직후도 가능 | **실제 확인**(Android 13, 17) |
| 접근성 서비스만으로 읽기 | 예외 목록에 없음. 포커스 창을 함께 쓰면 읽힘 | 예외 목록은 소스 확인, 포커스 창 방식은 **실제 확인** |
| adb 로그 읽기 방식 | KDE Connect 사용자들이 Android 14에서 성공했다는 글이 있으나, 1~2시간 뒤 멈추거나 업데이트 뒤 깨진다는 보고도 있음. 직접 측정해 보니 로그 접근이 일회성이라 재부팅 뒤 멈춤 | **실제 확인** |
| 공유 시트, 텍스트 선택 메뉴 | 이전 앱에서 이미 사용 | 공유 시트는 **실제 확인**, 선택 메뉴는 표시까지 확인 |
| Android 17의 새 클립보드, 접근성 제한 | 동작 변경 문서에 없음. 고급 보호 모드는 확인된 접근성 도구만 허용 | 문서 확인 |

테스트 기기는 Galaxy S20+(SM-G986N), Android 13, One UI 5.1, WebView 159입니다. 이 기기에서 성공해도 최신 Android에서 같다는 뜻은 아니므로 에뮬레이터 결과를 함께 남깁니다.

### 개발자 확인 제도
- 2026-09-30: 브라질, 인도네시아, 싱가포르, 태국의 참여 스토어부터 시작
- 2027년 이후: 전 세계, 직접 설치 포함으로 확대 예정. 한국의 정확한 날짜는 확인하지 못함
- 무료 계정: 최대 50대, 신분증과 비용 없음. 전체 배포 계정: $25와 신원 확인
- 패키지 이름과 서명키를 함께 등록. adb 설치는 계속 가능

## iPhone
시뮬레이터(iOS 27.3) 확인 내용은 [측정 결과](iphone-result.md)에 있습니다. 실제 iPhone으로 확인한 것은 없습니다.

| 항목 | 결과 | 상태 |
|---|---|---|
| 웹앱을 공유 시트에 표시 | 불가. 버그가 여전히 열려 있음(마지막 댓글 2026-12-04) | 문서 확인, **시뮬레이터 확인** |
| 클립보드 읽기 | 버튼을 누른 순간만 가능. 다른 앱의 내용이면 "붙여넣기"를 눌러야 함 | 문서 확인, **시뮬레이터 확인** |
| 클립보드 쓰기 | 버튼을 누른 순간만. 시스템 확인 없음 | 문서 확인, **시뮬레이터 확인** |
| Web Push | iOS 16.4+, 홈 화면 설치, 버튼으로 권한 요청 | 문서 확인. 구독과 수신은 미검증(시뮬레이터 한계) |
| 7일 저장소 삭제 | 홈 화면 웹앱의 자체 도메인은 예외 | 문서 확인 |
| 단축어 앱의 POST, 파일 전송 | 가능. 파일 이름은 전달되지 않음 | 문서 확인, **시뮬레이터 확인** |
| 단축어의 사용자 지정 헤더 | 가능. Apple 문서에는 없음 | **시뮬레이터 확인** |
| 단축어 설치 때 값 묻기 | [가져오기 질문](https://support.apple.com/guide/shortcuts/add-import-questions-to-shared-shortcuts-apdf330fd3a0/ios)으로 가능 | 문서 확인, 질문 화면만 **시뮬레이터 확인** |
| 단축어를 공유 시트에 표시 | 가능 | 문서 확인, **시뮬레이터 확인** |
| Safari와 웹앱의 저장 공간 분리 | 나뉨(쿠키 포함) | 문서 확인, **시뮬레이터 확인** |
| 카메라 QR이 Safari로 열림 | 그렇게 가정하고 설계 | 미검증([M-23](../manual-tasks.md#m-23-iphone-직접-확인)) |

## Windows와 macOS
Windows 실제 확인 내용은 [측정 결과](windows-hotkeys-result.md)에 있습니다.

| 항목 | 결과 | 상태 |
|---|---|---|
| Tauri 전역 단축키 | 누름과 뗌 구분, 실행 중 등록/해제 가능 | 문서 확인 |
| 다른 앱이 이미 등록한 단축키 | 등록 실패를 반환. 플러그인의 오류는 종류가 없는 문자열 | **실제 확인(Windows)** |
| 앱 내부 단축키와 겹침 | 전역 단축키가 우선함 | **실제 확인(Windows)** |
| Tauri 클립보드 플러그인 | 텍스트, 이미지, HTML 쓰기. 파일 목록 없음 | 문서 확인 |
| Windows 자체 상단바 | 가능 | 문서 확인 |
| 스냅 레이아웃 | 직접 만든 네이티브 창으로 동작. 커뮤니티 플러그인은 필요 없음 | **실제 확인(Windows)** |
| macOS 신호등 버튼 유지 | 제목 표시줄 겹치기 방식 | **실제 확인(macOS 26)** |
| ad-hoc 서명 | 가능. 공증되지 않아 사용자가 직접 허용 | 문서 확인 |
| 업데이트 서명 | 필수이며 끌 수 없음 | 문서 확인 |

## Cloudflare
한도는 [중계 서버 문서](../architecture/relay.md#무료-한도-2026-12-30-확인)에 정리했습니다.

- 공간별 Durable Object 무료 저장 한도는 공식 페이지끼리 1GB와 10GB로 달랐습니다. 계정 합계 5GB를 기준으로 설계합니다.
- R2를 켤 때 결제 수단이 필요한지는 읽은 문서에서 확인하지 못했습니다.
- `sharely.stream`의 네임서버는 Cloudflare입니다.

## 출처
- Android: [Android 10 개인정보 변경](https://developer.android.com/about/versions/10/privacy/changes), [ClipboardService 소스](https://raw.githubusercontent.com/aosp-mirror/platform_frameworks_base/master/services/core/java/com/android/server/clipboard/ClipboardService.java), [개발자 확인 안내](https://developer.android.com/developer-verification/guides), [개발자 확인 FAQ](https://developer.android.com/developer-verification/guides/faq)
- KDE Connect: [사용자 안내](https://userbase.kde.org/KDEConnect), [클립보드 동기화 글](https://discuss.kde.org/t/kde-connect-clipboard-sync/6422), [버그 428167](https://bugs.kde.org/show_bug.cgi?id=428167)
- iPhone: [Web Push](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/), [클립보드 API](https://webkit.org/blog/10855/async-clipboard-api/), [Web Share Target 버그](https://bugs.webkit.org/show_bug.cgi?id=194593), [저장소 정책](https://webkit.org/blog/14403/updates-to-storage-policy/), [추적 방지](https://webkit.org/tracking-prevention/), [단축어 API 요청](https://support.apple.com/guide/shortcuts/request-your-first-api-apd58d46713f/ios)
- Tauri: [전역 단축키](https://v2.tauri.app/plugin/global-shortcut/), [클립보드](https://v2.tauri.app/plugin/clipboard/), [창 꾸미기](https://v2.tauri.app/learn/window-customization/), [업데이트](https://v2.tauri.app/plugin/updater/), [macOS 서명](https://v2.tauri.app/distribute/sign/macos/), [RegisterHotKey](https://learn.microsoft.com/windows/win32/api/winuser/nf-winuser-registerhotkey)
- Capacitor: [환경 설정](https://capacitorjs.com/docs/getting-started/environment-setup), [지원 정책](https://capacitorjs.com/docs/main/reference/support-policy)
- Cloudflare: [Workers 한도](https://developers.cloudflare.com/workers/platform/limits/), [Durable Objects 한도](https://developers.cloudflare.com/durable-objects/platform/limits/), [R2 한도](https://developers.cloudflare.com/r2/platform/limits/), [Wrangler 프로필](https://developers.cloudflare.com/workers/wrangler/profiles/)
