# 푸시 도착 측정

[S13](../../docs/sessions/S13-push.md)에서 만든 측정용 코드입니다. 제품 코드가 아니며, 결과는 [푸시 측정 결과](../../docs/research/push-result.md)에 있습니다. `android`는 S14에서, 나머지는 S15에서 지웁니다.

| 위치 | 내용 |
|---|---|
| `check.ts` | 가상 PC가 preview 중계 서버로 항목을 보내고 도착 시간을 잼. 끝나면 공간과 등록키를 정리 |
| `android` | 받은 데이터와 시각만 기록하는 최소 앱. `apps/android/android/app/google-services.json`이 있어야 빌드됨 |
| `web` | 알림을 켜는 페이지와 서비스 워커. `check.ts`가 `localhost:4174`로 보여 줌 |

앱을 빌드합니다. PowerShell 기준입니다.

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

저장소 폴더에서 측정합니다.

```powershell
node spikes/push/check.ts <preview 주소> android
```
```powershell
node spikes/push/check.ts <preview 주소> web
```

## 정리
진짜 Sharely 앱과 패키지 이름이 같고 서명이 달라, 지우지 않으면 진짜 앱이 설치되지 않습니다.

```powershell
adb uninstall app.sharely.android
```
