# 푸시 도착 측정

[S13](../../docs/sessions/S13-push.md)에서 만든 측정용 코드입니다. 제품 코드가 아니며, 결과는 [푸시 측정 결과](../../docs/research/push-result.md)에 있습니다. S15에서 지웁니다. Android 시험 앱은 S14에서 진짜 앱이 대신하게 되어 지웠습니다.

| 위치 | 내용 |
|---|---|
| `check.ts` | 가상 PC가 preview 중계 서버로 항목을 보내고 도착 시간을 잼. 끝나면 공간과 등록키를 정리 |
| `web` | 알림을 켜는 페이지와 서비스 워커. `check.ts`가 `localhost:4174`로 보여 줌 |

저장소 폴더에서 측정합니다.

```powershell
node spikes/push/check.ts <preview 주소> web
```
