# Android 클립보드 측정

[S06](../../docs/sessions/S06-spike-mobile.md)에서 만든 측정용 코드입니다. 제품 코드가 아니며, 결과는 [모바일 측정 결과](../../docs/research/mobile-result.md)에 있습니다.

| 폴더 | 내용 |
|---|---|
| `app` | 측정할 앱. 인터넷 권한이 없고, 로그에는 테스트 표식의 번호와 글자 수만 남김 |
| `source` | 에뮬레이터에서 측정 페이지를 띄우는 WebView 앱 |
| `measure` | PC에서 실행하는 측정기와 측정 페이지 |

## 실행
Android Studio에 포함된 Java를 씁니다. PowerShell 기준입니다.

```powershell
$env:JAVA_HOME = "$env:ProgramFiles\Android\Android Studio1\jbr"
```
```powershell
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
```
```powershell
.\gradlew.bat assembleDebug
```
```powershell
adb install -r app\build\outputs\apk\debug\app-debug.apk
```

접근성 서비스는 폰의 설정에서 켭니다. 그다음 측정합니다.

```powershell
node measure\measure.mjs <기기 번호> field 50 552,618 200,740
```
```powershell
node measure\basics.mjs <기기 번호> 231,778 20 write-cold
```

좌표는 기기마다 다릅니다. 화면을 캡처해 툴바의 "복사" 위치를 확인하세요.

## 측정할 때 주의할 점
- `uiautomator dump`는 실행되는 동안 다른 접근성 서비스를 끊습니다. 방식 A를 재는 중에는 쓰지 않습니다.
- 에뮬레이터는 `-no-window`로 켭니다. 창이 있으면 PC와 클립보드를 공유해 결과가 틀려지고 PC 클립보드도 바뀝니다.
- 폰의 클립보드가 테스트 글자로 바뀝니다.

## 정리
```powershell
adb uninstall app.sharely.spike.clipboard
```
```powershell
adb uninstall app.sharely.spike.source
```

앱을 지우면 접근성, 로그 읽기, 다른 앱 위에 표시 권한도 함께 사라집니다.
