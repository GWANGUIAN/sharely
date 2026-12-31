<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="packages/brand/icons/logo-lockup-on-dark.svg">
    <img src="packages/brand/icons/logo-lockup.svg" height="64" alt="Sharely">
  </picture>
</h1>

<p align="center">단축키로 복사하고 다른 기기에서 붙여넣으세요.<br>Windows, Mac, Android, iPhone 사이에서 클립보드와 파일을 주고받아요.</p>

<p align="center">
  <a href="https://github.com/GWANGUIAN/sharely/actions/workflows/ci.yml"><img src="https://github.com/GWANGUIAN/sharely/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
</p>

<p align="center"><a href="https://sharely.stream/ko">소개 페이지</a> · 한국어 · <a href="README.en.md">English</a></p>

<p align="center">
  <img src="docs/assets/readme-ko.webp" width="960" alt="Sharely 소개 화면. Windows 앱과 Android 앱에 같은 목록이 있고 파란 리본이 둘을 잇습니다.">
</p>

## 이렇게 써요

| | Windows | Mac |
|---|---|---|
| 다른 기기로 복사 | `Ctrl` + `Shift` + `C` | `⇧` `⌘` `C` |
| 다른 기기에서 온 것 붙여넣기 | `Ctrl` + `Shift` + `V` | `⇧` `⌘` `V` |

- **앱을 열지 않아도 돼요.** 쓰던 프로그램에서 누르면 되고, 평소 쓰는 클립보드는 그대로예요.
- **어떤 조합이든 돼요.** PC와 폰, 폰과 폰을 함께 연결하고 전부 또는 한 대에만 보내요.
- **글, 링크, 사진, 파일.** 파일은 하나에 500MB까지예요.
- **계정이 없어요.** QR을 찍거나 숫자 6자리로 기기를 연결해요.
- **내용은 기기에서 암호화해요.** 서버에는 암호를 푸는 키가 없어요.

## 설치

> [!NOTE]
> 첫 버전을 공개하기 전이라 아래 주소가 아직 열리지 않아요.

| 기기 | 받는 곳 | 필요한 것 |
|---|---|---|
| Windows | [설치 파일](https://app.sharely.stream/download/windows) | Windows 11 |
| Mac | [DMG](https://app.sharely.stream/download/macos) | Apple Silicon, macOS 14 이상 |
| Android | [APK](https://app.sharely.stream/download/android) | Android 10 이상 |
| iPhone | Safari로 [app.sharely.stream](https://app.sharely.stream) 열기 | 홈 화면에 추가 |

처음 시작하는 기기에는 관리자가 주는 **등록키**가 필요해요. 그다음 기기는 이미 연결한 기기에서 추가해요.

<details>
<summary>설치할 때 경고가 나오면</summary>

- **Windows:** `추가 정보`를 누른 뒤 `실행`을 누르세요. 아직 유료 인증서로 서명하지 않아서 나오는 창이에요.
- **Mac:** 시스템 설정의 `개인정보 보호 및 보안`에서 `그래도 열기`를 누르세요. 단축키에는 손쉬운 사용 권한도 필요해요.
- **Android:** 파일을 열 때 이 출처의 앱 설치를 허용하세요.

</details>

## 기기별 기능

| | Windows | Mac | Android | iPhone |
|---|---|---|---|---|
| 앱을 열지 않고 보내기 | 단축키 | 단축키 | 공유 메뉴, 선택 메뉴, 타일 | 안 돼요 |
| 앱을 열지 않고 붙여넣기 | 단축키 | 단축키 | 기본 클립보드에 넣기(선택) | 안 돼요 |
| 파일 보내기 | 끌어놓기, 선택, 단축키 | 끌어놓기, 선택, 단축키 | 공유 메뉴, 선택 | 앱에서 선택 |
| 받은 파일 | 다운로드 폴더 | 다운로드 폴더 | 다운로드 폴더 | 버튼으로 저장 |
| 업데이트 | 앱 안에서 | 앱 안에서 | 알림을 보고 직접 설치 | 자동 |

자세한 내용과 아직 확인하지 못한 것은 [기기별 기능표](docs/product/feature-matrix.md)에 있어요.

## 개인정보와 보안

| 서버가 모르는 것 | 서버가 아는 것 |
|---|---|
| 글과 링크의 내용, 파일의 내용과 이름, 암호를 푸는 키 | 기기의 이름과 종류, 보낸 때와 크기 |

아직 받지 않은 글은 7일, 파일은 24시간까지 암호화된 채로 보관해요. 외부 보안 감사는 받지 않았어요. 암호 방식과 한계는 [보안 설계](docs/architecture/security.md)에 적었어요.

## 구조

```mermaid
flowchart LR
  PC["Windows, Mac<br/>Tauri"] <--> R
  A["Android<br/>Capacitor, Kotlin"] <--> R
  I["iPhone<br/>웹앱"] <--> R
  R["중계 서버<br/>Cloudflare Workers<br/>암호문만 전달"]
```

화면과 동기화는 TypeScript로 함께 쓰고, 단축키처럼 OS가 필요한 일만 기기별로 만들어요. [전체 구조](docs/architecture/overview.md) · [패키지](docs/architecture/packages.md)

## 개발

Node 24 이상과 pnpm이 필요해요. pnpm 버전은 저장소 설정에 맞춰 바뀌어요.

```sh
pnpm install
pnpm check                              # 형식, 타입, 테스트, 빌드
pnpm --filter @sharely/landing dev      # 소개 페이지
pnpm --filter @sharely/desktop dev      # Windows, macOS 앱
```

[문서 지도](docs/README.md) · [작업 규칙](CLAUDE.md) · [배포와 업데이트](docs/architecture/release.md)

---

<sub>Windows는 Microsoft 그룹, Mac과 iPhone은 Apple Inc., Android는 Google LLC의 상표예요. Sharely는 이 회사들과 관계가 없어요.</sub>
