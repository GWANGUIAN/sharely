# 배포와 업데이트

서버, 웹앱, 소개 페이지는 `main`에 병합하면 배포됩니다. 설치하는 앱은 **실행 버튼 한 번으로** 빌드부터 공개와 검사까지 끝납니다. 이유는 [결정 0007](../decisions/0007-distribution.md), [0008](../decisions/0008-mac-runner.md), [0009](../decisions/0009-one-step-release.md)에 있습니다.

## 한눈에 보기

| 언제 | 워크플로 | 하는 일 |
|---|---|---|
| PR, `main` | `ci.yml` | 검사. 비밀값을 쓰지 않음 |
| `main` 병합 | `deploy.yml` | relay(바뀌었을 때만) → 웹앱. 각각 확인하고 실패하면 되돌림 |
| `main` 병합(소개 페이지가 바뀌었을 때) | `deploy-landing.yml` | 소개 페이지. 확인하고 실패하면 되돌림. 앱 릴리스는 이 결과를 기다리지 않음 |
| 직접 실행(`main`) | `release.yml` | 버전 계산 → CI와 서버 배포를 기다림 → Android, Windows, macOS 빌드 → 서명 → 공개 → 검사, 틀리면 되돌림 |

- **버전의 기준은 태그입니다.** 워크플로가 빌드하는 곳에서만 `package.json`의 `version`을 바꾸고 커밋하지 않습니다. 세 앱은 모두 그 값을 읽습니다. 저장소에 적힌 값은 직접 만든 빌드에만 쓰이므로 배포할 때 올리지 않습니다.
- 변경 기록은 병합한 PR 제목으로 자동으로 만들어집니다. 공개한 뒤에도 고칠 수 있습니다.

## 배포하기
[Release 워크플로](https://github.com/GWANGUIAN/sharely/actions/workflows/release.yml)에서 `Run workflow`를 누르고 `bump`를 고릅니다. 폰의 브라우저에서도 됩니다. 나머지는 스스로 진행합니다. 명령줄로는 이렇게 합니다.
```bash
gh workflow run release.yml -f bump=minor
```

| `bump` | 언제 | 1.1.0 다음 |
|---|---|---|
| `patch` | 버그만 고침 | 1.1.1 |
| `minor` | 새 기능 | 1.2.0 |
| `major` | 이전 버전과 함께 쓸 수 없는 변경 | 2.0.0 |

| `finish` | 하는 일 |
|---|---|
| `publish`(기본) | 공개하고, 실제로 내려받아 검사하고, 틀리면 되돌림 |
| `draft` | 초안까지만. 설치 방식처럼 위험한 것을 바꿨을 때 먼저 설치해 보고 **그 초안을 열어** 공개함. 새 릴리스를 만들지 않음 |
| `practice` | 빌드와 서명만. 출처 증명과 릴리스를 만들지 않음 |

1. **버전:** 가장 높은 `v*` 태그에서 다음 번호를 계산합니다. 태그는 공개할 때 만들어지므로, 그 전에 실패하면 같은 번호를 다시 씁니다.
2. **대기:** 이 커밋의 CI와 서버 배포가 끝날 때까지 최대 40분 기다립니다. 실패했으면 멈춥니다. 그래서 병합하자마자 눌러도 되고, 앱보다 서버가 먼저 나갑니다.
3. **빌드:** 세 앱에 새 버전을 넣어 만들고, 서명과 파일 안의 버전을 확인합니다.
4. **공개:** 서명, 출처 증명, 초안을 거쳐 공개합니다. 이때부터 설치된 앱이 새 버전을 찾고, 소개 페이지의 [버전과 용량](landing.md#버전과-용량)도 바뀝니다.
5. **검사:** 해시, 출처, 업데이트 서명, 다운로드 주소를 사용자와 같은 길로 확인합니다. GitHub의 "최신" 주소가 몇 분 동안 이전 릴리스를 가리킬 수 있어 최대 15분 다시 확인합니다. 끝까지 틀리면 새 버전을 초안으로 내리고 이전 릴리스를 다시 "latest"로 둡니다.

자동으로 확인하지 **않는** 것은 설치한 앱이 실제로 켜지는지와 이전 버전에서 업데이트되는지입니다. 걱정되면 `draft`를 고릅니다.

올린 태그는 옮기거나 다시 쓰지 않습니다.

## 릴리스 파일

| 파일 | 쓰는 곳 |
|---|---|
| `Sharely-windows.exe` | 내려받기, Windows 업데이트 |
| `Sharely-macos.dmg` | 내려받기 |
| `Sharely-macos.app.tar.gz` | macOS 업데이트 |
| `Sharely-android.apk` | 내려받기, Android 업데이트 |
| `latest.json` | Windows와 macOS 앱이 읽는 최신 버전, 주소, 서명 |
| `SHA256SUMS` | 파일 해시 |

`app.sharely.stream/download/windows|macos|android`가 최신 릴리스의 같은 이름으로 연결되므로 **이름을 바꾸지 않습니다.** 목록은 `scripts/release-files.mjs`에 있고, 다른 파일이 섞이거나 빠지면 릴리스를 만들지 않습니다. 모든 파일에는 이 저장소의 워크플로가 만들었다는 출처 증명이 붙습니다.
```bash
gh attestation verify Sharely-macos.dmg --repo GWANGUIAN/sharely
```

## 앱 업데이트

| 앱 | 방법 |
|---|---|
| Windows, macOS | 켤 때와 6시간마다 확인. 사용자가 누르면 받아서 확인하고 다시 켜짐 |
| Android | GitHub의 최신 릴리스를 확인하고 APK를 내려받게 함. 설치는 사용자가 함 |
| 아이폰 웹앱 | 새로 열면 새 버전 |

- 파일을 주고받는 중에는 설치하지 않고 끝날 때까지 기다립니다.
- Tauri 업데이트 서명이 맞아야 설치합니다. 서명에는 버전도 들어 있어, 예전 파일을 새 버전이라고 속여도 거부합니다.
- 서명하는 키는 GitHub의 `release` 작업에만 있습니다. MacBook에는 넘기지 않습니다. 앱에 든 공개키와 맞지 않으면 릴리스를 만들기 전에 멈춥니다.
- macOS에서는 이전 버전이 새 버전에 키체인의 키를 넘깁니다([키 보관](security.md#키-보관)).
- **최소 지원 버전:** 서버가 프로토콜의 `minimumVersion`보다 낮은 앱을 `UPGRADE_REQUIRED`로 거부하고, 앱은 업데이트하라고 안내합니다. 오래된 앱을 막아야 할 때 [프로토콜](protocol.md)의 값을 올립니다. 새 앱을 **먼저** 공개합니다.

## 맥북 러너
평소에는 GitHub의 맥에서 빌드하므로 **필요 없습니다.** GitHub의 맥이 부족해 macOS 작업이 실패할 때만 씁니다. 켜면 배포의 macOS 작업 하나만 MacBook의 표준 계정 `ci-runner`에서 실행합니다. 처음 한 번 준비할 것은 [M-20](../manual-tasks.md#m-20-맥북-배포-러너)에 있습니다.

1. 전원을 연결하고 최신 `main`에서 켠 뒤, 실패한 작업만 다시 실행하거나 새로 배포합니다. 관리자 암호를 묻습니다.
```bash
pnpm mac-runner
```
2. 작업이 끝날 때까지 덮개를 닫지 않습니다. 하나를 마치면 스스로 꺼집니다. 그만두려면 `Ctrl+C`를 누릅니다.
3. 켜진 동안에는 외부 PR의 실행을 승인하지 않고, tether-cat의 러너를 함께 켜지 않습니다.

- 켜면 저장소 변수 `MAC_RUNNER`가 생기고 끄면 지워집니다. 변수가 없으면 GitHub의 맥에서 실행됩니다.
- 배포가 아닌 작업이 들어오면 첫 단계 전에 계정의 프로세스를 모두 끝냅니다.
- `pnpm check`가 워크플로 규칙(`scripts/workflow-rules.mjs`)을 확인합니다. PR에서 시작하는 워크플로가 맥북이나 비밀값을 쓰면 실패합니다.
- 러너와 소스는 끝나면 지웁니다. Rust와 pnpm 캐시는 `ci-runner`의 홈에 남습니다.

## 비밀값
모두 GitHub의 `production` 환경에 있고, `main` 브랜치와 `v*` 태그에서만 쓸 수 있습니다. 이제 태그로 시작하는 워크플로가 없으므로 `v*`는 지워도 됩니다.

| 이름 | 쓰는 작업 | 만드는 방법 |
|---|---|---|
| `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | `release` | [M-13](../manual-tasks.md#m-13-업데이트-서명키) |
| `APPLE_CERTIFICATE`(`.p12`의 base64), `APPLE_CERTIFICATE_PASSWORD` | `macos` | [M-18](../manual-tasks.md#m-18-macos-서명-인증서) |
| `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` | `android` | [M-10](../manual-tasks.md#m-10-android-배포-서명키) |
| `GOOGLE_SERVICES_JSON` | `android` | [직접 할 작업](../manual-tasks.md)의 Firebase 항목 |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | `deploy.yml`, `deploy-landing.yml` | [M-06](../manual-tasks.md#m-06-cloudflare-api-토큰) |

`verify` 작업이 빠진 비밀값의 이름을 먼저 알려 줍니다.

**Cloudflare 토큰을 짧은 수명의 인증으로 바꾸기:** 2026-12-31에 확인했습니다. wrangler는 GitHub의 OIDC를 [직접 지원하지 않습니다](https://github.com/cloudflare/workers-sdk/discussions/11434). 중간에서 토큰을 바꿔 주는 서비스를 따로 운영하면 되지만, 그 서비스가 더 강한 토큰을 갖게 되어 얻는 것이 없습니다. 그래서 권한과 영역을 제한한 토큰을 `production` 환경에만 둡니다. 공식 지원이 생기면 바꿉니다.

## 유료 인증서가 생기면
- **Apple:** 저장소 변수 `APPLE_SIGNING_IDENTITY`에 인증서 이름을 넣고, `APPLE_CERTIFICATE`를 새 인증서로 바꿉니다. 공증은 Tauri가 읽는 `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID`를 `release.yml`의 빌드 단계에 추가합니다. 같은 파일의 `REQUIREMENT`도 새 인증서에 맞게 고칩니다. 앱의 신원이 바뀌므로 사용자는 손쉬운 사용 권한과 키체인을 한 번 다시 허용해야 합니다.
- **Windows:** 저장소 변수 `WINDOWS_SIGN_COMMAND`에 파일 하나를 서명하는 명령을 넣습니다. `%1` 자리에 파일이 들어갑니다. 필요한 비밀값은 빌드 단계에 추가합니다.

둘 다 실제 인증서로 시험하지 않았습니다.

## 되돌리기

| 문제가 생긴 곳 | 할 일 |
|---|---|
| 공개한 앱 | 앱은 더 높은 버전만 받습니다. 먼저 릴리스를 **초안으로 되돌리거나** 이전 릴리스를 "latest"로 지정해 더 퍼지지 않게 하고, 고친 뒤 끝자리를 올려 새로 배포합니다 |
| 검사에서 틀린 앱 | 워크플로가 스스로 되돌립니다. 원인을 고친 뒤 새로 배포합니다. 되돌린 초안은 지워도 됩니다 |
| 공개 전 초안 | 초안을 지웁니다. 태그가 아직 없으므로 다음 배포가 같은 번호를 씁니다 |
| 중계 서버 | [이전 버전으로 되돌립니다](relay.md#배포-순서). D1 변경은 되돌리지 않습니다 |
| 웹앱 | [이전 버전으로 되돌립니다](web.md) |

이미 업데이트한 사람을 이전 버전으로 돌리려면 이전 코드를 **더 높은 버전 번호**로 배포합니다.

## 문제가 생겼을 때

| 상황 | 할 일 |
|---|---|
| 네트워크처럼 일시적인 이유로 실패 | 실패한 작업만 다시 실행. 몇 번이든 됨 |
| `… is public already` | 그 버전의 릴리스를 화면에서 직접 만든 것. 파일이 없으면 다운로드가 모두 막히므로 바로 초안으로 되돌리고 실패한 작업만 다시 실행 |
| macOS 작업이 시작되지 않고 계속 기다림 | 러너를 강제로 닫아 `MAC_RUNNER`가 남은 것. 러너를 다시 켰다 끄거나 `gh variable delete MAC_RUNNER` |
| `The job was not acquired by Runner` | GitHub의 맥이 부족한 것. 맥북 러너를 켜고 실패한 작업만 다시 실행 |
| `"check" ended with …`, `"deploy" ended with …` | `main`의 CI나 서버 배포가 실패한 것. 고친 뒤 새로 배포 |
| `Installed apps would refuse …` | 등록한 업데이트 키가 `tauri.conf.json`의 `pubkey`와 짝이 아님. 키를 새로 만들지 말고 백업한 것을 등록 |
| 업데이트 뒤 macOS가 키체인 암호를 물음 | 직접 교체했거나 키를 넘기지 못한 경우. `항상 허용`을 누르면 다음부터 묻지 않음 |
