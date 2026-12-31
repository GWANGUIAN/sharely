# 세션 프롬프트 모음

S01부터 순서대로, 코드 블록 전체를 복사해 새 Claude Code 세션에 붙여 넣습니다. 이전 세션의 PR을 병합한 뒤 다음으로 넘어가세요.

시작하기 전에 [직접 할 작업](../manual-tasks.md)에서 해당 세션의 준비물을 확인합니다. 원본은 각 세션 문서이며, 프롬프트를 고칠 때는 두 곳을 함께 고칩니다.

| 세션 | 환경 |
|---|---|
| [S01. 이미지와 브랜드 자산](#s01-이미지와-브랜드-자산) | Windows |
| [S02. 모노레포와 CI](#s02-모노레포와-ci) | Windows |
| [S03. 디자인 시스템](#s03-디자인-시스템) | Windows |
| [S04. UX 프로토타입](#s04-ux-프로토타입) | Windows |
| [S05. Windows 단축키와 상단바 검증](#s05-windows-단축키와-상단바-검증) | Windows |
| [S06. Android와 iPhone 제약 검증](#s06-android와-iphone-제약-검증) | Windows + Galaxy S20+ + iPhone |
| [S06b. 아이폰 웹앱 제약 검증](#s06b-아이폰-웹앱-제약-검증) | **MacBook** (맥에서 Claude Code 실행) |
| [S07. 프로토콜, 암호화, 코어](#s07-프로토콜-암호화-코어) | Windows |
| [S08. 중계 서버와 기기 연결](#s08-중계-서버와-기기-연결) | Windows |
| [S09. 클라이언트 SDK와 파일 전송](#s09-클라이언트-sdk와-파일-전송) | Windows |
| [S10. 공용 화면](#s10-공용-화면) | Windows |
| [S11. Windows 앱](#s11-windows-앱) | Windows |
| [S12. macOS 앱](#s12-macos-앱) | **MacBook** (맥에서 Claude Code 실행) |
| [S13. 알림 서버](#s13-알림-서버) | Windows |
| [S14. Android 앱](#s14-android-앱) | Windows + Galaxy S20+ |
| [S15. 아이폰 웹앱](#s15-아이폰-웹앱) | MacBook + iOS 시뮬레이터 |
| [S16. 배포와 자동 업데이트](#s16-배포와-자동-업데이트) | Windows (맥 빌드와 결과 확인은 MacBook) |
| [S17. 랜딩 페이지와 README](#s17-랜딩-페이지와-readme) | Windows (맥 화면은 MacBook에서 촬영) |
| [S18. 전체 점검과 1.0](#s18-전체-점검과-10) | Windows, MacBook, S20+, iPhone |
| [S19. 붙여넣기 미리보기와 기록 선택](#s19-붙여넣기-미리보기와-기록-선택) | Windows, MacBook |

---

## S01. 이미지와 브랜드 자산

[세션 문서](S01-brand-assets.md) · 환경: Windows

```text
Sharely S01 "이미지와 브랜드 자산" 세션을 진행해 줘.

먼저 CLAUDE.md와 docs/sessions/S01-brand-assets.md를 읽고, 이어서 아래 문서를 읽어 줘.
- docs/assets/image-prompts.md
- docs/reference/legacy-app.md

목표: 기존 로고를 벡터로 옮기고 모든 앱이 쓸 아이콘을 만든다. 생성 이미지가 있으면 검수하고 정리한다.

이번 세션에서 특히 중요한 점:
로고는 AI로 새로 그리지 말고 원본을 정확히 벡터로 옮겨 줘. 완성되면 원본과 겹친 비교 이미지와 16/24/32px 미리보기를 보여 주고 내 확인을 받은 뒤 나머지 크기를 만들어 줘.

진행 방법:
1. 선행 조건이 끝났는지 실제로 확인하고, 빠진 것이 있으면 먼저 알려 줘.
2. 저장소의 현재 코드와 문서를 비교하고, 달라진 라이브러리와 플랫폼 제한은 공식 문서로 다시 확인해 줘.
3. 짧은 구현 계획을 세운 뒤 최신 main에서 `feat/brand-assets` 브랜치를 만들어 진행해 줘.
4. 세션 문서의 "제외" 항목은 하지 말고, 필요해 보이면 제안만 해 줘.
5. 완료 기준을 하나씩 실제로 검증해 줘. 확인하지 못한 것은 이유와 함께 그대로 적어 줘.
6. 세션 문서의 "세션 결과", docs/README.md의 진행표, 바뀐 설계 문서와 다음 세션 문서를 갱신해 줘.
7. PR을 열고 내가 직접 할 일을 정리해 줘. 병합은 내가 할게.
```

## S02. 모노레포와 CI

[세션 문서](S02-monorepo.md) · 환경: Windows

```text
Sharely S02 "모노레포와 CI" 세션을 진행해 줘.

먼저 CLAUDE.md와 docs/sessions/S02-monorepo.md를 읽고, 이어서 아래 문서를 읽어 줘.
- docs/architecture/packages.md
- docs/architecture/code-quality.md
- docs/architecture/overview.md

목표: pnpm과 Turborepo로 작업 공간을 만들고, 이후 세션이 바로 코드를 쓸 수 있는 검사 환경을 갖춘다.

이번 세션에서 특히 중요한 점:
설정을 위한 설정은 만들지 말고 꼭 필요한 것만 넣어 줘. 이 저장소 경로에는 공백이 있으니 모든 스크립트가 공백 있는 경로에서 동작하는지 확인해 줘.

진행 방법:
1. 선행 조건이 끝났는지 실제로 확인하고, 빠진 것이 있으면 먼저 알려 줘.
2. 저장소의 현재 코드와 문서를 비교하고, 달라진 라이브러리와 플랫폼 제한은 공식 문서로 다시 확인해 줘.
3. 짧은 구현 계획을 세운 뒤 최신 main에서 `chore/monorepo` 브랜치를 만들어 진행해 줘.
4. 세션 문서의 "제외" 항목은 하지 말고, 필요해 보이면 제안만 해 줘.
5. 완료 기준을 하나씩 실제로 검증해 줘. 확인하지 못한 것은 이유와 함께 그대로 적어 줘.
6. 세션 문서의 "세션 결과", docs/README.md의 진행표, 바뀐 설계 문서와 다음 세션 문서를 갱신해 줘.
7. PR을 열고 내가 직접 할 일을 정리해 줘. 병합은 내가 할게.
```

## S03. 디자인 시스템

[세션 문서](S03-design-system.md) · 환경: Windows

```text
Sharely S03 "디자인 시스템" 세션을 진행해 줘.

먼저 CLAUDE.md와 docs/sessions/S03-design-system.md를 읽고, 이어서 아래 문서를 읽어 줘.
- docs/reference/legacy-app.md
- docs/product/ux.md
- docs/architecture/packages.md

목표: 이전 앱의 색과 분위기를 이어받아 Radix 기반의 깔끔한 컴포넌트 패키지를 만든다.

이번 세션에서 특히 중요한 점:
기존 로고, 색감, 점무늬 배경은 유지하되 훨씬 완성도 있게 다듬어 줘. 먼저 토큰과 대표 컴포넌트 5개(Button, Input, Card, Dialog, Toast)를 만들어 캡처로 보여 주고, 내가 방향을 확인하면 나머지를 이어서 만들어 줘.

진행 방법:
1. 선행 조건이 끝났는지 실제로 확인하고, 빠진 것이 있으면 먼저 알려 줘.
2. 저장소의 현재 코드와 문서를 비교하고, 달라진 라이브러리와 플랫폼 제한은 공식 문서로 다시 확인해 줘.
3. 짧은 구현 계획을 세운 뒤 최신 main에서 `feat/design-system` 브랜치를 만들어 진행해 줘.
4. 세션 문서의 "제외" 항목은 하지 말고, 필요해 보이면 제안만 해 줘.
5. 완료 기준을 하나씩 실제로 검증해 줘. 확인하지 못한 것은 이유와 함께 그대로 적어 줘.
6. 세션 문서의 "세션 결과", docs/README.md의 진행표, 바뀐 설계 문서와 다음 세션 문서를 갱신해 줘.
7. PR을 열고 내가 직접 할 일을 정리해 줘. 병합은 내가 할게.
```

## S04. UX 프로토타입

[세션 문서](S04-ux-prototype.md) · 환경: Windows

```text
Sharely S04 "UX 프로토타입" 세션을 진행해 줘.

먼저 CLAUDE.md와 docs/sessions/S04-ux-prototype.md를 읽고, 이어서 아래 문서를 읽어 줘.
- docs/product/ux.md
- docs/architecture/design-system.md
- docs/product/pairing.md
- docs/product/feature-matrix.md

목표: 실제 기능을 만들기 전에 핵심 흐름을 눌러 보며 사용성을 확정한다.

이번 세션에서 특히 중요한 점:
지금 문서의 UX를 그대로 구현하는 데 그치지 말고, 더 짧고 쉬운 방법이 있으면 근거와 함께 제안해 줘. 연결 흐름, 타임라인, 단축키 설정 순서로 중간중간 보여 주고 내 의견을 받아 줘.

진행 방법:
1. 선행 조건이 끝났는지 실제로 확인하고, 빠진 것이 있으면 먼저 알려 줘.
2. 저장소의 현재 코드와 문서를 비교하고, 달라진 라이브러리와 플랫폼 제한은 공식 문서로 다시 확인해 줘.
3. 짧은 구현 계획을 세운 뒤 최신 main에서 `feat/ux-prototype` 브랜치를 만들어 진행해 줘.
4. 세션 문서의 "제외" 항목은 하지 말고, 필요해 보이면 제안만 해 줘.
5. 완료 기준을 하나씩 실제로 검증해 줘. 확인하지 못한 것은 이유와 함께 그대로 적어 줘.
6. 세션 문서의 "세션 결과", docs/README.md의 진행표, 바뀐 설계 문서와 다음 세션 문서를 갱신해 줘.
7. PR을 열고 내가 직접 할 일을 정리해 줘. 병합은 내가 할게.
```

## S05. Windows 단축키와 상단바 검증

[세션 문서](S05-spike-windows.md) · 환경: Windows

```text
Sharely S05 "Windows 단축키와 상단바 검증" 세션을 진행해 줘.

먼저 CLAUDE.md와 docs/sessions/S05-spike-windows.md를 읽고, 이어서 아래 문서를 읽어 줘.
- docs/decisions/0004-desktop-hotkeys.md
- docs/decisions/0001-stack.md
- docs/research/platform-feasibility.md

목표: 제품을 만들기 전에 `Ctrl+Shift+C/V`와 자체 상단바가 실제 앱들에서 믿을 만하게 동작하는지 확인한다.

이번 세션에서 특히 중요한 점:
이 세션의 목적은 코드가 아니라 믿을 수 있는 결론이야. 실제 앱에서 반복 측정하고 실패도 그대로 적어 줘. 테스트하면서 내 클립보드 내용을 로그에 남기지 말고, 시작 전에 원래 내용을 보관했다가 끝나면 돌려놔 줘. 내 화면을 조작하는 테스트는 시작 전에 알려 줘.

진행 방법:
1. 선행 조건이 끝났는지 실제로 확인하고, 빠진 것이 있으면 먼저 알려 줘.
2. 저장소의 현재 코드와 문서를 비교하고, 달라진 라이브러리와 플랫폼 제한은 공식 문서로 다시 확인해 줘.
3. 짧은 구현 계획을 세운 뒤 최신 main에서 `spike/windows-hotkeys` 브랜치를 만들어 진행해 줘.
4. 세션 문서의 "제외" 항목은 하지 말고, 필요해 보이면 제안만 해 줘.
5. 완료 기준을 하나씩 실제로 검증해 줘. 확인하지 못한 것은 이유와 함께 그대로 적어 줘.
6. 세션 문서의 "세션 결과", docs/README.md의 진행표, 바뀐 설계 문서와 다음 세션 문서를 갱신해 줘.
7. PR을 열고 내가 직접 할 일을 정리해 줘. 병합은 내가 할게.
```

## S06. Android와 iPhone 제약 검증

[세션 문서](S06-spike-mobile.md) · 환경: Windows + Galaxy S20+ + iPhone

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

## S06b. 아이폰 웹앱 제약 검증

[세션 문서](S06b-spike-iphone.md) · 환경: **MacBook** (맥에서 Claude Code 실행)

```text
Sharely S06b "아이폰 웹앱 제약 검증" 세션을 진행해 줘. 지금은 맥북이야.

먼저 CLAUDE.md와 docs/sessions/S06b-spike-iphone.md를 읽고, 이어서 아래 문서를 읽어 줘.
- docs/decisions/0006-iphone-web.md
- docs/architecture/security.md
- docs/research/platform-feasibility.md

목표: 맥북의 iOS 시뮬레이터로 확인할 수 있는 아이폰 제약을 확인하고, 실제 iPhone에서만 알 수 있는 것을 구분해 남긴다.

이번 세션에서 특히 중요한 점:
나는 아이폰이 없어. Xcode의 iOS 시뮬레이터로 되는 것만 확인하고, 안 되는 것은 억지로 하지 말고 미검증으로 적어 줘. 시뮬레이터의 한계와 iOS의 제한을 섞어서 결론 내리지 마. 내가 눌러야 할 것은 한 단계씩 알려 줘.

진행 방법:
1. 선행 조건이 끝났는지 실제로 확인하고, 빠진 것이 있으면 먼저 알려 줘.
2. 저장소의 현재 코드와 문서를 비교하고, 달라진 라이브러리와 플랫폼 제한은 공식 문서로 다시 확인해 줘.
3. 짧은 구현 계획을 세운 뒤 최신 main에서 `spike/ios-pwa` 브랜치를 만들어 진행해 줘.
4. 세션 문서의 "제외" 항목은 하지 말고, 필요해 보이면 제안만 해 줘.
5. 완료 기준을 하나씩 실제로 검증해 줘. 확인하지 못한 것은 이유와 함께 그대로 적어 줘.
6. 세션 문서의 "세션 결과", docs/README.md의 진행표, 바뀐 설계 문서와 다음 세션 문서를 갱신해 줘.
7. PR을 열고 내가 직접 할 일을 정리해 줘. 병합은 내가 할게.
```

## S07. 프로토콜, 암호화, 코어

[세션 문서](S07-protocol-crypto.md) · 환경: Windows

```text
Sharely S07 "프로토콜, 암호화, 코어" 세션을 진행해 줘.

먼저 CLAUDE.md와 docs/sessions/S07-protocol-crypto.md를 읽고, 이어서 아래 문서를 읽어 줘.
- docs/architecture/protocol.md
- docs/architecture/security.md
- docs/product/pairing.md
- docs/decisions/0003-e2ee.md

목표: 모든 앱과 서버가 공유할 데이터 형식과 암호화를 순수 TypeScript로 확정한다.

이번 세션에서 특히 중요한 점:
암호 알고리즘은 직접 만들지 말고 WebCrypto만 써 줘. 구현 전에 연결 절차와 키 구조를 짧게 정리하고 공격 시나리오별로 검토한 뒤 시작해 줘. 문서와 다르게 해야 할 이유가 있으면 문서를 먼저 고쳐 줘.

진행 방법:
1. 선행 조건이 끝났는지 실제로 확인하고, 빠진 것이 있으면 먼저 알려 줘.
2. 저장소의 현재 코드와 문서를 비교하고, 달라진 라이브러리와 플랫폼 제한은 공식 문서로 다시 확인해 줘.
3. 짧은 구현 계획을 세운 뒤 최신 main에서 `feat/protocol-crypto` 브랜치를 만들어 진행해 줘.
4. 세션 문서의 "제외" 항목은 하지 말고, 필요해 보이면 제안만 해 줘.
5. 완료 기준을 하나씩 실제로 검증해 줘. 확인하지 못한 것은 이유와 함께 그대로 적어 줘.
6. 세션 문서의 "세션 결과", docs/README.md의 진행표, 바뀐 설계 문서와 다음 세션 문서를 갱신해 줘.
7. PR을 열고 내가 직접 할 일을 정리해 줘. 병합은 내가 할게.
```

## S08. 중계 서버와 기기 연결

[세션 문서](S08-relay.md) · 환경: Windows

```text
Sharely S08 "중계 서버와 기기 연결" 세션을 진행해 줘.

먼저 CLAUDE.md와 docs/sessions/S08-relay.md를 읽고, 이어서 아래 문서를 읽어 줘.
- docs/architecture/relay.md
- docs/architecture/protocol.md
- docs/architecture/security.md
- docs/product/pairing.md

목표: 등록키로 공간을 만들고 기기를 연결해 암호화된 항목과 파일을 전달하는 서버를 배포한다.

이번 세션에서 특히 중요한 점:
Cloudflare는 반드시 default 프로필의 계정만 사용하고, sharely.stream이 있는 계정인지 확인한 뒤 배포해 줘. 운영 자원을 만들거나 도메인을 연결하기 전에는 무엇을 만들지 요약해서 확인받아 줘. 토큰 값은 내가 직접 입력할게.

진행 방법:
1. 선행 조건이 끝났는지 실제로 확인하고, 빠진 것이 있으면 먼저 알려 줘.
2. 저장소의 현재 코드와 문서를 비교하고, 달라진 라이브러리와 플랫폼 제한은 공식 문서로 다시 확인해 줘.
3. 짧은 구현 계획을 세운 뒤 최신 main에서 `feat/relay` 브랜치를 만들어 진행해 줘.
4. 세션 문서의 "제외" 항목은 하지 말고, 필요해 보이면 제안만 해 줘.
5. 완료 기준을 하나씩 실제로 검증해 줘. 확인하지 못한 것은 이유와 함께 그대로 적어 줘.
6. 세션 문서의 "세션 결과", docs/README.md의 진행표, 바뀐 설계 문서와 다음 세션 문서를 갱신해 줘.
7. PR을 열고 내가 직접 할 일을 정리해 줘. 병합은 내가 할게.
```

## S09. 클라이언트 SDK와 파일 전송

[세션 문서](S09-client-sdk.md) · 환경: Windows

```text
Sharely S09 "클라이언트 SDK와 파일 전송" 세션을 진행해 줘.

먼저 CLAUDE.md와 docs/sessions/S09-client-sdk.md를 읽고, 이어서 아래 문서를 읽어 줘.
- docs/architecture/protocol.md
- docs/architecture/packages.md
- docs/architecture/code-quality.md

목표: 모든 앱이 똑같이 쓰는 연결, 동기화, 전송 모듈을 만들고 여러 기기 상황에서 검증한다.

이번 세션에서 특히 중요한 점:
정상 상황보다 끊김, 중복, 재시작, 절전 같은 실패 상황을 먼저 테스트로 쓰고 구현해 줘. 전송 상태가 여러 불리언으로 흩어지지 않게 해 줘.

진행 방법:
1. 선행 조건이 끝났는지 실제로 확인하고, 빠진 것이 있으면 먼저 알려 줘.
2. 저장소의 현재 코드와 문서를 비교하고, 달라진 라이브러리와 플랫폼 제한은 공식 문서로 다시 확인해 줘.
3. 짧은 구현 계획을 세운 뒤 최신 main에서 `feat/client-sdk` 브랜치를 만들어 진행해 줘.
4. 세션 문서의 "제외" 항목은 하지 말고, 필요해 보이면 제안만 해 줘.
5. 완료 기준을 하나씩 실제로 검증해 줘. 확인하지 못한 것은 이유와 함께 그대로 적어 줘.
6. 세션 문서의 "세션 결과", docs/README.md의 진행표, 바뀐 설계 문서와 다음 세션 문서를 갱신해 줘.
7. PR을 열고 내가 직접 할 일을 정리해 줘. 병합은 내가 할게.
```

## S10. 공용 화면

[세션 문서](S10-features-ui.md) · 환경: Windows

```text
Sharely S10 "공용 화면" 세션을 진행해 줘.

먼저 CLAUDE.md와 docs/sessions/S10-features-ui.md를 읽고, 이어서 아래 문서를 읽어 줘.
- docs/product/ux.md
- docs/product/pairing.md
- docs/product/feature-matrix.md
- docs/architecture/packages.md
- docs/architecture/client.md

목표: 승인된 프로토타입을 실제 데이터와 연결된 공용 화면으로 만든다.

이번 세션에서 특히 중요한 점:
S04에서 승인한 흐름을 지키면서 빈 상태, 로딩, 오류, 오프라인까지 완성도 있게 만들어 줘. 화면 파일에 통신이나 암호화 로직이 들어가지 않게 해 줘.

진행 방법:
1. 선행 조건이 끝났는지 실제로 확인하고, 빠진 것이 있으면 먼저 알려 줘.
2. 저장소의 현재 코드와 문서를 비교하고, 달라진 라이브러리와 플랫폼 제한은 공식 문서로 다시 확인해 줘.
3. 짧은 구현 계획을 세운 뒤 최신 main에서 `feat/shared-features` 브랜치를 만들어 진행해 줘.
4. 세션 문서의 "제외" 항목은 하지 말고, 필요해 보이면 제안만 해 줘.
5. 완료 기준을 하나씩 실제로 검증해 줘. 확인하지 못한 것은 이유와 함께 그대로 적어 줘.
6. 세션 문서의 "세션 결과", docs/README.md의 진행표, 바뀐 설계 문서와 다음 세션 문서를 갱신해 줘.
7. PR을 열고 내가 직접 할 일을 정리해 줘. 병합은 내가 할게.
```

## S11. Windows 앱

[세션 문서](S11-windows-app.md) · 환경: Windows

```text
Sharely S11 "Windows 앱" 세션을 진행해 줘.

먼저 CLAUDE.md와 docs/sessions/S11-windows-app.md를 읽고, 이어서 아래 문서를 읽어 줘.
- docs/decisions/0004-desktop-hotkeys.md
- docs/product/ux.md
- docs/research/platform-feasibility.md
- docs/research/windows-hotkeys-result.md

목표: 단축키, 트레이, 자체 상단바를 갖춘 Windows 앱을 완성한다.

이번 세션에서 특히 중요한 점:
S05에서 검증한 방식을 그대로 살리고, 완료 확인은 반드시 설치 파일로 설치한 앱에서 해 줘. 앱 창이 닫혀 있거나 트레이에만 있을 때도 단축키가 되는지 꼭 확인해 줘. 예전 Sharely가 설치되어 있으면 제거 전에 알려 줘.

진행 방법:
1. 선행 조건이 끝났는지 실제로 확인하고, 빠진 것이 있으면 먼저 알려 줘.
2. 저장소의 현재 코드와 문서를 비교하고, 달라진 라이브러리와 플랫폼 제한은 공식 문서로 다시 확인해 줘.
3. 짧은 구현 계획을 세운 뒤 최신 main에서 `feat/windows-app` 브랜치를 만들어 진행해 줘.
4. 세션 문서의 "제외" 항목은 하지 말고, 필요해 보이면 제안만 해 줘.
5. 완료 기준을 하나씩 실제로 검증해 줘. 확인하지 못한 것은 이유와 함께 그대로 적어 줘.
6. 세션 문서의 "세션 결과", docs/README.md의 진행표, 바뀐 설계 문서와 다음 세션 문서를 갱신해 줘.
7. PR을 열고 내가 직접 할 일을 정리해 줘. 병합은 내가 할게.
```

## S12. macOS 앱

[세션 문서](S12-macos-app.md) · 환경: **MacBook** (맥에서 Claude Code 실행)

```text
Sharely S12 "macOS 앱" 세션을 진행해 줘.

먼저 CLAUDE.md와 docs/sessions/S12-macos-app.md를 읽고, 이어서 아래 문서를 읽어 줘.
- docs/decisions/0004-desktop-hotkeys.md
- docs/decisions/0007-distribution.md
- docs/product/ux.md

목표: 먼저 검증한 결과를 바탕으로 macOS에서 같은 품질의 앱을 완성한다.

이번 세션에서 특히 중요한 점:
여기는 맥북이야. 단축키와 권한의 기본 동작은 docs/research/macos-hotkeys-result.md에서 이미 검증했어. 세션 문서의 "먼저 검증한 결과"에서 남은 것, 특히 macOS 27의 권한 변화를 먼저 확인해 줘. 유료 Apple 계정은 없고, 서명 방식은 결정 0007을 따라 줘. 손쉬운 사용 권한은 내가 직접 켤 테니 필요한 때 알려 줘.

진행 방법:
1. 선행 조건이 끝났는지 실제로 확인하고, 빠진 것이 있으면 먼저 알려 줘.
2. 저장소의 현재 코드와 문서를 비교하고, 달라진 라이브러리와 플랫폼 제한은 공식 문서로 다시 확인해 줘.
3. 짧은 구현 계획을 세운 뒤 최신 main에서 `feat/macos-app` 브랜치를 만들어 진행해 줘.
4. 세션 문서의 "제외" 항목은 하지 말고, 필요해 보이면 제안만 해 줘.
5. 완료 기준을 하나씩 실제로 검증해 줘. 확인하지 못한 것은 이유와 함께 그대로 적어 줘.
6. 세션 문서의 "세션 결과", docs/README.md의 진행표, 바뀐 설계 문서와 다음 세션 문서를 갱신해 줘.
7. PR을 열고 내가 직접 할 일을 정리해 줘. 병합은 내가 할게.
```

## S13. 알림 서버

[세션 문서](S13-push.md) · 환경: Windows

```text
Sharely S13 "알림 서버" 세션을 진행해 줘.

먼저 CLAUDE.md와 docs/sessions/S13-push.md를 읽고, 이어서 아래 문서를 읽어 줘.
- docs/architecture/security.md
- docs/architecture/relay.md
- docs/product/ux.md

목표: 앱이 꺼진 Android와 아이폰에도 새 항목을 알린다.

이번 세션에서 특히 중요한 점:
알림에는 어떤 내용도 넣지 말고 항목 ID만 보내 줘. Firebase 화면은 내장 브라우저로 열어서 진행하고, 로그인과 비공개 키 등록은 내가 할게.

진행 방법:
1. 선행 조건이 끝났는지 실제로 확인하고, 빠진 것이 있으면 먼저 알려 줘.
2. 저장소의 현재 코드와 문서를 비교하고, 달라진 라이브러리와 플랫폼 제한은 공식 문서로 다시 확인해 줘.
3. 짧은 구현 계획을 세운 뒤 최신 main에서 `feat/push` 브랜치를 만들어 진행해 줘.
4. 세션 문서의 "제외" 항목은 하지 말고, 필요해 보이면 제안만 해 줘.
5. 완료 기준을 하나씩 실제로 검증해 줘. 확인하지 못한 것은 이유와 함께 그대로 적어 줘.
6. 세션 문서의 "세션 결과", docs/README.md의 진행표, 바뀐 설계 문서와 다음 세션 문서를 갱신해 줘.
7. PR을 열고 내가 직접 할 일을 정리해 줘. 병합은 내가 할게.
```

## S14. Android 앱

[세션 문서](S14-android-app.md) · 환경: Windows + Galaxy S20+

```text
Sharely S14 "Android 앱" 세션을 진행해 줘.

먼저 CLAUDE.md와 docs/sessions/S14-android-app.md를 읽고, 이어서 아래 문서를 읽어 줘.
- docs/decisions/0005-android-clipboard.md
- docs/product/feature-matrix.md
- docs/architecture/security.md

목표: React 웹뷰 화면과 Kotlin 네이티브 기능을 합친 Android 앱을 완성한다.

이번 세션에서 특히 중요한 점:
S20+가 USB로 연결되어 있으니 실제 폰에서 확인하면서 진행해 줘. 공유할 때 앱 전체가 열리지 않고 가볍게 끝나는 경험이 중요해. 폰에 있는 예전 Sharely는 서명이 달라 삭제해야 하니 지우기 전에 알려 줘.

진행 방법:
1. 선행 조건이 끝났는지 실제로 확인하고, 빠진 것이 있으면 먼저 알려 줘.
2. 저장소의 현재 코드와 문서를 비교하고, 달라진 라이브러리와 플랫폼 제한은 공식 문서로 다시 확인해 줘.
3. 짧은 구현 계획을 세운 뒤 최신 main에서 `feat/android-app` 브랜치를 만들어 진행해 줘.
4. 세션 문서의 "제외" 항목은 하지 말고, 필요해 보이면 제안만 해 줘.
5. 완료 기준을 하나씩 실제로 검증해 줘. 확인하지 못한 것은 이유와 함께 그대로 적어 줘.
6. 세션 문서의 "세션 결과", docs/README.md의 진행표, 바뀐 설계 문서와 다음 세션 문서를 갱신해 줘.
7. PR을 열고 내가 직접 할 일을 정리해 줘. 병합은 내가 할게.
```

## S15. 아이폰 웹앱

[세션 문서](S15-iphone-web.md) · 환경: MacBook + iOS 시뮬레이터

```text
Sharely S15 "아이폰 웹앱" 세션을 진행해 줘.

먼저 CLAUDE.md와 docs/sessions/S15-iphone-web.md를 읽고, 이어서 아래 문서를 읽어 줘.
- docs/decisions/0006-iphone-web.md
- docs/product/pairing.md
- docs/product/feature-matrix.md
- docs/architecture/security.md

목표: 홈 화면에 설치해 쓰는 아이폰 웹앱을 `app.sharely.stream`에 배포한다.

이번 세션에서 특히 중요한 점:
아이폰에서 안 되는 기능을 되는 것처럼 보이게 하지 말고, 할 수 있는 가장 짧은 방법을 친절하게 안내해 줘. 실제 아이폰에서 내가 눌러야 할 것은 한 단계씩 알려 줘. Android로 접속하면 APK 다운로드 버튼만 보여야 해.

진행 방법:
1. 선행 조건이 끝났는지 실제로 확인하고, 빠진 것이 있으면 먼저 알려 줘.
2. 저장소의 현재 코드와 문서를 비교하고, 달라진 라이브러리와 플랫폼 제한은 공식 문서로 다시 확인해 줘.
3. 짧은 구현 계획을 세운 뒤 최신 main에서 `feat/iphone-web` 브랜치를 만들어 진행해 줘.
4. 세션 문서의 "제외" 항목은 하지 말고, 필요해 보이면 제안만 해 줘.
5. 완료 기준을 하나씩 실제로 검증해 줘. 확인하지 못한 것은 이유와 함께 그대로 적어 줘.
6. 세션 문서의 "세션 결과", docs/README.md의 진행표, 바뀐 설계 문서와 다음 세션 문서를 갱신해 줘.
7. PR을 열고 내가 직접 할 일을 정리해 줘. 병합은 내가 할게.
```

## S16. 배포와 자동 업데이트

[세션 문서](S16-release.md) · 환경: Windows (맥 빌드와 결과 확인은 MacBook)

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

## S17. 랜딩 페이지와 README

[세션 문서](S17-landing.md) · 환경: Windows (맥 화면은 MacBook에서 촬영)

```text
Sharely S17 "랜딩 페이지와 README" 세션을 진행해 줘.

먼저 CLAUDE.md와 docs/sessions/S17-landing.md를 읽고, 이어서 아래 문서를 읽어 줘.
- docs/assets/image-prompts.md
- docs/product/vision.md
- docs/product/feature-matrix.md
- docs/decisions/0007-distribution.md

목표: `sharely.stream`에 실제 앱 화면을 활용한 고품질 소개 페이지를 열고, 같은 인상의 README를 완성한다.

이번 세션에서 특히 중요한 점:
흔한 템플릿처럼 보이지 않게, 로고의 리본이 기기들을 이어 주는 아이디어로 예쁘고 깔끔하게 만들어 줘. 앱 화면은 AI로 만들지 말고 실제 앱을 캡처하거나 녹화해서 써 줘. 첫 화면 디자인을 먼저 보여 주고 확인받은 뒤 나머지를 진행하고, 마지막에 README도 랜딩과 같은 느낌으로 한국어와 영어 모두 예쁘게 작성해 줘.

진행 방법:
1. 선행 조건이 끝났는지 실제로 확인하고, 빠진 것이 있으면 먼저 알려 줘.
2. 저장소의 현재 코드와 문서를 비교하고, 달라진 라이브러리와 플랫폼 제한은 공식 문서로 다시 확인해 줘.
3. 짧은 구현 계획을 세운 뒤 최신 main에서 `feat/landing` 브랜치를 만들어 진행해 줘.
4. 세션 문서의 "제외" 항목은 하지 말고, 필요해 보이면 제안만 해 줘.
5. 완료 기준을 하나씩 실제로 검증해 줘. 확인하지 못한 것은 이유와 함께 그대로 적어 줘.
6. 세션 문서의 "세션 결과", docs/README.md의 진행표, 바뀐 설계 문서와 다음 세션 문서를 갱신해 줘.
7. PR을 열고 내가 직접 할 일을 정리해 줘. 병합은 내가 할게.
```

## S18. 전체 점검과 1.0

[세션 문서](S18-launch.md) · 환경: Windows, MacBook, S20+, iPhone

```text
Sharely S18 "전체 점검과 1.0" 세션을 진행해 줘.

먼저 CLAUDE.md와 docs/sessions/S18-launch.md를 읽고, 이어서 아래 문서를 읽어 줘.
- docs/product/vision.md
- docs/product/feature-matrix.md
- docs/architecture/security.md
- docs/architecture/code-quality.md

목표: 모든 기기 조합과 보안을 점검하고 1.0을 공개한다.

이번 세션에서 특히 중요한 점:
새 기능은 추가하지 말고 문제를 찾는 데 집중해 줘. 확인하지 못한 조합은 통과로 적지 말고 이유와 함께 남겨 줘. 1.0 태그와 릴리스 공개 전에는 결과를 요약해서 확인받아 줘.

진행 방법:
1. 선행 조건이 끝났는지 실제로 확인하고, 빠진 것이 있으면 먼저 알려 줘.
2. 저장소의 현재 코드와 문서를 비교하고, 달라진 라이브러리와 플랫폼 제한은 공식 문서로 다시 확인해 줘.
3. 짧은 구현 계획을 세운 뒤 최신 main에서 `chore/launch-1.0` 브랜치를 만들어 진행해 줘.
4. 세션 문서의 "제외" 항목은 하지 말고, 필요해 보이면 제안만 해 줘.
5. 완료 기준을 하나씩 실제로 검증해 줘. 확인하지 못한 것은 이유와 함께 그대로 적어 줘.
6. 세션 문서의 "세션 결과", docs/README.md의 진행표, 바뀐 설계 문서와 다음 세션 문서를 갱신해 줘.
7. PR을 열고 내가 직접 할 일을 정리해 줘. 병합은 내가 할게.
```

## S19. 붙여넣기 미리보기와 기록 선택

[세션 문서](S19-desktop-paste-preview.md) · 환경: Windows, MacBook

```text
Sharely S19 "붙여넣기 미리보기와 기록 선택" 세션을 진행해 줘.

먼저 CLAUDE.md와 docs/sessions/S19-desktop-paste-preview.md를 읽고, docs/decisions/0004-desktop-hotkeys.md와 Windows·macOS 앱의 기존 단축키, 클립보드 기록, 설정 저장 코드를 확인해 줘. S18b 진행 상태를 확인한 뒤 최신 main에서 feat/desktop-paste-preview 브랜치를 만들어 줘.

1. Windows와 macOS의 Sharely 붙여넣기 단축키를 누르면 화면 중앙에 반투명 모달을 띄워 줘. 텍스트는 본문, 이미지는 썸네일, 파일은 이름을 보여 주고 원래 앱의 입력 위치를 유지해 줘.
2. 단축키를 누른 동안에는 붙여넣기를 보류해 줘. 왼쪽 방향키로 더 최근 항목, 오른쪽 방향키로 더 오래된 항목을 보여 주고 양 끝에서는 선택을 유지해 줘.
3. 단축키를 놓으면 모달을 닫고 선택한 항목을 원래 위치에 정확히 한 번 붙여넣어 줘. 방향키 없이 바로 놓으면 처음 표시한 항목을 사용해 줘.
4. 데스크톱 설정에 ‘붙여넣기 미리보기’ 옵션을 추가해 줘. 새 설치와 기존 버전 업데이트 모두 기본값은 켜짐이고, 사용자가 변경한 값은 재시작 후에도 유지해 줘. 끄면 기존처럼 키를 누르는 즉시 알림과 함께 붙여넣어 줘.
5. 두 OS에서 빠르게 눌렀다 떼기, 길게 누르기, 좌우로 여러 번 이동하기, 빈 기록과 단일 항목, 설정을 끄고 재시작하기를 검증해 줘. 미리본 내용과 실제 붙여넣은 내용이 일치하는지도 확인해 줘.
6. 세션 문서에 플랫폼별 결과와 확인하지 못한 항목의 이유를 기록하고 docs/README.md의 진행표를 갱신해 줘. PR을 열고 남은 실기기 확인 사항을 정리해 줘. 병합은 내가 할게.
```
