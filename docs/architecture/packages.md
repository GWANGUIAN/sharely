# 패키지 구조

```
apps/
  desktop/     Tauri v2. src(React) + src-tauri(Rust)
  android/     Capacitor. src(React) + android(Kotlin)
  web/         아이폰 웹앱 + 접속 기기 확인 Worker
  relay/       중계 서버 Worker
  landing/     소개 페이지
  storybook/   디자인 시스템 문서와 UX 프로토타입
packages/
  tokens/      색, 글꼴, 간격, 모서리, 움직임 값
  ui/          Radix 기반 컴포넌트. 제품 로직 없음
  brand/       로고, 아이콘, 삽화
  i18n/        ko, en 문구와 형식
  core/        항목, 기기, 공간, 정책(순수 함수)
  protocol/    서버와 주고받는 메시지 스키마와 버전
  crypto/      암호화, 연결 절차, 테스트 벡터
  platform/    OS 기능 인터페이스와 가짜 구현
  client/      연결, 동기화, 전송 큐, 파일 조각
  features/    공용 화면과 상태(타임라인, 연결, 설정)
  testing/     가상 기기, 가짜 시계와 네트워크
  config-typescript/  config-tailwind/
tools/
  admin/       등록키 발급과 폐기
spikes/        S05, S06 검증 코드. 검증 후 삭제하거나 정식 코드로 옮김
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
| `apps/relay` | `core`, `protocol` (**`crypto`의 복호화 기능 사용 금지**) |
| `apps/landing` | `ui`, `tokens`, `brand`, `i18n` |

앱끼리는 서로 가져오지 않습니다. 규칙은 CI에서 자동 검사합니다. 패키지는 `exports`에 적힌 진입점만 공개합니다.

relay가 단축어용 봉인(암호화만)을 해야 한다면 `@sharely/crypto/seal`처럼 별도 진입점만 허용합니다.

## 플랫폼 인터페이스
OS마다 다른 기능은 `platform`에 약속만 두고 앱이 구현을 넣습니다.

```ts
export interface ClipboardPort {
  read(): Promise<Result<ClipboardContent, ClipboardError>>;
  write(content: ClipboardContent): Promise<Result<void, ClipboardError>>;
}

export interface PlatformCapabilities {
  globalHotkeys: boolean;
  autoShareOnCopy: boolean;
  backgroundClipboardWrite: boolean;
  receiveFromShareSheet: boolean;
  push: "fcm" | "web-push" | "none";
}
```

인터페이스: `ClipboardPort`, `HotkeyPort`, `SelectionPort`, `ShareIntakePort`, `NotificationPort`, `SecureStorePort`, `DatabasePort`, `FilePort`, `ScannerPort`, `LifecyclePort`, `UpdaterPort`.

화면은 `if (isAndroid)` 대신 **기능 여부**(`capabilities`)로 나눕니다. 새 플랫폼은 어댑터만 추가하면 됩니다.

## 새 콘텐츠 종류 추가
`core`의 항목 종류 → `protocol` 스키마 → `features`의 표시 부품 등록 순서로 추가합니다. 모르는 종류를 받은 구버전은 오류 대신 "업데이트가 필요한 항목"으로 표시합니다.
