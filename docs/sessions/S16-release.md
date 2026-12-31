# S16. 배포와 자동 업데이트

[← S15](S15-iphone-web.md) · [세션 목록](README.md) · [S17 →](S17-landing.md)

## 목표
버전 태그 하나로 서버, 웹앱, 설치 파일을 안전하게 배포한다.

## 작업 환경
Windows (맥 빌드와 결과 확인은 MacBook) · 브랜치 `ci/release`

## 선행 조건
- S11, S12, S14, S15 병합
- [M-06](../manual-tasks.md#m-06-cloudflare-api-토큰), [M-10](../manual-tasks.md#m-10-android-배포-서명키), [M-13](../manual-tasks.md#m-13-업데이트-서명키), [M-18](../manual-tasks.md#m-18-macos-서명-인증서), [M-20](../manual-tasks.md#m-20-맥북-배포-러너)

## 먼저 읽을 문서
- [decisions/0007-distribution.md](../decisions/0007-distribution.md)
- [decisions/0008-mac-runner.md](../decisions/0008-mac-runner.md)
- [architecture/relay.md](../architecture/relay.md)
- [architecture/code-quality.md](../architecture/code-quality.md)

## 범위
**포함**

- 배포 워크플로, 버전 관리, 업데이트
- 다운로드 고정 주소
- macOS 배포 작업을 맥북에서 실행하는 러너

**제외**

- 스토어 출시
- 유료 서명
- PR의 검사를 맥북에서 실행하기

## S12에서 넘어온 것
- DMG는 `pnpm --filter @sharely/desktop installer`로 만듭니다(`apps/desktop/scripts/installer.mjs`). 키체인에 `Sharely` 인증서가 있으면 그것으로 서명하고, 없으면 경고한 뒤 ad-hoc으로 서명합니다. **CI에서는 ad-hoc이면 실패하게 해야 합니다.** 그대로 배포하면 사용자의 손쉬운 사용 권한이 풀립니다.
- CI에서 필요한 비밀값은 `.p12` 파일과 그 비밀번호입니다([M-18](../manual-tasks.md#m-18-macos-서명-인증서)). 임시 키체인에 넣고, 끝나면 지웁니다. 신뢰 설정 없이도 서명됩니다.
- 유료 인증서가 생기면 `APPLE_SIGNING_IDENTITY`와 공증용 환경 변수를 넣는 것으로 바뀝니다. 신원이 바뀌므로 권한을 한 번 다시 켜야 합니다.

## S14에서 넘어온 것
- APK는 `pnpm --filter @sharely/android apk`로 만듭니다(`apps/android/scripts/apk.ts`). 터미널에서는 비밀번호를 묻고, CI에서는 `ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`를 읽습니다. `JAVA_HOME`과 `ANDROID_HOME`도 필요합니다.
- 비밀값 4개는 `production` 환경에 있습니다. `ANDROID_KEYSTORE_BASE64`를 파일로 풀어 경로를 넘기고, 끝나면 지웁니다. `GOOGLE_SERVICES_JSON`도 `apps/android/android/app/google-services.json`에 둬야 합니다. 없으면 빌드가 멈춥니다.
- 서명키의 SHA-256 지문은 `bb3f63207df710826a09c4abb4b804a2bb5e8336272209b00497ed9d56ca1755`입니다. 스크립트가 끝에 출력하므로 다르면 배포하지 않습니다.
- 버전 코드는 `apps/android/package.json`의 버전에서 계산합니다(1.2.3 → 1002003).
- 앱은 GitHub의 최신 릴리스에서 `.apk` 파일을 찾습니다. 태그는 `v1.2.3` 형식이어야 합니다. 첫 릴리스에서 내려받기와 덮어 설치를 확인합니다.

## S15에서 넘어온 것
- 웹앱은 `pnpm --filter @sharely/web release`로 배포합니다([아이폰 웹앱](../architecture/web.md)). S15에서는 맥북에서 직접 배포했습니다. `main` 병합 때 배포하는 워크플로는 `deploy-relay.yml`을 본떠 만들고, relay가 먼저 끝나게 합니다. 배포와 되돌리기 코드(`tools/admin/src/release.ts`)는 이미 함께 씁니다.
- `/download/windows|macos|android`는 이미 있습니다. **릴리스의 파일 이름을 `Sharely-windows.exe`, `Sharely-macos.dmg`, `Sharely-android.apk`로 고정해야 합니다.** 첫 릴리스에서 세 주소를 확인합니다.
- 새 도메인을 만든 직후 배포한 컴퓨터가 주소를 찾지 못하면 "배포했지만 확인하지 못함"으로 끝납니다. 되돌린 것이 아닙니다.

## 작업
1. 버전 하나로 모든 앱 관리, 변경 기록 자동 생성
2. `v*` 태그: 검사 → Windows, macOS, Android 병렬 빌드 → 서명 → 초안 릴리스 → 확인 → 공개. macOS는 [맥북 러너](#맥북-러너)에서 실행
3. relay와 웹앱은 `main` 병합 시 배포, 앱보다 서버를 먼저 배포
4. 파일 해시와 출처 증명 첨부
5. Tauri 업데이트 정보 파일과 서명, 앱 안 업데이트 화면. 전송 중에는 설치하지 않음
6. Android 최신 버전 정보와 최소 지원 버전
7. `/download/windows|macos|android` 고정 주소에 맞춘 릴리스 파일 이름
8. Apple과 Windows 인증서가 있으면 정식 서명하는 조건 준비
9. 되돌리는 절차 문서
10. 가능한 작업은 Cloudflare API 토큰 대신 더 짧은 수명의 인증이 지원되는지 확인

### 맥북 러너
결정과 보호 장치는 [결정 0008](../decisions/0008-mac-runner.md)에 있습니다. 상위 폴더의 `tether-cat`에서 이미 배포에 쓴 구성을 옮깁니다.

| tether-cat 파일 | 옮길 것 |
|---|---|
| `scripts/mac-runner.mjs` | 계정 확인, 일회용 등록, 변수 `MAC_RUNNER` 설정과 정리 |
| `scripts/mac-runner.sh` | `ci-runner`에서 러너 받기, 해시 확인, 작업 확인, 정리 |
| `.github/workflows/release.yml`의 `macos` | `runs-on` 조건 |
| `docs/release.md`, `docs/adr/0028-mac-runner.md` | 켜는 순서, 문제 해결, 남는 위험 |

1. 저장소 이름, 라벨(`sharely-mac`), 러너 폴더(`~/sharely-runner`), 허용할 워크플로 경로를 sharely에 맞게 바꿉니다. 계정 `ci-runner`는 그대로 씁니다.
2. PR에서 시작하는 워크플로가 self-hosted 러너나 `MAC_RUNNER`를 쓰면 `pnpm check`가 실패하게 하고 테스트를 넣습니다.
3. tether-cat은 Electron이고 sharely는 Tauri라 아래를 새로 확인합니다.
   - **Rust:** `ci-runner`는 본인 계정에 설치한 Rust를 쓸 수 없습니다. 워크플로에서 버전을 고정해 설치하고, 러너의 최소 `PATH`에서도 찾는지 확인합니다.
   - **Xcode 명령줄 도구:** `ci-runner`에서 `xcrun`과 `codesign`이 실행되는지 확인합니다.
   - **서명:** 화면에 로그인하지 않은 `ci-runner`에서 임시 키체인으로 서명되는지 확인하고, 실패해도 키체인과 인증서 파일을 지웁니다.
   - **DMG:** Tauri의 DMG 만들기가 Finder를 조작하면 로그인 화면이 없는 계정에서 실패할 수 있습니다. 화면 없이 만드는 방법을 확인합니다.
   - **업데이트 서명키:** 가능하면 맥북에 넘기지 않고, 빌드한 파일을 GitHub의 작업에서 서명합니다.
4. 태그를 올리기 전에 `main`에서 직접 실행하는 연습으로 먼저 확인합니다. 연습은 릴리스를 공개하지 않습니다.
5. 켜는 순서와 문제 해결을 배포 문서에 적고, `CLAUDE.md`의 명령어 표에 러너 명령을 추가합니다.

## 완료 기준
- [ ] 시험 태그로 세 설치 파일과 릴리스 초안 생성
- [ ] 이전 버전이 설치된 Windows와 macOS에서 자동 업데이트 성공
- [ ] 서명이 틀린 업데이트 거부
- [ ] APK 서명이 배포 키와 일치
- [ ] 외부 PR에서 비밀값에 접근 불가
- [ ] macOS 작업이 맥북의 `ci-runner`에서 성공하고, 끝난 뒤 러너 등록, `MAC_RUNNER`, 러너 폴더, 임시 키체인이 남지 않음
- [ ] 배포가 아닌 워크플로의 작업은 맥북에서 첫 단계 전에 중단됨

## 검증 방법
- `v0.9.0` → `v0.9.1` 실제 업데이트
- 릴리스 파일을 새로 내려받아 설치

## 위험과 대안
- macOS 업데이트 뒤 권한 재설정 → 모든 버전을 같은 자체 서명 인증서로 서명(결정 0007). CI에서 이전 버전과 인증서가 같은지 확인
- GitHub의 맥 부족으로 작업 실패 → 맥북 러너에서 실행. 맥북을 쓸 수 없으면 `MAC_RUNNER` 없이 GitHub의 맥으로 실행
- 공개 저장소에서 외부 코드가 맥북에서 실행됨 → 결정 0008의 보호 장치. 러너가 켜진 동안 외부 PR의 실행을 승인하지 않음
- 러너를 강제로 닫아 `MAC_RUNNER`가 남음 → 다음 macOS 작업이 시작되지 않고 기다림. 러너를 다시 켰다 끄거나 변수를 지움
- macOS 빌드 시간 → 태그와 직접 실행하는 연습에서만 실행

## 다음 세션에 넘길 것
- 다운로드 주소
- 배포와 되돌리기 문서

## 복사용 프롬프트

```text
Sharely S16 "배포와 자동 업데이트" 세션을 진행해 줘.

먼저 CLAUDE.md와 docs/sessions/S16-release.md를 읽고, 이어서 아래 문서를 읽어 줘.
- docs/decisions/0007-distribution.md
- docs/decisions/0008-mac-runner.md
- docs/architecture/relay.md
- docs/architecture/code-quality.md

목표: 버전 태그 하나로 서버, 웹앱, 설치 파일을 안전하게 배포한다.

이번 세션에서 특히 중요한 점:
태그를 만들거나 릴리스를 공개하기 전에는 꼭 확인받아 줘. 실제로 이전 버전에서 새 버전으로 업데이트되는 것까지 확인해야 완료야. 서명 비밀번호와 토큰은 내가 직접 등록할게.
macOS 작업은 GitHub의 맥이 자주 부족해서 내 맥북의 self-hosted 러너로 실행할 거야. 상위 폴더의 tether-cat에 있는 mac-runner 파일들을 참고하고, 맥북에 이미 만들어 둔 ci-runner 계정을 그대로 써 줘. 러너는 관리자 암호가 필요하니 내가 직접 켤게.

진행 방법:
1. 선행 조건이 끝났는지 실제로 확인하고, 빠진 것이 있으면 먼저 알려 줘.
2. 저장소의 현재 코드와 문서를 비교하고, 달라진 라이브러리와 플랫폼 제한은 공식 문서로 다시 확인해 줘.
3. 짧은 구현 계획을 세운 뒤 최신 main에서 `ci/release` 브랜치를 만들어 진행해 줘.
4. 세션 문서의 "제외" 항목은 하지 말고, 필요해 보이면 제안만 해 줘.
5. 완료 기준을 하나씩 실제로 검증해 줘. 확인하지 못한 것은 이유와 함께 그대로 적어 줘.
6. 세션 문서의 "세션 결과", docs/README.md의 진행표, 바뀐 설계 문서와 다음 세션 문서를 갱신해 줘.
7. PR을 열고 내가 직접 할 일을 정리해 줘. 병합은 내가 할게.
```

## 세션 결과
_세션이 끝나면 작성합니다: 완료한 것, 계획과 달라진 것, 확인하지 못한 것, PR 링크._
