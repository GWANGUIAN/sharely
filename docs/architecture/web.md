# 아이폰 웹앱

`app.sharely.stream`에서 동작합니다. 코드는 `apps/web`이고, 앱(React), 서비스 워커(`sw`), 접속 기기 확인 Worker(`worker`)로 나뉩니다. 결정은 [0006](../decisions/0006-iphone-web.md)에 있습니다.

## 접속한 기기마다 다른 응답
| 접속 | 응답 |
|---|---|
| Android의 모든 브라우저 | 스크립트 없는 페이지 하나와 APK 버튼. 앱 파일, `sw.js`, 매니페스트는 404 |
| iOS 16.4 미만 | 스크립트 없는 업데이트 안내. 앱의 스크립트는 거기서 시작조차 되지 않음 |
| 그 밖의 iPhone, iPad의 브라우저 | 설치 안내. 앱 안 브라우저와 다른 브라우저에는 Safari로 여는 방법 |
| 홈 화면에서 연 것 | 앱 |
| PC | PC 앱 받기 |

- 위의 두 줄은 Worker가 `User-Agent`와 `Sec-CH-UA-Platform`으로 정하고, 나머지는 페이지가 정합니다. 정적 파일보다 Worker가 먼저 실행됩니다(`run_worker_first`).
- iPad의 Safari는 스스로를 Mac이라고 하므로 서버는 구분하지 못합니다. iOS 16.4 미만의 iPad에는 빈 화면이 나옵니다.
- 설치 안내는 Safari 버전으로 나눕니다: 27 이상은 주소창 왼쪽의 페이지 메뉴, 26은 `…` 버튼, 그 아래와 iPad는 공유 버튼. 새 iOS가 나오면 `src/visitor.ts`와 `install.*` 문구를 확인합니다.
- QR 주소의 `#` 뒤에는 비밀값이 있습니다. 설치한 앱은 볼 수 없으므로 페이지가 열리자마자 주소에서 지웁니다.

## 캐시와 헤더
| 대상 | `Cache-Control` |
|---|---|
| 페이지, `sw.js`, 매니페스트 | `no-cache` |
| `/assets/*` (이름에 해시) | `private, max-age=31536000, immutable` |
| 아이콘 | `private, max-age=86400` |
| Android 페이지, 404, `/healthz`, `/download/*` | `no-store` |

`private`와 `Vary: User-Agent, Sec-CH-UA-Platform, Accept-Language`는 중간 캐시가 두 응답을 섞지 않게 합니다. CSP는 우리 스크립트와 중계 서버만 허용합니다. 스타일은 Radix가 요소에 직접 넣어 `unsafe-inline`이 필요합니다. `http://`는 `https://`로 넘깁니다.

## 다운로드 주소
`/download/android`, `/download/windows`, `/download/macos`는 GitHub 최신 릴리스의 고정된 파일 이름으로 넘깁니다: `Sharely-android.apk`, `Sharely-windows.exe`, `Sharely-macos.dmg`. 파일이 없으면 "아직 받을 수 있는 파일이 없어요"를 보여 줍니다.

## 저장
- 데이터베이스, 받은 파일, 기기 키를 모두 IndexedDB에 둡니다. 기기 키는 꺼낼 수 없는 `CryptoKeyPair` 그대로입니다.
- 받은 파일은 앱 안에 있고, 버튼을 누르면 공유 시트로 저장하거나 넘깁니다. 목록에서 사라진 항목의 파일은 앱을 켤 때 지웁니다.
- 연결된 뒤에는 `navigator.storage.persist()`로 지우지 말아 달라고 요청합니다.

## 업데이트와 오프라인
서비스 워커는 한 버전의 파일을 전부 받아 둔 뒤에만 준비됩니다. 새 버전은 기다렸다가 **앱을 다시 켤 때** 바뀝니다. 쓰는 중에 파일이 섞이지 않고, 옛 버전은 받아 둔 파일로 끝까지 동작합니다. 서비스 워커는 파일 하나입니다. Safari 27 이전에는 나눈 스크립트를 가져오는 서비스 워커의 등록이 사라지는 문제가 있었습니다([27 릴리스 노트](https://developer.apple.com/documentation/safari-release-notes/safari-27-release-notes)).

## 알림
- 푸시를 받으면 항상 같은 일반 문구로 알림을 띄웁니다. 내용은 앱을 열어야 받습니다.
- iOS에서는 홈 화면 웹앱의 `notificationclick`이 오지 않을 때가 있습니다([WebKit 268797](https://bugs.webkit.org/show_bug.cgi?id=268797)). 그래서 알림에 기대지 않고, **앱이 앞으로 올 때마다** 그동안 온 최신 항목을 큰 복사 버튼과 함께 보여 줍니다.
- 앱이 가려지면 연결을 닫습니다. 열어 둔 채 멈추면 푸시가 늦어집니다.
- 설정의 "알림"에는 권한뿐 아니라 Apple에 실제로 연결됐는지도 나옵니다.

## iOS에서 조심할 것
- 상태 표시줄은 `default`를 씁니다. `black-translucent`는 화면 높이를 상태 표시줄만큼 짧게 계산해 아래에 빈 띠가 생깁니다. 이 값은 설치할 때 저장되어 나중에 바꿔도 이미 설치한 사람에게는 적용되지 않습니다.
- 입력칸의 글자가 16px보다 작으면 누를 때 화면이 확대됩니다. `text-input` 토큰을 씁니다.
- 누를 수 있어 보이지 않는 요소에는 `click`이 오지 않습니다. 바깥을 눌러 닫는 배경에는 `cursor: pointer`가 필요합니다.

## 명령
| 명령 | 하는 일 |
|---|---|
| `pnpm --filter @sharely/web dev` | 빌드해서 이 컴퓨터에 띄움. 중계 서버는 `localhost:8787` |
| `pnpm --filter @sharely/web test` | Node와 실제 WebKit에서 테스트. `playwright install webkit`이 필요 |
| `pnpm --filter @sharely/web release` | 운영 배포. `main`에 병합하면 `deploy.yml`이 relay 다음에 실행하므로 보통은 직접 쓰지 않음. `/healthz`가 새 버전으로 답하지 않으면 되돌림 |

빌드는 첫 화면에 필요한 스크립트가 압축 후 200KB를 넘으면 실패합니다.
