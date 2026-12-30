# S12. macOS 앱

[← S11](S11-windows-app.md) · [세션 목록](README.md) · [S13 →](S13-push.md)

## 목표
macOS에서 단축키와 권한 흐름을 먼저 검증한 뒤 같은 품질의 앱을 완성한다.

## 작업 환경
**MacBook** (맥에서 Claude Code 실행) · 브랜치 `feat/macos-app`

## 선행 조건
- S11 병합
- [M-12 맥북 준비](../manual-tasks.md#m-12-맥북-준비)
- 이미지 A-05: `packages/brand/generated/dmg-background@2x.png`. 1320×800과 660×400으로 줄여 씀

## 먼저 읽을 문서
- [decisions/0004-desktop-hotkeys.md](../decisions/0004-desktop-hotkeys.md)
- [decisions/0007-distribution.md](../decisions/0007-distribution.md)
- [product/ux.md](../product/ux.md)

## 범위
**포함**

- macOS 네이티브 모듈
- 상단바, 메뉴 막대, DMG

**제외**

- 유료 서명과 공증(자리만 준비)

## S04에서 넘어온 것
- 단축키 화면은 Windows 표기(`Ctrl`, `Alt`)만 있습니다. `⌘`, `⌥` 표기와 macOS용 함께 누를 키 선택지를 정합니다. 관련 코드: `packages/features/src/shortcuts/shortcut.ts`

## S10에서 넘어온 것
- 단축키 화면은 여전히 Windows 표기만 있습니다. `Modifier`는 `Ctrl`, `Alt`, `Shift`이고 저장된 설정도 이 값만 받으므로 `Meta`를 함께 추가합니다.
- S11에서 만든 어댑터의 macOS 구현을 채웁니다. 목록은 [공용 화면](../architecture/features.md#앱이-구현할-어댑터)에 있습니다.

## S11에서 넘어온 것
- **macOS에서 채울 것:** `apps/desktop/src-tauri/src/system/mod.rs`의 표가 인터페이스 목록입니다. 같은 이름의 `system/macos` 모듈을 만들면 나머지(`app.rs`, `requests.rs`, `data.rs`, `files.rs`, `store.rs`, 화면)는 그대로 씁니다. 지금은 Windows가 아니면 컴파일을 멈춥니다.
- TS 쪽은 `src/ports.ts`의 기기 종류(`windows`), `src/window/title-bar.tsx`(신호등 버튼으로 대체), `src/window/computer-settings.tsx`의 문구("이 PC")를 나눕니다.
- 어댑터 계약 테스트는 `test/contracts.test.ts`의 조건(`win32`)에 macOS를 추가하면 같은 테스트가 돕니다.
- 설치 파일: `pnpm --filter @sharely/desktop installer`. DMG는 `tauri.conf.json`의 `bundle.targets`에 추가합니다.
- 운영 중계 서버는 macOS 웹뷰의 주소(`tauri://localhost`)를 이미 허용합니다.
- 측정기(`apps/desktop/src-tauri/examples/measure`)는 S11에서 Windows 전용이었고, S12에서 macOS용을 더했습니다. 가상 기기 쪽(`tools/device/scripts/peer.ts`)은 그대로 쓸 수 있습니다.
- 스크롤바는 마우스가 있는 모든 기기에서 앱 모양으로 그립니다. macOS의 자동으로 숨는 스크롤바를 유지할지 정합니다.
- 개발용 앱(`pnpm --filter @sharely/desktop dev`)은 `http://localhost:1420`이라 운영 서버에 연결되지 않습니다. 연결은 설치본이나 이 PC에서 켠 중계 서버로 확인합니다.

## 먼저 검증한 결과
2026-12-31, 브랜치 `spike/macos-hotkeys`. S11과 동시에 진행하려고 작업 1~4 중 검증만 했습니다. 수치는 [측정 결과](../research/macos-hotkeys-result.md)에 있습니다. 완료 기준은 제품 앱으로 확인해야 하므로 체크하지 않았습니다.

**끝난 것**
- Safari, Chrome, 메모, VS Code, 터미널, Finder, 카카오톡에서 복사, 붙여넣기, 선택 없음 각각 50/50. 예전 내용 전송 0회
- 변경 번호로 복사 완료 판단, 여러 형식 복원
- 권한 요청 → 설정 열기 → 허용 감지 → 다시 시작하지 않고 사용. 권한이 없어도 단축키는 도착
- 보안 입력 중에도 단축키가 동작. 아래 "위험과 대안"의 예상과 다름
- ad-hoc 서명은 새 버전에서 권한이 풀리고, 같은 자체 서명 인증서는 유지됨

**남은 것**
- **macOS 27에서 다시 확인(가장 중요).** 27.3은 손쉬운 사용을 앱별로 허용할 수 있고, 27.2부터 클립보드 접근 확인이 기본으로 켜졌을 수 있습니다. 이번 맥은 26.6.2였습니다.
- 배포용 자체 서명 인증서 만들기([M-18](../manual-tasks.md#m-18-macos-서명-인증서)). 서명 방식은 [결정 0007](../decisions/0007-distribution.md#macos는-자체-서명-인증서로-신원-고정)에서 확정
- 자체 서명 인증서로 서명한 앱을 내려받았을 때의 첫 실행 확인
- 양보하기, 단축키 변경, 이미지 붙여넣기, 한글 조합 중 사용, 비밀번호 관리자, 다른 자판
- 권한이 없을 때의 대안 흐름과 화면
- 작업 5~9 전부

**옮길 모듈**(`spikes/macos-hotkeys/src-tauri/src`)

| 파일 | 옮길 것 | 빼거나 바꿀 것 |
|---|---|---|
| `engine.rs` | 복사와 붙여넣기 절차 | S11의 공통 구조에 맞춤. 측정용 값(`type_steps`, `reads`) |
| `pasteboard.rs` | 전부 | `accessBehavior`는 메인 스레드에서만 호출 |
| `keys.rs` | `hotkey`, `Way::ToPid` | 나머지 방식과 사람 흉내 함수 |
| `access.rs` | 전부 | macOS 27.3에서는 앞에 있는 앱별로 확인 |
| `ffi.rs` | 쓰는 함수만 | 보안 입력을 켜고 끄는 함수, 이벤트 탭 |

`measure.rs`와 `bundle.sh`는 제품 앱을 다시 측정할 때 씁니다. 옮긴 뒤 `spikes/macos-hotkeys`를 지웁니다.

**다른 문서와 코드에 대한 제안**(S11과 겹쳐 고치지 않음)
- [UX 설계](../product/ux.md#단축키-설정)의 "다른 앱과 겹치면 알려 주고"는 macOS에서 할 수 없습니다. 알려진 충돌 목록으로 안내합니다.
- 단축키 등록 오류에 "겹침을 알 수 없음"을 표현할 수 있어야 합니다.
- "권한 없음"과 "클립보드 접근 거부"를 "선택 없음"과 다른 결과로 다룹니다.
- 충돌 뒤 시작할 때 macOS가 창 복원을 묻지 않도록 끕니다.
- `docs/README.md`의 문서 지도에 macOS 측정 결과를 추가합니다.

## 작업
1. **먼저 검증:** `⌘+Shift+C/V`를 Safari, Chrome, 메모, VS Code, 터미널, Finder, 카카오톡 등에서 3회 측정. 각 앱의 기존 단축키와 겹치는지 기록
2. 변경 번호(`changeCount`)로 복사 완료 판단, 여러 형식 복원
3. 손쉬운 사용 권한: 필요한 이유 → 설정 열기 → 허용 감지 → 바로 사용. 권한이 없을 때의 대안
4. ad-hoc 서명 앱을 새 버전으로 바꿨을 때 권한이 유지되는지 확인하고 해결 방법 탐색
5. 신호등 버튼 유지 상단바, 전체 화면, 여러 데스크톱
6. 메뉴 막대 아이콘(`tray*Template.png`), Dock 표시 설정, 로그인 시 실행. S01의 `app-icon.icns`는 Windows에서 만들어 macOS에서 확인하지 못했으므로 Finder와 Dock에서 모든 크기 확인
7. 키체인, Finder 파일 복사, 알림
8. Apple Silicon과 Intel 지원 범위 결정
9. 배경 이미지가 있는 DMG

## 완료 기준
- [x] 지원 앱에서 3회 모두 성공, 예전 내용 전송 0회
- [ ] 단축키 변경 항목 전부 통과
- [x] DMG로 설치한 앱에서 권한 허용부터 전송까지 완료
- [ ] 맥 ↔ Windows 양방향 텍스트, 이미지, 파일 전송

## 검증 방법
- `docs/research/macos-hotkeys-result.md` 작성
- 내려받은 파일처럼 격리 표시된 DMG로 첫 실행 확인

## 위험과 대안
- 업데이트마다 권한이 초기화 → 같은 자체 서명 인증서로 서명해 해결. 인증서를 바꾸게 되면 다시 켜는 방법을 안내
- ~~보안 입력 중에는 단축키가 막힘 → 이유 안내~~ macOS 26.6.2에서는 막히지 않음. 27에서 다시 확인

## 다음 세션에 넘길 것
- DMG 생성 명령
- CI에서 필요한 서명 설정

## 복사용 프롬프트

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

## 세션 결과
PR: [#20](https://github.com/GWANGUIAN/sharely/pull/20) · 2026-12-31, macOS 26.6.2

측정값과 다시 재는 방법은 [macOS 앱 측정](../research/macos-app-result.md)에 있습니다.

**완료한 것**
- `apps/desktop/src-tauri/src/system/macos`: 단축키, 선택 내용, 클립보드, 권한, 창, 메뉴, 알림, 키체인, 로그인 시 시작
- Mac 표기의 단축키 화면(`⇧⌘`, `⌃⌥`, `⌃⌘`), 권한 안내 카드, 권한이 없거나 클립보드가 막혔을 때의 표시와 대안
- 신호등 버튼을 유지하는 상단바, 전체 화면, 메뉴 막대, Dock 표시 설정
- 자체 서명 인증서를 만드는 스크립트와 그것으로 서명하는 DMG(`pnpm --filter @sharely/desktop installer`)
- CI의 `desktop` 작업이 Windows와 macOS에서 모두 돎
- `spikes/macos-hotkeys` 삭제

**완료 기준 확인** (모두 DMG로 설치한 앱에서)
| 기준 | 결과 |
|---|---|
| 지원 앱에서 3회 모두 성공, 예전 내용 전송 0회 | 통과. 7개 앱. Chrome과 VS Code는 50회, 터미널은 10회 |
| 단축키 변경 항목 전부 통과 | **일부.** 함께 누를 키 변경과 이전 조합 해제는 통과. 양보하기와 하나씩 직접 정하기는 확인하지 못함 |
| 권한 허용부터 전송까지 | 통과. 격리 표시된 DMG로 시작 |
| 맥 ↔ Windows 양방향 전송 | **확인하지 못함.** 명령줄 가상 기기로 대신함. 텍스트와 파일은 양방향, 이미지는 받는 쪽만 |

**계획과 달라진 것**
- 측정 횟수 기준을 50회 중 49회에서 3회로 줄였습니다(사용자 결정). 드문 실패는 찾지 못합니다.
- 다른 앱과 겹치는 단축키는 macOS가 알려 주지 않아, 흔히 겹치는 앱을 안내합니다.
- Apple Silicon만 지원합니다([결정 0007](../decisions/0007-distribution.md#macos는-apple-silicon-macos-14-이상)).

**확인하지 못한 것**
- macOS 27. 문서와 SDK로 확인한 규칙에 맞춰 만들었지만 실행해 보지 못했습니다.
- 알림, 메뉴 막대, 로그인할 때 시작, 여러 데스크톱은 사용자가 확인합니다([M-21](../manual-tasks.md#m-21-macos-앱-직접-확인)).
- 나머지는 [측정 결과](../research/macos-app-result.md#확인하지-못한-것)에 있습니다.

**제안**
- `desktop` 작업을 `main`의 필수 조건에 넣기(GitHub 설정)
