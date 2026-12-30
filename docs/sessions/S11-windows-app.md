# S11. Windows 앱

[← S10](S10-features-ui.md) · [세션 목록](README.md) · [S12 →](S12-macos-app.md)

## 목표
단축키, 트레이, 자체 상단바를 갖춘 Windows 앱을 완성한다.

## 작업 환경
Windows · 브랜치 `feat/windows-app`

## 선행 조건
- S05, S10 병합

## 먼저 읽을 문서
- [decisions/0004-desktop-hotkeys.md](../decisions/0004-desktop-hotkeys.md)
- [product/ux.md](../product/ux.md)
- [research/platform-feasibility.md](../research/platform-feasibility.md)
- [research/windows-hotkeys-result.md](../research/windows-hotkeys-result.md)

## S05에서 넘어온 것
- 옮길 모듈(`spikes/windows-hotkeys/src-tauri/src`): `engine.rs`, `clipboard.rs`, `keys.rs`, `process.rs`, `snap.rs`. 측정기 `bin/measure`는 설치본 재측정에 씁니다. 옮긴 뒤 `spikes/windows-hotkeys`를 지웁니다.
- 정식 코드로 옮길 때 `engine.rs`의 측정용 기록(`trace`, `expected`)은 뺍니다. 후크 방식도 옮기지 않습니다.
- 지원 형식: 텍스트, HTML, PNG와 비트맵 이미지, 파일 목록
- 강제 종료 뒤 남은 WebView2 프로세스 때문에 시작하지 못하는 경우(0x800700AA)를 처리합니다.
- 관리자 권한 앱에서 단축키가 전달되는지 확인하고 [UX 문서](../product/ux.md#단축키-복사)의 표시 방법을 정합니다.
- 미검증 앱(Word, Discord, Slack)과 비밀번호 관리자, AltGr 자판, 응답이 느린 앱을 확인합니다.

## S09에서 넘어온 것
- `DatabasePort`, `SecureStorePort`, `FilePort`를 만들고 [계약 테스트](../architecture/client.md#어댑터-계약-테스트)를 통과시킵니다. SQLite 예는 `tools/device/src/node`에 있습니다(정렬 순서 주의).
- 절전 해제와 네트워크 변경을 `LifecyclePort`의 `resumed`, `online`으로 알립니다. 알리지 않아도 최대 40초 안에 다시 연결하지만 10초 기준을 지키려면 필요합니다.
- 데이터베이스는 사용자 전용 폴더에 두고 한 프로세스만 엽니다.

## S10에서 넘어온 것
- 화면은 `openApp(ports)`와 `<SharelyApp>`으로 그립니다. 구현할 어댑터 목록과 주의점은 [공용 화면](../architecture/features.md)에 있습니다.
- **결정할 것:** 결과 표시(`ShortcutHud`)와 빠른 패널(`ShortcutItems`)은 메인 창과 같은 `AppCore`를 씁니다. 별도 웹뷰 창에서는 이 객체를 함께 쓸 수 없고 데이터베이스도 한 곳에서만 열어야 하므로, 창 사이에 상태를 넘기는 방법을 먼저 정합니다.
- 설정용 데이터베이스는 `client`의 것과 따로 만듭니다.
- 창이 숨겨진 채 절전에서 깨면 `resumed` 다음에 `paused`를 보냅니다. 그러지 않으면 앱이 앞에 있다고 보고 알림을 띄우지 않습니다.
- `HotkeyPort.yieldTo`: 지정한 앱이 앞에 있으면 단축키를 그 앱에 넘깁니다. `SelectionPort.replace`: 포커스를 원래 앱에 돌려준 뒤 붙여넣습니다.
- 링크 제목은 Rust에서 읽습니다. 내부 주소와 이동한 주소를 거절하는 조건은 [링크 제목](../architecture/features.md#링크-제목)을 따릅니다.
- CSP의 `img-src`에 `data:`가 필요합니다(이미지 미리보기).
- 트레이로 숨길 때의 첫 안내, 시작 시 실행, 닫기 동작 설정은 `slots.settings`에 넣습니다. 화면은 아직 없습니다.

## 범위
**포함**

- `apps/desktop`과 Windows 네이티브 모듈
- 설치 파일

**제외**

- macOS 동작(S12)
- 자동 업데이트 배포(S16)

## 작업
1. S05 검증 코드를 역할별 Rust 모듈로 정리: 단축키, 선택 내용, 클립보드, 창
2. TS와 Rust 사이 명령을 스키마로 검증하고 Tauri 권한을 최소화
3. 상단바, 창 위치 기억, 트레이 메뉴와 상태 아이콘, 한 번만 실행. 트레이는 작업 표시줄 밝기에 맞춰 `tray*.ico`와 `tray*-light.ico`를 바꾸고, 100~200% 배율에서 맞는 크기가 선택되는지 확인
4. 빠른 패널: 포커스를 돌려준 뒤 붙여넣기
5. 작은 결과 표시 창(포커스를 뺏지 않음)
6. 파일: 탐색기 복사, 끌어놓기, 다운로드 폴더 저장, 이름 충돌 처리, 웹에서 받은 파일 표시
7. 비밀 저장소, 로컬 데이터베이스, 시작 시 실행, 알림
8. 복사하면 자동 공유(기본 꺼짐)
9. macOS에서 채울 자리를 인터페이스로 분리

## 완료 기준
- [x] 설치 파일로 설치한 앱에서 S05 결과표 재통과
- [x] 연결 → 단축키 복사 → 다른 기기 도착 → 단축키 붙여넣기 완료
- [x] 절전 해제 후 10초 이내 재연결
- [x] 유휴 CPU 1% 미만, 메모리 사용량 기록
- [x] 제거하면 시작 프로그램 항목도 사라짐

## 검증 방법
- 개발 실행이 아닌 설치본으로 확인
- PC 앱과 가상 기기로 텍스트, 이미지, 100MB 파일 교환

## 위험과 대안
- WebView2가 뒤에서 느려짐 → 단축키 경로는 Rust에서 완료되게 설계
- SmartScreen 경고 → 설치 안내에 포함

## 다음 세션에 넘길 것
- macOS용 인터페이스 목록
- 설치 파일 생성 명령

## 복사용 프롬프트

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

## 세션 결과
PR: [#18](https://github.com/GWANGUIAN/sharely/pull/18) · 2026-12-31, Windows 11

측정값과 다시 재는 방법은 [Windows 앱 측정](../research/windows-app-result.md)에 있습니다.

**완료한 것**
- `apps/desktop`: Tauri 앱과 Windows 네이티브 모듈(단축키, 선택 내용, 클립보드, 창, 알림, 비밀 저장소, 시작 시 실행). OS별로 채울 자리는 `src-tauri/src/system/mod.rs`
- 트레이, 상단바, 창 위치 기억, 한 번만 실행, 빠른 패널, 결과 표시 창, 끌어놓기, 이름 충돌, "이 PC" 설정
- 실제 Rust 코드를 상대로 돌리는 어댑터 계약 테스트와 CI의 `windows` 작업
- 설치 파일: `pnpm --filter @sharely/desktop installer`
- 스크롤바를 앱 디자인에 맞춤([디자인 시스템](../architecture/design-system.md#컴포넌트))

**완료 기준 확인** (모두 설치한 앱에서)
| 기준 | 결과 |
|---|---|
| S05 결과표 재통과 | 통과. 여섯 앱에서 복사, 붙여넣기, 선택 없음 모두 성공. 횟수는 앱마다 12~20회로 S05보다 적고, 카카오톡과 고대비는 다시 재지 않음 |
| 연결 → 복사 → 도착 → 붙여넣기 | 통과. 창 없이 트레이에만 있을 때 확인 |
| 절전 해제 후 10초 이내 | 통과. 1분 절전 뒤 6.4초에 새 파일이 저장됨. 긴 절전은 확인하지 못함 |
| 유휴 CPU 1% 미만, 메모리 | 코어 하나의 0.18%. 141MB(WebView2 포함) |
| 제거하면 시작 항목도 사라짐 | 통과 |

**넘어온 것의 답**
- 메인 창만 `AppCore`를 갖고, 결과 표시와 빠른 패널 창에는 검증한 상태만 넘깁니다. [작은 창](../architecture/features.md)
- 0x800700AA: 시작할 때 남은 WebView2 프로세스를 정리합니다. 강제 종료 5회 뒤 모두 바로 켜졌습니다.
- 관리자 권한 앱: 단축키를 받으면 키를 보내지 않고 이유를 표시합니다. 실제로 전달되는지는 사용자가 눌러 봐야 합니다([M-19](../manual-tasks.md#m-19-windows-앱-직접-확인)).

**계획과 달라진 것**
- 클립보드는 자동 공유를 켰을 때만 지켜봅니다. 꺼져 있으면 복사할 때마다 읽을 이유가 없습니다.
- 개발용 앱은 운영 중계 서버에 연결되지 않습니다. 서버가 개발용 주소를 거절하기 때문입니다.

**확인하지 못한 것**
- 관리자 권한 앱, 카카오톡, Word, Discord, Slack, 비밀번호 관리자, AltGr 자판, 응답이 느린 앱
- 다른 PC와 Windows 10, 내려받은 설치 파일의 SmartScreen 화면, PC를 다시 켰을 때의 자동 시작
- 새 스크롤바는 설치본의 시작 화면과 Storybook의 두 테마에서 봤습니다. 설정과 빠른 패널에서는 같은 스타일이 적용되지만 따로 캡처하지 않았습니다.

**제안**
- `windows` 작업을 `main`의 필수 조건에 넣기(GitHub 설정)
