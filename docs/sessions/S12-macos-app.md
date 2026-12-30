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
- 측정기(`apps/desktop/src-tauri/examples/measure`)는 Windows 전용입니다. 가상 기기 쪽(`tools/device/scripts/peer.ts`)은 그대로 쓸 수 있습니다.
- 스크롤바는 마우스가 있는 모든 기기에서 앱 모양으로 그립니다. macOS의 자동으로 숨는 스크롤바를 유지할지 정합니다.
- 개발용 앱(`pnpm --filter @sharely/desktop dev`)은 `http://localhost:1420`이라 운영 서버에 연결되지 않습니다. 연결은 설치본이나 이 PC에서 켠 중계 서버로 확인합니다.

## 작업
1. **먼저 검증:** `⌘+Shift+C/V`를 Safari, Chrome, 메모, VS Code, 터미널, Finder, 카카오톡 등에서 50회 측정. 각 앱의 기존 단축키와 겹치는지 기록
2. 변경 번호(`changeCount`)로 복사 완료 판단, 여러 형식 복원
3. 손쉬운 사용 권한: 필요한 이유 → 설정 열기 → 허용 감지 → 바로 사용. 권한이 없을 때의 대안
4. ad-hoc 서명 앱을 새 버전으로 바꿨을 때 권한이 유지되는지 확인하고 해결 방법 탐색
5. 신호등 버튼 유지 상단바, 전체 화면, 여러 데스크톱
6. 메뉴 막대 아이콘(`tray*Template.png`), Dock 표시 설정, 로그인 시 실행. S01의 `app-icon.icns`는 Windows에서 만들어 macOS에서 확인하지 못했으므로 Finder와 Dock에서 모든 크기 확인
7. 키체인, Finder 파일 복사, 알림
8. Apple Silicon과 Intel 지원 범위 결정
9. 배경 이미지가 있는 DMG

## 완료 기준
- [ ] 지원 앱에서 50회 중 49회 이상, 예전 내용 전송 0회
- [ ] 단축키 변경 항목 전부 통과
- [ ] DMG로 설치한 앱에서 권한 허용부터 전송까지 완료
- [ ] 맥 ↔ Windows 양방향 텍스트, 이미지, 파일 전송

## 검증 방법
- `docs/research/macos-hotkeys-result.md` 작성
- 내려받은 파일처럼 격리 표시된 DMG로 첫 실행 확인

## 위험과 대안
- 업데이트마다 권한이 초기화 → 자체 서명 인증서로 신원을 고정하는 방법을 비교하고, 안 되면 안내 화면 제공
- 보안 입력 중에는 단축키가 막힘 → 이유 안내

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

목표: macOS에서 단축키와 권한 흐름을 먼저 검증한 뒤 같은 품질의 앱을 완성한다.

이번 세션에서 특히 중요한 점:
여기는 맥북이야. 제품 코드를 쓰기 전에 단축키와 권한 동작부터 실제 앱에서 검증하고 결과를 보여 줘. 유료 Apple 계정은 없으니 ad-hoc 서명으로 진행해 줘. 손쉬운 사용 권한은 내가 직접 켤 테니 필요한 때 알려 줘.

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
_세션이 끝나면 작성합니다: 완료한 것, 계획과 달라진 것, 확인하지 못한 것, PR 링크._
