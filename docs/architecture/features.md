# 공용 화면

`@sharely/features`는 모든 앱이 함께 쓰는 화면과 상태입니다. 앱은 OS 기능을 구현한 **어댑터**를 넘기고 화면 하나를 그립니다.

## 진입점
```tsx
import { openApp, SharelyApp, ShortcutHud, ShortcutItems, ShortcutPreview, watchOverlays } from "@sharely/features";

const app = await openApp(ports); // 연결이 없어도 열립니다. 실패는 화면으로 나타납니다.

<SharelyApp app={app} slots={{ titleBar, viewfinder, settings }} />

const overlays = watchOverlays(app);                                   // 메인 창
<ShortcutHud state={overlays.state.get()} onAction={overlays.act} />   // 단축키 결과 표시
<ShortcutItems state={overlays.state.get()} onAction={overlays.act} /> // 빠른 패널
<ShortcutPreview state={overlays.state.get()} />                       // 붙여넣기 미리보기
```

| 공개한 것 | 쓰는 곳 |
|---|---|
| `openApp`, `AppCore`, `AppPhase` | 앱 시작. `AppCore.close()`로 끝냄 |
| `SharelyApp` | 첫 실행부터 설정까지 전체 화면. 문구, 토스트, 배경을 포함 |
| `ShortcutHud`, `ShortcutItems`, `ShortcutPreview` | PC의 작은 결과 표시, 빠른 패널, 붙여넣기 미리보기. `AppCore` 없이 값만 받아 그림. 아래 [작은 창](#작은-창) 참고 |
| `watchOverlays`, `parseOverlayState`, `parseOverlayAction` | 작은 창에 보낼 값과, 그 창에서 누른 것을 처리하는 함수 |
| `slots` | `titleBar`(PC 상단바), `viewfinder`(카메라 화면), `notificationStatus`(설정의 "알림" 안. 실제로 알림이 오는지), `settings`(설정 끝에 앱 전용 항목) |
| `GetApp`, `InstallGuide` | 웹으로 접속한 PC와 설치 전 아이폰의 안내. Android는 [서버가 답함](web.md#접속한-기기마다-다른-응답). `LocaleProvider`로 감싸서 씀 |
| `sourceOfFile` | 웹의 `File`을 `FileSource`로 바꿈. `ref`가 없어 재시작 뒤 이어 올리지 못함 |
| `readShortcut`, `acceleratorOf` | 누른 키를 단축키로 읽고 `HotkeyPort`의 이름으로 바꿈 |

## 앱이 구현할 어댑터
형식은 `AppPorts`(`packages/features/src/state/ports.ts`)이고, 각 약속은 `packages/platform/src`의 주석에 있습니다. `null`을 넘기면 그 기능에 딸린 화면이 나오지 않습니다.

| 어댑터 | 없어도 됨 | 하는 일과 주의점 |
|---|---|---|
| `client` | | [클라이언트 SDK](client.md)의 어댑터. 데이터베이스, 비밀 저장소, 파일, 네트워크, 시계, 생명 주기 |
| `preferences` | | 이 기기의 설정을 넣는 `DatabasePort`. **`client`의 데이터베이스와 따로 둡니다.** 연결을 끊으면 `client`의 것은 비워집니다 |
| `device` | | 기기 종류와 운영체제가 부르는 이름 |
| `capabilities` | | `autoShareOnCopy`, `backgroundClipboardWrite`, `push`, `clipboardAsks`(읽을 때 시스템이 한 번 더 물음), `keepsFilesInside`(받은 파일이 앱 안에 있어 공유 시트로 내보냄) |
| `clipboard` | | 읽기, 쓰기, 복사 감시. 웹에서는 누른 동작 안에서만 쓸 수 있음 |
| `opener` | | 링크(`http`, `https`만)와 받은 파일 열기. 프로그램은 묻지 않고 실행하지 않음 |
| `notifications` | | 권한, 표시, 눌렀을 때의 항목 ID |
| `scanner` | ○ | QR 읽기. `signal`이 취소되면 카메라를 끔 |
| `shortcuts.hotkeys` | ○ | 등록에 실패하면 `taken`. `yieldTo`의 앱이 앞에 있으면 키를 그 앱에 넘김. `hold`를 넘기면 누르고 있는 동안의 `←`, `→`와 놓은 때를 알리고, 그 키들이 앞의 앱에 들어가지 않게 함 |
| `shortcuts.selection` | ○ | 선택한 내용 읽기와 바꿔 넣기. 시스템 클립보드는 그대로 둠 |
| `shortcuts.apps` | ○ | 앞에 있는 앱과 실행 중인 앱의 이름 |
| `shareIntake` | ○ | 공유 시트에서 받은 내용. 공간이 열리기 전에 온 것은 기다렸다가 보냄 |
| `fileDrops` | ○ | 창 위로 끌어온 파일. 없으면 웹 페이지의 끌어놓기를 씀 |
| `linkTitles` | ○ | 링크 제목 읽기. 아래 [링크 제목](#링크-제목) 참고 |
| `updater` | ○ | 새 버전 확인과 설치 |
| `iphoneShortcutLink` | ○ | 단축어를 설치하는 iCloud 주소. `null`이면 단축어 설정이 나오지 않음 |
| `languages` | | 시스템 언어. 원하는 순서대로 |

`LifecyclePort`의 `resumed`와 `paused`는 **앱이 앞에 있는지**도 뜻합니다. 앞에 있으면 알림을 띄우지 않습니다. 창을 숨긴 채 절전에서 깨어나면 `resumed` 다음에 `paused`를 보내야 알림이 계속 옵니다.

가짜 구현은 `@sharely/platform/fake`에 있고, 전부 조립한 예는 `apps/storybook/src/flows/demo-device.ts`입니다.

## 안쪽 구조
- `state/`: 화면 없는 상태. `client`를 구독하고 화면에 줄 값과 동작을 만듭니다. 단위 테스트는 여기에 있습니다.
- `app/`, `home/`, `pairing/`, `timeline/`, `settings/`, `shortcuts/`: 표시. 상태의 값을 그리고 동작을 부릅니다.
- `.tsx` 파일에서 `client`의 함수나 `WebSocket`, `fetch`, `crypto`, `indexedDB`를 쓰면 `biome.json`의 규칙이 실패시킵니다.
- 항목 종류별 표시는 `timeline/`의 등록표에 한 줄씩 있습니다. 표에 없는 종류는 "업데이트가 필요한 항목"으로 나옵니다.
- 목록은 화면 근처의 줄만 그립니다. 포커스가 있는 줄은 화면 밖이어도 남깁니다.

## 앱 업데이트
`UpdaterPort`를 넣으면 새 버전 안내와 설정의 "버전" 영역이 나옵니다. `way`가 방법을 정합니다: `restart`(받아서 설치하고 다시 켜짐), `by-hand`(파일을 내려받아 직접 설치), `on-start`(다시 켜면 새 버전). `state/updates.ts`가 켤 때와 6시간마다 확인하고, 파일을 주고받는 중에는 끝날 때까지 설치를 미룹니다. "나중에"를 누르면 그 버전은 다음에 켤 때까지 다시 권하지 않습니다. 서버 쪽 과정은 [배포와 업데이트](release.md)에 있습니다.

## 작은 창
`AppCore`와 데이터베이스는 **메인 창 하나**에만 있습니다. 결과 표시, 빠른 패널, 미리보기는 다른 웹뷰 창이므로 `AppCore`를 함께 쓸 수 없습니다.

1. 메인 창의 `watchOverlays(app)`가 세 창에 보일 내용을 JSON으로 바꿀 수 있는 값(`OverlayState`)으로 만듭니다.
2. 앱이 그 값을 창에 전달하고, 창은 `parseOverlayState`로 검증해 그립니다.
3. 창에서 누른 것(`OverlayAction`)은 메인 창으로 돌아와 `parseOverlayAction`을 거쳐 `overlays.act`로 처리됩니다.

메인 창은 닫아도 숨겨질 뿐 계속 실행되므로 단축키도 동작합니다.

## 상단바
`slots.titleBar`를 넣는 앱은 루트에 CSS 변수 `--title-bar`로 높이를 적습니다. 화면은 상단바 아래에서만 스크롤되고, 대화 상자도 상단바를 덮지 않습니다.

## 링크 제목
보내는 기기만 제목을 읽고, 받는 기기는 그 주소에 접속하지 않습니다. 설정에서 끌 수 있습니다. 어댑터는 쿠키 없이 페이지의 앞부분만 읽고, 내부 네트워크 주소는 이름을 푼 뒤와 이동한 뒤에도 거절해야 합니다. 한 번만 열 수 있는 링크는 제목을 읽는 것으로 소모될 수 있습니다.

이미지 미리보기도 보내는 기기가 만듭니다. 가장 긴 변 160px의 WebP이며, WebP로 내보내지 못하는 Safari에서는 JPEG입니다. `data:` 주소로 표시하므로 CSP의 `img-src`에 `data:`가 필요합니다.

## 확인 도구
Storybook의 `Flows`가 가짜 서버에 실제 `client`를 붙여 모든 흐름을 테스트합니다. `apps/storybook`에서 실행합니다.

| 명령 | 하는 일 |
|---|---|
| `node scripts/walk-flows.mjs <폴더> [주소] [흐름]` | 실행 중인 Storybook에서 흐름을 끝까지 누르고 캡처. `thousand`는 1,000개 목록의 프레임 시간, `widths`는 375, 768, 1280px 한/영 |
| `RELAY_KEY=<등록키> node scripts/walk-relay.mjs <폴더> [주소] [포트]` | 이 PC에서 켠 실제 중계 서버에 브라우저 두 개를 연결해 주고받고, 세 번째 브라우저로 복구 코드를 써서 돌아오기 |
