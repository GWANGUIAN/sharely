# macOS 단축키 스파이크

[S12](../../docs/sessions/S12-macos-app.md)의 앞부분을 검증한 앱입니다. 제품 코드가 아니며 어디로도 보내지 않습니다. 결과는 [측정 결과](../../docs/research/macos-hotkeys-result.md)에 있습니다.

## 직접 써 보기

저장소 폴더에서 실행합니다. 앱을 빌드해 ad-hoc 서명한 뒤 `~/Applications`에 넣습니다.

```bash
sh spikes/macos-hotkeys/bundle.sh 1
```
```bash
open ~/Applications/Sharely\ Spike.app
```

- 앱에서 **권한 요청**을 누르고 손쉬운 사용을 켭니다. 다시 시작하지 않아도 됩니다.
- `⌘⇧C`: 선택한 내용을 이 앱 안에만 저장합니다.
- `⌘⇧V`: 저장한 내용을 붙여넣고, 원래 클립보드를 되돌립니다.
- 다시 빌드하면 권한이 초기화됩니다. 손쉬운 사용 목록에서 항목을 `−`로 지우고 다시 켭니다. 두 번째 값으로 코드 서명 인증서의 SHA-1을 주면 유지됩니다.

다 쓴 뒤에는 앱과 `~/Library/Caches/stream.sharely.spike.mac` 폴더, 손쉬운 사용 목록의 항목을 지웁니다.

## 다시 측정하기

측정하는 동안 창이 저절로 열리고 키가 입력됩니다. **키보드나 마우스 버튼을 누르면 멈춥니다.** 원래 클립보드는 메모리에만 보관했다가 되돌립니다. 클립보드 기록 앱에는 시험용 글자가 남을 수 있습니다.

```bash
open -W ~/Applications/Sharely\ Spike.app --args measure core safari 50
```

결과는 `~/Library/Caches/stream.sharely.spike.mac/core-safari.json`에 저장됩니다.

- 앱: `safari`, `chrome`, `notes`, `vscode`, `terminal`, `finder`, `kakaotalk`
- `core` 대신 `strategies`(키를 보내는 방식 비교), `held`(누른 채 이어 쓰기), `secure`와 `password`(보안 입력), `originals`(실제 앱이 만든 원본 복원)를 쓸 수 있습니다.
- 카카오톡은 90초 안에 빈 입력칸을 클릭해야 시작합니다. Enter는 누르지 않습니다.
- 메모는 새 메모를 만들어 씁니다. 끝나면 비워 두며, 중간에 멈추면 직접 지워야 할 수 있습니다.

권한이 필요 없는 확인은 빌드한 파일로 바로 실행합니다.

```bash
spikes/macos-hotkeys/src-tauri/target/release/spike formats
```
```bash
spikes/macos-hotkeys/src-tauri/target/release/spike probe
```

## 구성

| 파일 | 하는 일 |
|---|---|
| `src/engine.rs` | 복사와 붙여넣기 절차 |
| `src/pasteboard.rs` | 모든 형식 보관과 복원, 요청받을 때 주는 방식 |
| `src/keys.rs` | 단축키 등록, 키를 보내는 방식 |
| `src/access.rs` | 손쉬운 사용 권한, 보안 입력, 앞에 있는 앱 |
| `src/ffi.rs` | Carbon, CoreGraphics, 손쉬운 사용 함수 선언 |
| `src/measure.rs` | 측정 실행기 |
| `bundle.sh` | 앱 만들기와 서명 |
