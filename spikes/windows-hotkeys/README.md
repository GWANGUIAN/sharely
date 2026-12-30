# Windows 단축키와 상단바 스파이크

[S05](../../docs/sessions/S05-spike-windows.md)에서 만든 검증용 앱입니다. 제품 코드가 아니며 어디로도 보내지 않습니다. 결과는 [측정 결과](../../docs/research/windows-hotkeys-result.md)에 있습니다.

## 직접 써 보기

저장소 폴더에서 실행합니다. 처음에는 빌드에 시간이 걸립니다.

```powershell
cargo run --release --manifest-path spikes/windows-hotkeys/src-tauri/Cargo.toml
```

- `Ctrl+Shift+C`: 선택한 내용을 이 앱 안에만 저장합니다.
- `Ctrl+Shift+V`: 저장한 내용을 붙여넣고, 원래 클립보드를 되돌립니다.
- `Ctrl+Shift+Space`: 빠른 패널을 엽니다. Enter로 붙여넣습니다.
- 창을 닫으면 끝나고 단축키도 풀립니다.

## 다시 측정하기

측정하는 동안 창이 저절로 열리고 키가 입력됩니다. **키보드나 마우스 버튼을 누르면 멈춥니다.** 앱은 임시 프로필로 열고 시험용 글자만 씁니다. 원래 클립보드는 메모리에만 보관했다가 되돌립니다. Windows 클립보드 기록(Win+V)의 고정하지 않은 항목은 밀려날 수 있습니다.

```powershell
$env:SPIKE_WORK = "$env:TEMP\sharely-spike"; New-Item -ItemType Directory -Force $env:SPIKE_WORK
```
```powershell
cargo run --release --manifest-path spikes/windows-hotkeys/src-tauri/Cargo.toml --bin measure -- core notepad 50
```

앱 이름은 `notepad`, `chrome`, `edge`, `vscode`, `terminal`, `explorer`, `kakaotalk`, `discord`입니다. 카카오톡과 Discord는 실행 후 30초 안에 시험할 입력칸이 있는 창을 앞에 두어야 합니다. Enter는 누르지 않습니다. 네 번째 값으로 `hook`을 주면 키보드 후크 방식으로 측정합니다.

## 구성

| 파일 | 하는 일 |
|---|---|
| `src/engine.rs` | 단축키 등록, 복사와 붙여넣기 절차, 양보할 앱 |
| `src/clipboard.rs` | 모든 형식 보관과 복원, 비밀번호 표시 확인 |
| `src/keys.rs` | 단축키 규칙, 눌린 보조키 처리 |
| `src/snap.rs` | 최대화 버튼 위의 스냅 레이아웃 |
| `src/main.rs` | Tauri 앱 |
| `src/bin/measure/` | 측정 실행기 |
