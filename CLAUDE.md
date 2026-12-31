# Sharely 작업 규칙

모든 세션이 따르는 공통 규칙입니다. 시작할 때 이 파일, [docs/README.md](docs/README.md), 해당 [세션 문서](docs/sessions/README.md)를 읽습니다.

## 제품 한 줄 요약
여러 기기 사이에서 클립보드와 파일을 네트워크에 관계없이 공유한다. 계정 없이 등록키로 시작하고, 내용은 종단간 암호화한다.

## 도메인과 식별자
- `sharely.stream` 랜딩 / `app.sharely.stream` 아이폰 웹앱 / `relay.sharely.stream` 중계 서버
- 철자는 항상 **sharely**. Android `stream.sharely.app`(Kotlin 코드의 패키지는 `app.sharely.android`), 데스크톱 `app.sharely.desktop`, 패키지 `@sharely/*`

## 구조 규칙
- 의존 방향: `apps → features → client, ui → core, protocol, crypto`. 거꾸로 가져오지 않는다.
- `core`, `protocol`, `crypto`는 DOM, Node, Tauri, Capacitor를 모른다.
- OS 기능은 `@sharely/platform` 인터페이스로만 쓰고, 구현은 각 앱에 둔다.
- 외부에서 들어온 데이터(네트워크, 저장소, 네이티브 브리지, QR)는 경계에서 스키마로 검증한다.
- 자세한 내용: [패키지](docs/architecture/packages.md), [코드 품질](docs/architecture/code-quality.md)

## 코드 규칙
- TypeScript strict. `any`, 이유 없는 `as`, 빈 `catch` 금지. 실패는 타입이 있는 오류로 다룬다.
- 화면 문구는 전부 `@sharely/i18n`(ko, en)에 둔다. 색과 간격은 토큰만 쓴다.
- 앱의 글꼴은 제목까지 모두 IBM Plex Sans / KR이다. 로고는 글자로 쓰지 않고 `Logo` 컴포넌트를 쓴다. 글꼴은 CDN이 아니라 직접 제공한다.
- 고정 시간 대기로 상태를 추측하지 않는다. 이벤트나 변경 번호를 확인한다.
- 로직 변경에는 테스트를 함께 넣는다. 버그 수정은 재현 테스트부터 쓴다.

## 명령어
| 명령 | 하는 일 |
|---|---|
| `pnpm install` | 의존성 설치 |
| `pnpm check` | 전체 검사(형식, 린트, 의존 규칙, 타입, 테스트, 빌드). PR 전에 통과해야 한다 |
| `pnpm check --affected` | 타입, 테스트, 빌드를 `main`과 달라진 패키지만 실행. CI가 PR에서 쓴다 |
| `pnpm fix` | 형식과 자동으로 고칠 수 있는 린트 수정 |
| `pnpm --filter @sharely/core test` | 패키지 하나만 테스트 |
| `pnpm admin key create --memo "…"` | 등록키 발급. `list`, `revoke`, `usage`도 있음. [중계 서버 관리](docs/architecture/relay.md#관리) |
| `pnpm device create --as pc` | 명령줄 가상 기기. `invite`, `join`, `send`, `listen` 등도 있음. [사용법](docs/architecture/client.md#명령줄-가상-기기) |
| `pnpm --filter @sharely/desktop dev` | Windows, macOS 앱 개발 실행. 운영 서버에는 연결되지 않음 |
| `pnpm --filter @sharely/desktop installer` | Windows 설치 파일이나 macOS DMG(실행한 OS의 것). `apps/desktop/src-tauri/target/installer/`에 생김 |
| `pnpm --filter @sharely/android apk` | 서명한 Android APK. 서명키 비밀번호를 물어봄. `JAVA_HOME` 필요 |
| `gh workflow run release.yml -f bump=minor` | 앱 배포. 빌드, 서명, 공개, 검사까지 자동이라 **사용자가 말할 때만** 실행. `patch`, `major`도 있음. [배포하기](docs/architecture/release.md#배포하기) |
| `pnpm mac-runner` | GitHub의 맥이 부족할 때 이 맥을 배포의 macOS 작업 하나만 처리하는 러너로 켬. 관리자 암호가 필요해 사용자가 직접 실행. [배포와 업데이트](docs/architecture/release.md#맥북-러너) |
| `node scripts/check-release.mjs 1.2.3` | 공개한 릴리스의 파일, 서명, 출처, 다운로드 주소 확인 |
| `pnpm --filter @sharely/web dev` | 아이폰 웹앱을 이 컴퓨터에 띄움. 배포는 `release`. [아이폰 웹앱](docs/architecture/web.md) |
| `pnpm --filter @sharely/landing dev` | 소개 페이지 개발 실행. 배포는 `release`. [소개 페이지](docs/architecture/landing.md) |
| `pnpm --filter @sharely/brand icons` | 로고 SVG에서 모든 아이콘을 다시 만듦 |

- 여러 패키지가 쓰는 외부 라이브러리 버전은 `pnpm-workspace.yaml`의 catalog에 적고 `"catalog:"`로 가져온다.
- 새 패키지는 `scripts/dependency-rules.mjs`와 [의존 규칙 표](docs/architecture/packages.md#의존-규칙)에 함께 추가한다.

## 보안 규칙
- 공개 저장소다. 비밀값, 개인 이메일, 실제 클립보드 내용을 커밋하거나 로그에 남기지 않는다.
- 평문, 키, 등록키, 연결 코드는 서버 로그와 오류 메시지에 넣지 않는다.
- 비밀값은 사용자가 `gh secret set`, `wrangler secret put` 입력창에 직접 넣는다. 대화에 붙여 넣게 하지 않는다.
- 암호 방식 변경은 [보안 설계](docs/architecture/security.md)와 결정 문서를 먼저 고친다.

## 도구
- Cloudflare는 **`default` 프로필**만 쓴다. 이 PC에는 다른 프로필도 있으므로 배포 전에 `wrangler auth list`와 `wrangler whoami`로 확인한다.
- Cloudflare 대시보드는 내장 브라우저에서 오류가 나므로 사용자의 Chrome에서 연다. Firebase는 내장 브라우저로 가능하다.
- Android 테스트 기기: Galaxy S20+ (SM-G986N, Android 13). `adb devices`로 확인한다.
- macOS 작업은 MacBook에서 한다.
- 라이브러리와 플랫폼 제한은 기억에 의존하지 말고 공식 문서로 확인한다.

## Git
- 세션마다 `main`에서 새 브랜치, PR 하나. 병합은 사용자가 한다.
- 커밋은 Conventional Commits. 커밋 이메일은 GitHub noreply 주소를 쓴다(개인 이메일이 든 푸시는 GitHub가 거부한다). [설정 방법](docs/manual-tasks.md#m-01-커밋-이메일-설정)

## 세션을 끝낼 때
1. 완료 기준을 하나씩 실제로 확인하고, 못 한 것은 못 했다고 적는다.
2. 계획과 달라진 점을 관련 문서와 다음 세션 문서에 반영한다. 프롬프트를 고치면 [프롬프트 모음](docs/sessions/prompts.md)도 함께 고친다.
3. 세션 문서의 "세션 결과"와 [진행표](docs/README.md#진행표)를 갱신한다.
4. PR을 열고 사용자가 할 일을 알려 준다.
