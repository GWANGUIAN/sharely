# 직접 할 작업

로그인, 결제, 비밀값 입력처럼 사용자가 관여해야 하는 작업입니다. 대부분은 Claude에게 "M-05 진행해 줘"라고 하면 화면 이동과 설정까지 진행하고, 필요한 순간에 넘겨받습니다.

## 역할 구분
| Claude | 사용자 |
|---|---|
| 페이지 열기, 메뉴 이동, 설정값 채우기 | 로그인, 2단계 인증 |
| 만들기/등록 버튼을 누르기 전에 내용 확인 요청 | 확인 답변 |
| 파이프라인과 설정 파일 작성, 결과 확인 | **비밀번호, 토큰, 키 값 입력** |
| | 결제 정보 입력과 약관 동의 |

**비밀값은 대화창에 붙여 넣지 마세요.** 아래 명령을 실행하면 나오는 입력창에 직접 붙여 넣습니다. 화면에 값이 보이지 않고 명령 기록에도 남지 않습니다.

```powershell
gh secret set 이름 --env production
```

**브라우저:** Cloudflare 대시보드는 내장 브라우저에서 오류가 나므로 **사용자의 Chrome**(Claude 확장 프로그램 연결)에서 진행합니다. Firebase는 내장 브라우저로 진행합니다. 가능한 작업은 대시보드보다 CLI를 먼저 씁니다.

메뉴 이름은 2026-12-30 공식 문서 기준이며 바뀔 수 있습니다.

## 일정
| ID | 작업 | 필요한 시점 | 상태 |
|---|---|---|---|
| [M-01](#m-01-커밋-이메일-설정) | 커밋 이메일 설정 | S01 전 | ☑ |
| [M-02](#m-02-windows-개발-도구) | Windows 개발 도구 | S02, S05 전 | ☑ |
| [M-03](#m-03-이미지-생성) | 이미지 생성 | S10 전(앱용), S17 전(랜딩용) | ☑ (L-01, L-02는 2배 확대본으로 교체, S17 전) |
| [M-04](#m-04-cloudflare-cli-확인) | Cloudflare CLI 확인 | S08 전 | ☑ |
| [M-05](#m-05-r2-켜기) | R2 켜기 | S08 전 | ☑ |
| [M-06](#m-06-cloudflare-api-토큰) | Cloudflare API 토큰 | S08 중 | ☑ (값 등록됨. 권한은 첫 자동 배포에서 확인) |
| [M-07](#m-07-테스트용-iphone) | 테스트용 iPhone | S18 전 | ☐ |
| [M-08](#m-08-android-폰-연결) | Android 폰 연결 | S06, S14 전 | ☑ (S14 때 다시 연결) |
| [M-09](#m-09-firebase와-fcm) | Firebase와 FCM | S13 전 | ☐ (등록 끝, 8번 남음) |
| [M-10](#m-10-android-배포-서명키) | Android 배포 서명키 | S14 전 | ☐ (만들기와 GitHub 등록 끝, 백업 확인 필요) |
| [M-11](#m-11-구글-android-개발자-등록) | 구글 Android 개발자 등록 | S16 전 | ☑ |
| [M-12](#m-12-맥북-준비) | 맥북 준비 | S12 전 | ☐ |
| [M-13](#m-13-업데이트-서명키) | 업데이트 서명키 | S16 전 | ☐ (만들기 끝, 비밀번호 등록과 백업 확인 필요) |
| [M-14](#m-14-web-push-키와-서버-비밀값) | Web Push 키와 서버 비밀값 | S08, S13 중 | ☐ (등록 끝, 백업 확인 필요) |
| [M-15](#m-15-github-환경과-보호-규칙) | GitHub 환경과 보호 규칙 | S02 후 | ☑ |
| [M-16](#m-16-예전-google-인증-정보-정리) | 예전 Google 인증 정보 정리 | 언제든 | ☐ |
| [M-17](#m-17-맥북의-xcode) | 맥북의 Xcode | S06b 전 | ☑ |
| [M-18](#m-18-macos-서명-인증서) | macOS 서명 인증서 | S12 중, S16 전 | ☐ (만들기 완료, GitHub 등록 남음) |
| [M-19](#m-19-windows-앱-직접-확인) | Windows 앱 직접 확인 | S16 전 | ☐ |
| [M-20](#m-20-맥북-배포-러너) | 맥북 배포 러너 | S16 중, GitHub의 맥이 부족할 때 | ☐ (`ci-runner` 계정은 있음) |
| [M-21](#m-21-macos-앱-직접-확인) | macOS 앱 직접 확인 | S16 전 | ☐ |
| [M-22](#m-22-android-앱-직접-확인) | Android 앱 직접 확인 | S18 전 | ☐ |
| [M-23](#m-23-iphone-직접-확인) | iPhone 직접 확인 | S17 전 | ☐ |
| [M-24](#m-24-맥북에서-붙여넣기-미리보기-확인) | 맥북에서 붙여넣기 미리보기 확인 | S19 병합 전 | ☑ |

---

## M-01 커밋 이메일 설정
GitHub 계정에 "개인 이메일이 든 푸시 차단"이 켜져 있어 개인 이메일로 만든 커밋은 푸시가 거부됩니다. 이 저장소에서만 noreply 주소를 쓰도록 설정합니다.

```powershell
git config --local user.email "$(gh api user --jq '"\(.id)+\(.login)@users.noreply.github.com"')"
```

**확인:** `git config user.email` 결과가 `@users.noreply.github.com`으로 끝나면 됩니다. MacBook에서도 한 번 실행합니다.

## M-02 Windows 개발 도구
2026-12-31 확인 결과: Node 24와 pnpm 있음, Android Studio와 SDK 있음, Rust 1.101 설치 및 빌드 확인, Visual Studio Build Tools 2022의 C++ 도구와 Windows SDK 있음, Android Studio 2026.2.3(`C:\Program Files\Android\Android Studio1`), `wrangler`는 전역 설치 없음(S08에서 `apps/relay`에 설치), Java는 PATH에 없음(Android Studio에 포함된 것을 사용).

1. Rust 설치([안내](https://v2.tauri.app/start/prerequisites/)):
```powershell
winget install --id Rustlang.Rustup
```
2. Visual Studio Installer에서 **C++를 사용한 데스크톱 개발**이 선택되어 있는지 확인합니다.
3. Android Studio를 업데이트합니다. Capacitor 9는 **2026.1.4 이상**과 Node 24 이상을 요구합니다.

**확인:** 새 터미널에서 `rustc --version`이 나오면 됩니다. Claude가 설치를 대신하려면 먼저 허락을 구합니다.

## M-03 이미지 생성
[이미지 목록](assets/image-prompts.md#2-생성할-이미지)의 `A-01`부터 순서대로 프롬프트를 그대로 복사해 만들고, `packages/brand/generated/`에 저장한 뒤 체크합니다. 로고와 아이콘(B-*)은 생성하지 않습니다. 연결된 이미지 도구가 있으면 Claude에게 맡길 수 있습니다.

## M-04 Cloudflare CLI 확인
이 PC에는 `default`와 `kano` 두 프로필이 있습니다. Sharely는 **`default`만** 씁니다.

```powershell
pnpm dlx wrangler@4.177.0 auth list
```
```powershell
pnpm dlx wrangler@4.177.0 whoami
```

`sharely.stream`이 있는 계정이 나오면 됩니다. 이 폴더가 `kano`에 묶여 있거나 다른 계정이 나오면 Claude에게 알려 주세요. 지금은 `pnpm --filter @sharely/relay remote <명령>`을 씁니다. `default` 프로필과 `sharely.stream`이 있는 계정만 씁니다.

## M-05 R2 켜기
**사용자가 직접** 합니다. 무료 사용량이 포함되어 있지만 구독 결제 화면을 거칩니다.

1. [R2 페이지](https://dash.cloudflare.com/?to=/:account/r2/overview)를 엽니다. 메뉴는 Storage & databases → R2 → Overview입니다.
2. 안내에 따라 구독 추가를 마칩니다.

이 계정의 다른 프로젝트 버킷도 같은 무료 용량을 씁니다. 무료 범위는 월 저장 10GB, 쓰기 100만, 읽기 1,000만이고 넘으면 요금이 청구됩니다. 서버에서 총량을 8GB로 제한할 예정입니다. 대시보드에서 사용량 알림도 켜 두는 것을 권합니다.

**확인:** R2 페이지에 버킷 만들기 버튼이 보입니다. 버킷은 Claude가 CLI로 만듭니다.

## M-06 Cloudflare API 토큰
GitHub Actions가 배포할 때 씁니다.

1. [API 토큰 페이지](https://dash.cloudflare.com/?to=/:account/api-tokens)를 엽니다.
2. **Create Token** → 템플릿 **Edit Cloudflare Workers**를 고릅니다.
3. 이름은 `sharely-github-actions`, 계정은 해당 계정 하나, 영역은 `sharely.stream` 하나로 제한합니다.
4. 권한을 아래처럼 맞추고 나머지는 뺍니다.

| 범위 | 권한 | 이유 |
|---|---|---|
| Account | Workers Scripts: Edit | 배포와 되돌리기 |
| Account | D1: Edit | D1 변경 적용 |
| Zone(`sharely.stream`) | Workers Routes: Edit | `relay.sharely.stream` 연결 |

R2 권한은 필요 없습니다. 묶인 버킷은 Worker 권한으로 배포됩니다.

5. 요약을 확인하고 만듭니다. **값은 한 번만 보입니다.**
6. 터미널에서 실행하고 값을 붙여 넣습니다.
```powershell
gh secret set CLOUDFLARE_API_TOKEN --env production
```
7. 계정 ID도 등록합니다. 대시보드에서 `Ctrl+K` → `Copy account ID`로 복사할 수 있습니다.
```powershell
gh secret set CLOUDFLARE_ACCOUNT_ID --env production
```

1~4는 Claude가 진행하고, 5에서 확인을 받은 뒤, 값 복사와 6~7은 사용자가 합니다. 먼저 [M-15](#m-15-github-환경과-보호-규칙)의 `production` 환경이 있어야 합니다.

**도메인 연결:** 별도 작업이 없습니다. 배포 설정에 적으면 DNS와 인증서가 자동으로 만들어집니다. 단, `sharely.stream`, `app`, `relay`에 기존 CNAME 레코드가 있으면 실패하므로 S08에서 먼저 확인합니다.

**확인:** Actions의 배포 작업이 성공합니다.

## M-07 테스트용 iPhone
iOS 16.4 이상인 실제 iPhone이 필요합니다. 가진 기기가 없어 S15는 시뮬레이터로 진행했습니다. 지인에게 빌려 [M-23](#m-23-iphone-직접-확인)을 확인해 주세요. 하루 뒤에 한 번 더 봐야 하므로 이틀 이상 빌리는 것이 좋습니다. 카메라 QR, 잠금 화면 알림, 오래 닫아 둔 뒤의 연결은 시뮬레이터로 확인할 수 없습니다. 시뮬레이터로 되는 것은 [M-17](#m-17-맥북의-xcode)과 S06b에서 먼저 확인합니다.

## M-08 Android 폰 연결
S20+는 2026-12-30에 연결된 것을 확인했습니다. 다시 연결할 때:

1. 설정 → 개발자 옵션 → **USB 디버깅** 켜기
2. 케이블 연결 → 폰에서 **USB 디버깅 허용**
```powershell
adb devices
```

**확인:** 기기 옆에 `device`가 나옵니다. `unauthorized`면 폰 화면의 허용 창을 확인합니다. 테스트 중에는 화면에 개인 알림이 보이지 않게 방해 금지를 켜 두면 좋습니다.

## M-09 Firebase와 FCM
**진행 상태(2026-12-31):** 프로젝트 `sharely-5943f`, Android 앱, `google-services.json`, preview와 운영의 `FCM_SERVICE_ACCOUNT` 등록까지 끝났습니다. `GOOGLE_SERVICES_JSON`은 새 패키지 이름의 파일로 등록했습니다. 남은 것은 8번입니다.

1. [Firebase 콘솔](https://console.firebase.google.com/)에 로그인합니다.
2. 프로젝트를 만듭니다. 이름은 `Sharely`, Google Analytics는 **끕니다**.
3. Android 앱 추가 → 패키지 이름 `stream.sharely.app`, 별칭 `Sharely`. 패키지 이름은 나중에 바꿀 수 없습니다. 처음에 만든 `app.sharely.android` 앱은 더 쓰지 않습니다([이유](#m-11-구글-android-개발자-등록)).
4. `google-services.json`을 받아 `apps/android/android/app/`에 둡니다. 커밋되지 않도록 제외되어 있습니다.
5. [서비스 계정 페이지](https://console.firebase.google.com/project/_/settings/serviceaccounts/adminsdk) → **Generate New Private Key** → **Generate Key**. 받은 JSON은 이 프로젝트의 관리 권한이 있으므로 저장소 밖에 둡니다.
6. relay에 등록합니다. 파일 위치는 실제 경로로, `<환경>`은 `preview`나 `production`으로 바꿉니다. 환경을 빼면 어디에도 쓰지 않는 로컬용 이름에 등록하려 합니다.
```powershell
Get-Content "$HOME\.sharely\fcm-service-account.json" -Raw | pnpm --filter @sharely/relay remote secret put FCM_SERVICE_ACCOUNT --env <환경>
```
7. CI용으로 `google-services.json`도 등록합니다.
```powershell
Get-Content apps\android\android\app\google-services.json -Raw | gh secret set GOOGLE_SERVICES_JSON --env production
```
8. 등록이 끝나면 5번 JSON을 비밀번호 관리자에 보관하고 폴더에서는 지웁니다.

2~4는 Claude가 진행합니다. 5의 키 생성과 6은 사용자가 합니다.

**확인:** S13에서 테스트 푸시가 폰에 도착합니다. 등록된 이름은 `pnpm --filter @sharely/relay remote secret list --env <환경>`으로 봅니다.

## M-10 Android 배포 서명키
**이 키를 잃으면 기존 사용자에게 업데이트를 줄 수 없습니다.** 반드시 두 곳 이상에 백업하세요.

```powershell
New-Item -ItemType Directory -Force "$HOME\.sharely"
```
```powershell
& "$env:ProgramFiles\Android\Android Studio1\jbr\bin\keytool.exe" -genkeypair -v -keystore "$HOME\.sharely\sharely-release.jks" -alias sharely -keyalg RSA -keysize 4096 -validity 10000
```

비밀번호는 입력창에 직접 넣습니다. 이름과 조직 정보는 앱 서명에 공개로 남으므로 개인 정보 대신 `Sharely`를 씁니다.

GitHub의 `production` 환경에 등록합니다.
```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\.sharely\sharely-release.jks")) | gh secret set ANDROID_KEYSTORE_BASE64 --env production
```
```powershell
"sharely" | gh secret set ANDROID_KEY_ALIAS --env production
```
비밀번호는 키가 열리는지 먼저 확인하고 등록합니다. 세 줄을 순서대로 실행합니다. 둘째 줄에서 `sharely`가 있는 목록이 나와야 셋째 줄로 갑니다. 키와 파일의 비밀번호가 같으므로 두 이름에 같은 값을 넣습니다.
```powershell
$env:KEY_PASSWORD = [Net.NetworkCredential]::new("", (Read-Host "Password" -AsSecureString)).Password
```
```powershell
& "$env:ProgramFiles\Android\Android Studio1\jbr\bin\keytool.exe" -list -keystore "$HOME\.sharely\sharely-release.jks" -storepass:env KEY_PASSWORD
```
```powershell
"ANDROID_KEYSTORE_PASSWORD", "ANDROID_KEY_PASSWORD" | ForEach-Object { $env:KEY_PASSWORD | gh secret set $_ --env production }; Remove-Item Env:KEY_PASSWORD
```

**기존 앱 사용자:** 새 앱은 패키지 이름이 달라 예전 앱 옆에 따로 설치됩니다. 헷갈리지 않게 예전 앱은 삭제하도록 안내합니다.

**확인:** 키 파일과 비밀번호가 비밀번호 관리자와 별도 저장 장치에 있습니다.

## M-11 구글 Android 개발자 등록
2027년부터 직접 설치하는 APK에도 개발자 확인이 확대될 예정입니다. 미리 등록해 두면 지인이 복잡한 설치 절차를 거치지 않아도 됩니다.

**진행 상태(2026-12-31):** 제한된 배포 계정을 만들고 `stream.sharely.app`과 서명 지문을 등록했습니다. 콘솔에 "등록됨"으로 나옵니다. APK는 요구하지 않았습니다. 남은 것은 받는 사람의 기기 초대입니다.

제한된 배포 계정은 **Android에서 한 번도 쓰인 적 없는 이름**만 받습니다. `app.sharely.android`는 예전 앱이 이미 쓴 이름이라 거부되어 `stream.sharely.app`으로 바꿨습니다.

1. [Android Developer Console](https://android.google.com/developerconsole)에서 가입합니다. 2단계 인증을 켠 Google 계정, 이름과 주소가 있는 Google 결제 프로필, 연락용 이메일이 필요합니다.
2. **Limited distribution**(무료, 최대 50대, 신분증 없음)을 고릅니다. 받는 사람은 초대를 수락해야 합니다.
3. 패키지 `stream.sharely.app`과 [M-10](#m-10-android-배포-서명키) 키의 SHA-256 지문을 등록합니다.
   `bb3f63207df710826a09c4abb4b804a2bb5e8336272209b00497ed9d56ca1755`
4. 콘솔이 APK를 요구하면, 화면에 나온 **확인용 글과 파일 이름**을 Claude에게 알려 줍니다. Claude가 앱의 `assets` 폴더에 넣습니다.
5. APK를 만들어 올립니다. 비밀번호는 직접 입력합니다. `apps/android/android/app/build/outputs/apk/release/app-release.apk`에 생깁니다.
```powershell
$env:JAVA_HOME = "$env:ProgramFiles\Android\Android Studio1\jbr"; pnpm --filter @sharely/android apk
```

가입과 약관 동의는 사용자가, APK 준비와 화면 안내는 Claude가 합니다. 50대가 넘을 것 같으면 $25 전체 배포 계정으로 올릴 수 있지만 반대로는 내려갈 수 없습니다.

**확인:** 콘솔에 패키지가 등록됨으로 표시됩니다. 2026-12-31에 확인한 [공식 안내](https://developer.android.com/developer-verification/guides)에는 한국 날짜가 없고 2027년 전 세계 확대라고만 되어 있어, 이때 다시 확인합니다.

## M-12 맥북 준비
S12는 맥북에서 Claude Code를 열어 진행합니다.

```bash
xcode-select --install
```
```bash
curl --proto '=https' --tlsv1.2 https://sh.rustup.rs -sSf | sh
```
1. [Node.js](https://nodejs.org/) 24를 설치합니다(CI와 같은 버전). 25는 `vitest`가 지원하지 않아 `pnpm install`이 실패합니다. 브라우저 시험에는 `pnpm --filter @sharely/crypto exec playwright install webkit`도 필요합니다.
2. `gh auth login` 후 저장소를 받고 [M-01](#m-01-커밋-이메일-설정)을 실행합니다.
3. S12 중 시스템 설정 → 개인정보 보호 및 보안 → **손쉬운 사용**에서 Sharely를 켭니다. 이 권한은 사용자가 직접 켭니다.
4. 예전 Sharely가 설치되어 있으면 먼저 제거합니다.

**유료 Apple 계정은 쓰지 않습니다.** 나중에 가입하면 추가할 값: `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_API_ISSUER`, `APPLE_API_KEY`와 키 파일. [Tauri 안내](https://v2.tauri.app/distribute/sign/macos/)

## M-13 업데이트 서명키
PC 앱의 자동 업데이트가 진짜인지 확인하는 키입니다. **잃으면 설치된 앱을 자동으로 업데이트할 수 없습니다.**

```powershell
pnpm --filter @sharely/desktop tauri signer generate -w "$HOME\.sharely\updater.key"
```
```powershell
Get-Content "$HOME\.sharely\updater.key" -Raw | gh secret set TAURI_SIGNING_PRIVATE_KEY --env production
```
```powershell
gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD --env production
```

맥에서는 아래 순서로 합니다. 첫 명령은 새 비밀번호를 묻습니다. **이미 만든 키가 있으면 다시 만들지 않습니다.**

```bash
mkdir -p -m 700 ~/.sharely && pnpm --filter @sharely/desktop tauri signer generate -w ~/.sharely/updater.key
```
```bash
gh secret set TAURI_SIGNING_PRIVATE_KEY --env production < ~/.sharely/updater.key
```
```bash
gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD --env production
```

공개키(`updater.key.pub`)는 비밀이 아니며 Claude가 앱 설정에 넣습니다. 개인키와 비밀번호는 M-10과 같은 방식으로 백업합니다.

## M-14 Web Push 키와 서버 비밀값
외부 가입이 필요 없습니다. S08과 S13에서 Claude가 값을 **화면에 출력하지 않고** 만들어 등록하는 스크립트를 준비하고, 사용자가 실행합니다.

| 이름 | 용도 | 시점 |
|---|---|---|
| `REGISTRATION_KEY_PEPPER` | 등록키 해시 | S08 |
| `SESSION_SIGNING_KEY` | 접속 토큰 서명 | S08 |
| `VAPID_PRIVATE_KEY` | Web Push 서명 | S13 |

VAPID 키가 바뀌면 모든 아이폰에서 알림을 다시 켜야 하고, `REGISTRATION_KEY_PEPPER`가 바뀌면 쓰지 않은 등록키가 무효가 됩니다.

아래 명령은 **없는 값만** 만들고 있는 값은 그대로 둡니다.
```powershell
pnpm --filter @sharely/relay secrets production
```
일부러 새 값으로 바꾸려면 `pnpm --filter @sharely/relay remote secret delete <이름> --env <환경>`으로 지운 뒤 다시 실행합니다.

**세 값 모두 preview와 운영에 등록했습니다(2026-12-31).** `REGISTRATION_KEY_PEPPER`는 이 PC의 `~/.sharely/relay-production.pepper`에도 있고 등록키를 발급할 때 씁니다. Cloudflare에서는 다시 볼 수 없으므로 **이 파일을 비밀번호 관리자에 백업**해 주세요.

## M-15 GitHub 환경과 보호 규칙
2026-12-30에 적용했습니다. 관리자도 예외가 아니므로 `main`은 PR과 CI를 거쳐야만 바뀝니다.

1. [환경 설정](https://github.com/GWANGUIAN/sharely/settings/environments): `production`은 `main` 브랜치와 `v*` 태그에서만 쓸 수 있습니다. 배포는 저장소에 쓸 수 있는 사람이 `main`에서 직접 실행하는 것으로 승인하므로, 환경에 승인자를 따로 두지 않습니다.
2. [규칙 설정](https://github.com/GWANGUIAN/sharely/settings/rules): `main`에 PR 필수(승인 0명), CI 통과 필수(검사 이름 `check`), 강제 푸시와 삭제 금지를 켰습니다. CI 작업 이름을 바꾸면 규칙의 검사 이름도 함께 바꿔야 병합할 수 있습니다.

바꿀 때는 Claude가 `gh`로 설정할 수 있으며, 적용 전에 내용을 확인받습니다.

## M-16 예전 Google 인증 정보 정리
이전 앱이 쓰던 Google Drive 로그인 정보는 새 버전에서 쓰지 않습니다. [Google Cloud 사용자 인증 정보](https://console.cloud.google.com/apis/credentials)에서 예전 OAuth 클라이언트를 삭제하는 것을 권합니다. 삭제하면 이미 설치된 이전 앱의 Google Drive 연동도 멈춥니다.

## M-17 맥북의 Xcode
S06b에서 iOS 시뮬레이터를 쓰기 위한 준비입니다. **맥북에서** 합니다. 용량이 크므로 저장 공간과 시간을 넉넉히 잡습니다.

1. App Store에서 **Xcode**를 설치하고 한 번 열어 약관에 동의합니다. 시뮬레이터만 쓸 때는 유료 Apple 개발자 계정이 필요 없습니다.
2. Xcode → Settings → **Components**에서 최신 iOS 시뮬레이터를 받습니다.
3. [Node.js](https://nodejs.org/) 24 이상을 설치하고, `gh auth login` 후 저장소를 받아 [M-01](#m-01-커밋-이메일-설정)을 실행합니다.

**확인:** 맥북 터미널에서 아래 명령에 iPhone 목록이 나옵니다.
```bash
xcrun simctl list devices available
```

## M-18 macOS 서명 인증서
업데이트해도 손쉬운 사용 권한이 유지되도록 모든 macOS 배포본을 같은 인증서로 서명합니다([결정 0007](decisions/0007-distribution.md#macos는-자체-서명-인증서로-신원-고정)). 유료 Apple 계정은 필요 없습니다.

1. 2026-12-31에 MacBook에서 아래 스크립트로 만들었습니다. 값은 **화면에 출력하지 않고**, 2056년까지 쓸 수 있습니다. 이 Mac에서 설치 파일을 만들면 이 인증서로 서명됩니다. **다시 실행하면 다른 인증서가 되므로** 백업한 것을 씁니다.
```bash
sh apps/desktop/scripts/create-certificate.sh
```
2. `~/Sharely signing`의 두 파일(인증서와 개인키, 비밀번호)을 M-10과 같은 방식으로 백업합니다. **잃으면 모든 사용자가 손쉬운 사용 권한을 다시 켜야 합니다.**
3. MacBook에서 GitHub `production` 환경에 등록합니다. 값은 화면에 나오지 않습니다.
```bash
base64 -i ~/"Sharely signing/sharely-signing.p12" | gh secret set APPLE_CERTIFICATE --env production
```
```bash
tr -d '\n' < ~/"Sharely signing/password.txt" | gh secret set APPLE_CERTIFICATE_PASSWORD --env production
```

## M-19 Windows 앱 직접 확인
자동 측정이 대신할 수 없는 항목입니다. 설치 파일은 `pnpm --filter @sharely/desktop installer`로 만듭니다.

1. **관리자 권한 앱:** 작업 관리자를 앞에 두고 `Ctrl+Shift+C`를 누릅니다. 화면 구석에 "관리자 권한으로 실행한 앱에서는 단축키를 쓸 수 없어요"가 뜨는지 봅니다. 아무것도 뜨지 않으면 Claude에게 알려 주세요. [안내 방법](product/ux.md#단축키-복사)을 바꿉니다.
2. **자주 쓰는 앱:** 카카오톡, Discord, Slack, Word 중 쓰는 앱에서 복사와 붙여넣기를 해 봅니다.
3. **비밀번호 관리자:** 비밀번호를 복사한 뒤 붙여 넣은 칸에서 `Ctrl+Shift+C`를 눌러도 값이 전송되지 않는지 봅니다. 시험용 비밀번호로 합니다.
4. **SmartScreen:** 다른 PC에서 설치 파일을 내려받아 열면 "Windows의 PC 보호" 화면이 뜰 수 있습니다. `추가 정보` → `실행`을 누릅니다. 서명하지 않은 앱이라 나오는 화면입니다.

## M-20 맥북 배포 러너
GitHub의 맥이 부족할 때 배포의 macOS 작업을 맥북에서 실행하기 위한 준비입니다([결정 0008](decisions/0008-mac-runner.md)). 평소 배포에는 필요 없습니다. **맥북에서** 합니다. 표준 계정 `ci-runner`는 이미 있으므로 새로 만들지 않습니다.

**S16 전에 한 번**

1. 다른 계정이 본인 홈 폴더를 읽지 못하게 합니다.

```bash
chmod 700 ~
```

2. 본인 계정에서 `gh auth status`로 저장소 주인으로 로그인했는지 봅니다. `ci-runner`에서는 GitHub이나 Claude에 로그인하지 않습니다.

**맥북으로 빌드할 때**

1. 전원을 연결하고, 배포를 실행하기 **전에** 최신 `main`에서 `pnpm mac-runner`로 러너를 켭니다. 관리자 암호는 직접 입력합니다.
2. 작업이 끝날 때까지 덮개를 닫지 않습니다. 하나를 마치면 러너가 스스로 꺼집니다.
3. 러너가 켜진 동안에는 외부 PR의 실행을 승인하지 않고, tether-cat의 러너를 함께 켜지 않습니다.

## M-21 macOS 앱 직접 확인
자동 측정이 대신할 수 없는 항목입니다. 다르게 나오면 Claude에게 알려 주세요.

1. **Windows와 주고받기:** Mac과 Windows 앱을 한 공간에 연결하고 텍스트, 이미지, 파일을 양쪽에서 한 번씩 보냅니다.
2. **양보하기:** 설정의 "양보할 앱"에 Safari를 넣고 Safari에서 `⇧⌘C`를 누릅니다. 아무것도 전송되지 않고 Safari의 기능이 동작해야 합니다.
3. **알림:** 설정에서 `알림 켜기`를 누르고 허용합니다. 창을 닫고 다른 기기에서 보내면 알림이 와야 합니다.
4. **메뉴 막대:** 아이콘이 밝은 배경과 어두운 배경에서 보이는지, 메뉴의 열기와 끝내기가 되는지 봅니다.
5. **로그인할 때 시작:** 켠 뒤 로그아웃했다가 로그인합니다. 창 없이 메뉴 막대에만 떠야 합니다.
6. **여러 데스크톱:** 다른 데스크톱이나 전체 화면 앱에서 `⇧⌘Space`를 누르면 빠른 패널이 그 자리에 떠야 합니다.
7. **macOS 27:** 업데이트하게 되면 권한 안내와 단축키가 그대로 되는지 봅니다.

## M-22 Android 앱 직접 확인
S14에서 확인하지 못한 항목입니다. S20+에는 서명한 0.1.0(`stream.sharely.app`)이 설치되어 있습니다. 운영 서버에서 코드로 연결하고, 양쪽 전송과 앱이 종료된 상태의 수신은 2026-12-31에 확인했습니다. 다르게 나오면 Claude에게 알려 주세요.

1. **운영 서버와 QR:** PC 앱의 "기기 추가"에 나온 QR을 폰의 `QR 찍기`로 찍어 연결합니다. 첫 기기라면 운영 등록키가 필요합니다.
2. **브라우저로 설치:** 첫 릴리스가 나오면 앱을 지우고 폰의 브라우저로 APK를 받아 설치합니다. 접근성을 켤 때 막히면, 앱의 안내대로 앱 정보의 `⋮` → "제한된 설정 허용"으로 풀리는지 봅니다.
3. **자동 보내기:** 설정에서 켜고 접근성 권한을 허용한 뒤, 다른 앱에서 글을 3번 복사합니다. PC에 모두 도착해야 합니다.

## M-23 iPhone 직접 확인
S15에서 시뮬레이터로 확인하지 못한 항목입니다. iPhone과, Sharely를 쓰고 있는 PC나 맥이 필요합니다. 다르게 나오면 Claude에게 화면 사진과 함께 알려 주세요.

**가. 설치 (iOS 27 기준. 다른 버전이면 화면의 안내를 따릅니다)**
1. PC 앱에서 `기기 추가`를 눌러 QR을 띄웁니다.
2. iPhone의 **기본 카메라 앱**으로 QR을 비추고 노란 주소를 누릅니다. Safari에서 "홈 화면에 설치하면 시작돼요"가 나와야 합니다.
3. 주소창 왼쪽의 **페이지 메뉴**(글 세 줄 모양) → **공유** → 맨 아래 줄의 **더 보기** → **홈 화면에 추가** → 오른쪽 위 **추가**를 누릅니다.
4. 홈 화면의 Sharely 아이콘이 선명한지 봅니다.

**나. 연결**
1. 홈 화면에서 Sharely를 열고 **QR 찍기** → 카메라 **허용** → PC의 QR을 비춥니다.
2. "연결됐어요"가 나와야 합니다. 카메라가 안 되면 PC에 나온 숫자 6자리를 입력합니다.

**다. 알림**
1. 오른쪽 위 톱니바퀴 → **알림 켜기** → **허용**을 누릅니다.
2. 같은 자리에 "앱을 닫아도 알림이 와요"가 나와야 합니다. "연결하지 못했어요"면 **다시 연결**을 누르고, 그래도 같으면 알려 주세요.
3. 앱을 완전히 닫고(아래에서 쓸어 올려 앱을 위로 밀기) iPhone을 잠급니다. PC에서 글을 보내고 잠금 화면에 알림이 오는지, 몇 초 걸리는지 봅니다. 3번 반복합니다.
4. 알림을 누릅니다. 방금 보낸 글과 큰 **복사** 버튼이 나와야 합니다. **복사**를 누르고 메모 앱에 붙여 넣습니다.
5. 앱을 완전히 닫았다가 다시 열어도 설정의 알림이 켜진 채인지 봅니다.

**라. 보내기와 받기**
1. 다른 앱에서 글을 복사하고 Sharely에서 **클립보드 보내기** → **붙여넣기**를 누릅니다. PC에 도착해야 합니다.
2. 클립 모양 버튼 → **사진 보관함**에서 카메라로 찍은 사진을 보냅니다. PC에서 열리는지 봅니다.
3. PC에서 사진을 보내고, iPhone에서 화살표 버튼 → **이미지 저장**을 누릅니다. 사진 앱에 있어야 합니다.

**마. 하루 뒤**
1. 하루 이상 열지 않다가 Sharely를 엽니다. 다시 연결하지 않아도 목록이 그대로여야 합니다.

**바. 단축어 (나중에 해도 됩니다)**
지금은 숨겨 두었습니다. 켜려면 Apple 계정으로 단축어를 만들어 iCloud 주소를 얻어야 합니다. iPhone이 준비되면 Claude에게 "단축어 만들기를 같이 하자"고 말해 주세요. 만드는 순서와 누를 것을 그때 하나씩 안내합니다.

## M-24 맥북에서 붙여넣기 미리보기 확인
[S19](sessions/S19-desktop-paste-preview.md)의 macOS 동작은 CI에서 컴파일과 단위 테스트만 했습니다. **맥북에서** `feat/desktop-paste-preview` 브랜치로 확인합니다. 2026-12-31에 모두 확인했습니다([결과](research/macos-app-result.md#붙여넣기-미리보기)).

1. 앱을 만들어 설치합니다. 손쉬운 사용 권한을 켜고 다른 기기와 연결합니다. `pnpm --filter @sharely/desktop dev`로 띄운 앱은 운영 서버에 연결되지 않으므로 쓰지 않습니다.

```bash
pnpm install && pnpm --filter @sharely/desktop installer
```

2. 다른 기기에서 텍스트 두 개, 이미지 하나, 파일 하나를 보내고 메모 앱에 커서를 둡니다. 글자는 `가나다` 뒤에 커서를 두면 화살표가 새는지 보기 쉽습니다.
3. 아래를 하나씩 봅니다.

| 할 일 | 나와야 하는 결과 |
|---|---|
| 설정 열기 | `붙여넣기 미리보기`가 켜져 있음 |
| `⇧⌘V`를 짧게 눌렀다 떼기 | 최신 항목이 한 번 들어감. 창이 남지 않음 |
| 2초 이상 누르기 | 화면 가운데 반투명 창에 로고와 내용. 누르는 동안 입력되는 글자가 없고 커서가 메모에 남아 있음 |
| 누른 채 `←`, `→`를 여러 번 | 내용이 바뀌고 양 끝에서 멈춤. 메모의 커서는 움직이지 않음 |
| 이동한 뒤 떼기 | 마지막에 보이던 항목이 한 번 들어감. 텍스트, 이미지, 파일 각각 |
| `⌘`과 `⇧`를 먼저 떼고 `V`를 나중에 떼기 | `V`를 뗄 때 한 번 들어감. 글자 `v`가 입력되지 않음 |
| 전체 화면 앱, 두 번째 모니터에서 누르기 | 마우스가 있는 화면 가운데에 뜸 |
| 누른 채 다른 앱으로 바꾸기 | 붙여 넣지 않고 알림이 뜸 |
| 항목을 모두 지우고 누르기 | 창 없이 "붙여 넣을 항목이 없어요". 아무것도 들어가지 않음 |
| 항목 하나만 두고 `←`, `→` | `1 / 1`이 그대로 |
| 설정을 끄고 앱을 끝냈다가 다시 켜기 | 꺼진 채로 있음. 누르는 즉시 들어가고 구석에 알림이 뜸 |
| 붙여 넣은 뒤 `⌘V` | Sharely로 붙이기 전에 복사해 둔 내용이 들어감 |

다르게 나온 줄을 Claude에게 알려 주세요.
