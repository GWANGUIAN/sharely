# 패키지 구조

```
apps/
  desktop/     Tauri v2. src(React) + src-tauri(Rust). OS마다 다른 것은 src-tauri/src/system에만 둠
  android/     Capacitor. src(React) + android(Kotlin)
  web/         아이폰 웹앱 + 접속 기기 확인 Worker
  relay/       중계 서버 Worker
  landing/     소개 페이지
  storybook/   디자인 시스템 문서와 UX 프로토타입
packages/
  tokens/      색, 글꼴, 간격, 모서리, 움직임 값과 Tailwind 테마 CSS
  ui/          Radix 기반 컴포넌트. 제품 로직 없음
  brand/       로고, 아이콘, 삽화
  i18n/        ko, en 문구와 형식
  core/        항목, 기기, 공간, 정책(순수 함수)
  protocol/    서버와 주고받는 메시지 스키마와 버전
  crypto/      암호화, 연결 절차, 테스트 벡터
  platform/    OS 기능 인터페이스와 가짜 구현
  client/      연결, 동기화, 전송 큐, 파일 조각
  features/    공용 화면과 상태(타임라인, 연결, 설정)
  testing/     가상 기기, 가짜 서버와 시계, 고장 나는 네트워크, 어댑터 계약 테스트
  config-typescript/  공유 tsconfig. base(DOM, Node 없음), web-crypto, web-network, react
tools/
  admin/       등록키 발급과 폐기, Worker 배포와 되돌리기
  device/      명령줄 가상 기기와 전송 측정, 앱 화면 캡처
spikes/        S06 검증 코드. 검증 후 삭제하거나 정식 코드로 옮김
```

## 의존 규칙
| 패키지 | 가져올 수 있는 것 |
|---|---|
| `tokens`, `brand` | 없음 |
| `ui` | `tokens`, `brand` |
| `i18n` | 없음 |
| `core` | 없음 |
| `protocol` | `core` |
| `crypto` | `core`, `protocol` |
| `platform` | `core` |
| `client` | `core`, `protocol`, `crypto`, `platform` |
| `features` | `client`, `platform`, `core`, `ui`, `i18n` |
| `apps/desktop, android, web` | `features` 이하 전부 |
| `apps/relay` | `core`, `protocol`, `crypto`(**`@sharely/crypto/seal`만**) |
| `apps/landing` | `ui`, `tokens`, `brand`, `i18n` |
| `apps/storybook` | `features`, `client`, `platform`, `core`, `ui`, `tokens`, `brand`, `i18n` |
| `testing` | `core`, `protocol`, `crypto`, `platform` |
| `tools/admin` | `core` |
| `tools/device` | `client`, `platform`, `core`, `i18n` |

`testing`, `config-typescript`, `admin`은 어디서나 `devDependencies`로만 가져옵니다. 앱끼리는 서로 가져오지 않습니다.

표에는 **직접** 가져올 수 있는 것만 적습니다. `pnpm check`와 CI가 두 가지로 검사합니다.

- `scripts/check-dependencies.mjs`: 각 `package.json`의 `@sharely/*` 의존성을 표와 비교합니다. 표의 코드는 `scripts/dependency-rules.mjs`이며, 표에 없는 패키지는 실패합니다.
- `turbo boundaries`: `package.json`에 적지 않은 패키지나 다른 패키지 폴더의 파일을 가져오면 실패합니다. Turborepo의 허용 규칙은 간접 의존에도 적용되어 이 표를 표현할 수 없으므로 쓰지 않습니다.

패키지는 빌드하지 않고 `src/index.ts`를 그대로 공개합니다. 앱의 번들러가 함께 변환합니다. 패키지는 `exports`에 적힌 진입점만 공개합니다.

relay는 `crypto`의 기본 진입점을 가져오지 않습니다. 서명할 바이트를 만드는 함수(`authBytes`, `rosterBytes`)는 `protocol`에, 명단 규칙(`checkFirstRoster`, `checkRosterChange`)은 `core`에 있으므로 서명 검증만 WebCrypto로 직접 부릅니다.

relay는 단축어용 봉인(암호화만)에 `@sharely/crypto/seal` 진입점만 씁니다. 여는 함수가 있는 기본 진입점을 `apps/relay`에서 가져오면 `biome.json`의 `noRestrictedImports`가 실패시킵니다. 서버에 들어가지 않는 `apps/relay/test`와 `scripts`는 가상 기기를 쓰므로 예외입니다.

`ui`는 `@sharely/ui/styles.css`도 공개합니다. 사용 규칙은 [디자인 시스템](design-system.md)에 있습니다.

## 플랫폼 인터페이스
OS마다 다른 기능은 `platform`에 약속만 두고 앱이 구현을 넣습니다.

```ts
export interface ClipboardPort {
  read(): Promise<Result<ClipboardSnapshot, ClipboardError>>;
  write(content: ClipboardContent): Promise<Result<void, ClipboardError>>;
  watch(listener: (snapshot: ClipboardSnapshot) => void): Unsubscribe;
}

export interface PlatformCapabilities {
  autoShareOnCopy: boolean;
  backgroundClipboardWrite: boolean;
  push: "fcm" | "web-push" | "none";
  clipboardAsks: boolean;
  keepsFilesInside: boolean;
}
```

인터페이스: `ClipboardPort`, `HotkeyPort`, `SelectionPort`, `ShareIntakePort`, `NotificationPort`, `OpenerPort`, `AppsPort`, `LinkTitlePort`, `SecureStorePort`, `DatabasePort`, `FilePort`, `ScannerPort`, `LifecyclePort`, `UpdaterPort`.

`client`가 쓰는 네트워크(`TransportPort`)와 시계(`ClockPort`)도 인터페이스입니다. `fetch`와 `WebSocket`이 있는 곳에서는 `createWebTransport`와 `systemClock`을 그대로 씁니다.

`DatabasePort`, `SecureStorePort`, `FilePort`를 구현하면 [계약 테스트](client.md#어댑터-계약-테스트)를 통과해야 합니다.

화면은 `if (isAndroid)` 대신 **어댑터가 있는지와 기능 여부**(`capabilities`)로 나눕니다. 새 플랫폼은 어댑터만 추가하면 됩니다. 앱이 넘길 전체 목록은 [공용 화면](features.md#앱이-구현할-어댑터)에 있습니다.

## 새 콘텐츠 종류 추가
`core`의 항목 종류 → `protocol` 스키마 → `features`의 표시 부품 등록 순서로 추가합니다. 모르는 종류를 받은 구버전은 오류 대신 "업데이트가 필요한 항목"으로 표시합니다.
