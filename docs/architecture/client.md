# 클라이언트 SDK

`@sharely/client`는 모든 앱이 똑같이 쓰는 연결, 동기화, 전송 모듈입니다. DOM, Node, React를 모르며 OS 기능은 `@sharely/platform` 인터페이스로만 씁니다. 메시지 형식은 [프로토콜](protocol.md), 암호화는 [보안](security.md)에 있습니다.

## 시작하기
```ts
import { createSpace, forgetSpace, joinSpace, openClient } from "@sharely/client";
import { createWebTransport, systemClock } from "@sharely/platform";

const ports = {
  relay: {
    transport: createWebTransport("https://relay.sharely.stream"),
    audience: "relay.sharely.stream",
  },
  clock: systemClock,
  random: Math.random,
  database,     // DatabasePort. 이 모듈 전용. 공간을 나가면 비웁니다
  secureStore,  // SecureStorePort
  files,        // FilePort
  lifecycle,    // LifecyclePort. "resumed"와 "online"이 오면 바로 다시 연결합니다
  onProblem: (problem) => {}, // 기다리는 쪽이 없는 문제. 내용과 키는 들어 있지 않습니다
};

const opened = await openClient(ports); // 네트워크 없이도 됩니다
if (!opened.ok) {
  // "no-space"면 처음이므로 createSpace 또는 joinSpace,
  // "damaged"면 저장된 키나 명단을 읽을 수 없으므로 forgetSpace(ports) 뒤 다시 연결
}
const client = opened.value;
client.start();
```

실패는 모두 `Result`로 옵니다. 같은 `database`를 두 프로세스가 동시에 열면 안 됩니다. 같은 기기가 다른 곳에서 연결되면 먼저 있던 쪽은 `{ step: "stopped", reason: "replaced" }`가 되고 스스로 다시 연결하지 않습니다.

### 처음 연결
```ts
await createSpace(ports, { registrationKey, device: { name, kind: "windows" } });

const joining = joinSpace(ports, { from: "123456" /* 또는 QR의 글자 */, device });
joining.state.subscribe(render); // connecting → waiting → (confirming) → joined | failed
await joining.confirm(true);     // 6자리일 때만. "기존 기기에 연결됐다고 나왔나요?"의 답

const invitation = client.invite();
invitation.state.subscribe(render); // preparing → showing → (comparing) → adding → confirming → added | failed
await invitation.choose(pictures);  // 6자리일 때만. 맞는 그림이 없으면 null
```

`createSpace`가 `offline`을 돌려주면 서버에서는 만들어졌을 수도 있습니다. 다시 부르면 **같은 공간**을 요청하므로 등록키를 또 쓰지 않습니다. 이때 기기 이름은 처음 부른 값입니다.

### 상태 구독
`client.connection`, `client.items`, `client.devices`는 `Observable`입니다. `get()`은 바뀌지 않았으면 같은 객체를 주므로 React에서는 그대로 연결합니다.

```ts
const items = useSyncExternalStore(client.items.subscribe, client.items.get);
```

`client.reconnect()`는 다음 시도를 기다리지 않고 바로 연결합니다. 오프라인 안내의 `다시 확인`이 씁니다.

### 보내고 받기
```ts
await client.sendText("…", { targets: [deviceId], sourceApp: "Chrome" }); // 저장되면 항목 ID를 돌려줍니다
await client.sendLink(url, { title });
await client.sendFile(fileSource, { preview });
await client.pause(id); await client.resume(id); await client.retry(id);
await client.download(id);   // 자동으로 받지 않은 큰 파일
await client.readText(id);   // 긴 텍스트 전체. 목록에는 앞부분만 있습니다
await client.remove(id);     // 모든 기기에서 삭제. 보내는 중이면 취소
await client.setPinned(id, true);
await client.updateSettings({ keepMs, autoDownloadBytes });
```

기기 관리는 `rename`, `removeDevice`, `setShortcut`, `leave`, `forget`입니다. 온라인이어야 하고, 연결이 없으면 기다리지 않고 `offline`을 돌려줍니다. `leave`는 서버에서도 나가고, `forget`은 이 기기에서만 지웁니다.

### 복구 코드
```ts
client.recovery.get();                // "off" | "unfinished" | "on"
await client.createRecoveryCode();    // 코드를 한 번만 돌려줍니다. 전 코드는 끝납니다
await client.removeRecoveryCode();
await recoverSpace(ports, { code, device }); // 새 기기에서. 성공하면 openClient로 엽니다
```

- 코드는 저장하지 않고, 서버가 묶음을 받았다고 답한 뒤에만 돌려줍니다. 그 사이에 앱이 꺼지면 이 기기에서 `unfinished`가 됩니다. 아무도 쓸 수 있는 코드를 갖고 있지 않으니 새로 만들게 합니다.
- `recoverSpace`는 전에 있던 기기를 모두 뺍니다. 답을 못 받아 `offline`이 나와도 다시 부르면 됩니다.
- 실패는 `not-a-code`, `code-unknown`(오타, 바뀐 코드, 삭제된 공간), `too-many-tries`, `already-joined` 등으로 나뉩니다.

## 상태
**연결** `disconnected` → `connecting` → `authenticating` → `syncing` → `ready`, 그리고 `stopped`(이유: 닫음, 교체됨, 해제됨, 업데이트 필요 등). `stopped`가 아니면 항상 스스로 다시 연결합니다.

**항목**은 상태를 하나만 가집니다. 여러 불리언으로 나누지 않습니다.

| 방향 | 상태 |
|---|---|
| 보냄 | `uploading`(`waiting`, `running`, `paused`) → `queued` → `sent` |
| 받음 | `offered` → `downloading`(`waiting`, `running`, `paused`) → `received` |
| 둘 다 | `failed`와 이유. 화면은 `canRetry`로 "다시 시도"를 보일지 정합니다 |

`sent.deliveredTo`는 일부 기기가 빠질 수 있습니다. 보낸 기기가 꺼져 있던 동안의 수신 확인은 다시 오지 않습니다. 없다고 실패로 표시하지 않습니다.

## 실패를 다루는 방법
| 상황 | 동작 |
|---|---|
| 앱이 갑자기 꺼짐 | 모든 변경은 먼저 저장하고 보냄. 다시 켜면 큐의 순서대로 계속 |
| 보냈는데 답을 못 받음 | 같은 ID로 다시 보냄. 서버가 하나로 처리 |
| 같은 항목이 두 번 옴 | 만료될 때까지 ID를 기억. 목록에서 지운 뒤에도 무시 |
| 저장하지 못함 | 서버에 받았다고 하지 않고 연결을 끊어 다시 받음 |
| 끊김 | 1초~60초 사이 무작위 지연. `online`이나 `resumed`가 오면 즉시 |
| 절전에서 깨어나 연결이 죽어 있음 | `resumed`면 3초 안에 확인. 신호가 없어도 30초마다 확인하고 10초 안에 답이 없으면 끊음 |
| 대기 중에 키가 바뀜 | 새 키로 다시 암호화. 앞의 항목이 정리된 뒤 다음 것을 보내 순서를 지킴 |
| 서버의 속도 제한 | 서버 한도보다 느리게 스스로 조절 |
| 파일 전송이 끊김 | 서버(올리기)와 기기(받기)에 있는 조각은 건너뜀. 전체 동시 조각은 방향마다 3개 |
| 보내는 중 파일이 바뀜 | 크기나 수정 시각이 다르면 `file-changed`로 멈춤 |

보관 기간이 지난 항목은 한 시간마다 지웁니다. 고정한 항목과 받은 파일은 지우지 않습니다.

## 어댑터 계약 테스트
앱은 `DatabasePort`, `SecureStorePort`, `FilePort`를 구현하고 같은 테스트를 통과해야 합니다. 완성된 예는 [`tools/device`](../../tools/device/test/adapters.test.ts)와, 실제 WebKit에서 도는 [`apps/web`](../../apps/web/test/storage.browser.ts)입니다.

```ts
import { databaseContract, filesContract, secureStoreContract } from "@sharely/testing/contracts";

databaseContract("내 저장소", async () => ({ open: () => openMyDatabase() }));
```

- `open`은 앱을 다시 켠 것처럼 같은 저장소를 다시 엽니다. 테스트마다 빈 저장소를 줍니다.
- `write`는 전부 되거나 전부 안 되어야 하고, 돌아온 뒤에는 앱이 꺼져도 남아야 합니다.
- `list`는 IndexedDB와 같은 UTF-16 순서입니다. SQLite는 순서가 달라 다시 정렬해야 합니다.
- `FileSink.ref`는 완성 전후로 같은 파일을 가리켜야 합니다. 완성 직후 꺼져도 다시 받지 않기 위해서입니다.
- 테스트는 Vitest 안에서 돌아야 합니다. Rust나 Kotlin 구현은 웹뷰 쪽 어댑터를 통해 실제 기기에서 실행하거나, 같은 항목을 그 언어의 테스트로 옮깁니다.

## Android: 화면과 네이티브가 번갈아 쓰기
Android에는 웹뷰의 `client`와 앱이 닫혀 있을 때 일하는 Kotlin 구현이 있습니다. 둘은 같은 데이터베이스를 쓰지만 **동시에 쓰지 않습니다**. 누가 쓸지는 네이티브의 `Ownership`이 정합니다.

- 화면이 앞에 있으면 화면이, 뒤로 가면 네이티브가 씁니다. 넘기기 전에 하던 저장을 마치고, 3초 안에 답이 없으면 네이티브가 가져옵니다. 그 뒤에 화면이 쓰는 것은 거부합니다.
- 화면이 돌려받으면 데이터베이스를 다시 읽습니다.
- 저장 형식을 바꾸면 `apps/android`의 Kotlin 코드(`engine`, `protocol`)도 함께 바꿉니다. 암호화는 `packages/crypto/vectors`로 맞는지 확인합니다.

## 장애 시험 도구
`@sharely/testing`에 가짜 서버(`FakeRelay`), 가짜 시계(`createFakeClock`), 고장 나는 네트워크(`createFaultyNetwork`: 지연, 유실, 끊김, 오프라인, 절전)가 있습니다. 시드가 같으면 같은 순서로 고장 납니다. 가짜 서버와 실제 서버는 같은 `relayContract`를 통과합니다.

## 명령줄 가상 기기
`pnpm device`로 터미널에서 기기를 하나 흉내 냅니다. 앱을 시험할 상대로 씁니다.

```powershell
pnpm device create --as pc
pnpm device invite --as pc
pnpm device join --as phone
pnpm device listen --as phone
pnpm device send "안녕" --as pc
```

- 운영 서버가 기본입니다. 다른 서버는 `--relay <주소>`로 고릅니다.
- 데이터는 `~/.sharely/devices/<서버>/<이름>`에 있고 받은 파일은 그 안의 `received`에 있습니다. **키를 보통 파일로 저장하므로 시험용으로만 씁니다.** 다 쓰면 `leave`로 공간을 지웁니다.
- `pnpm --filter @sharely/device measure <preview|production> <주소> [MiB]`는 도착 시간을 재고, 파일을 5번 끊으며 보낸 뒤 해시와 메모리를 확인합니다. 미리보기는 100MiB까지 됩니다. 등록키와 공간은 끝나면 지웁니다.

## 알려진 제한
- 삭제는 서버가 이벤트를 보관하는 동안만 꺼져 있던 기기에 전달됩니다.
- 6자리 연결에서 새 기기를 명단에 넣은 뒤 실패하면 다시 빼는데, 그때 연결이 끊겨 있으면 목록에 남습니다. 사용자가 기기 목록에서 지울 수 있습니다.
- 항목 내용은 `DatabasePort`에 평문으로 저장됩니다. [보안 설계](security.md#키-보관)를 봅니다.
- 다른 기기에서 복구 코드를 만들다 멈추면 이 기기에는 `unfinished`가 아니라 `on`으로 보입니다. 멈춘 기기만 압니다.
- `client.shortcut`의 토큰은 만들 때 한 번만 보입니다. `turnOff()`는 공간의 토큰을 모두 폐기하고 봉인 키를 명단에서 뺍니다.
- 올리는 동안 메모리를 조각 20개 안팎(Node에서 최대 약 180MiB)까지 씁니다. 파일 크기와는 무관합니다. 메모리가 적은 기기에서 문제가 되면 동시 조각 수(`PARALLEL_CHUNKS`)를 줄입니다.
- 조각 하나의 제한 시간은 5분입니다. 본문이 가끔 느리게 오는 연결을 일찍 끊고 다시 받지는 않습니다.
