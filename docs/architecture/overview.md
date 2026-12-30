# 전체 구조

```mermaid
flowchart LR
  subgraph clients[기기]
    W[Windows / macOS<br/>Tauri]
    A[Android<br/>Capacitor + Kotlin]
    I[iPhone 웹앱]
  end
  subgraph cf[Cloudflare]
    R[relay Worker]
    S[(SpaceObject<br/>공간별 1개)]
    P[(PairingObject<br/>연결 코드별 1개)]
    D[(D1<br/>등록키, 공간 목록)]
    B[(R2<br/>암호화된 파일 조각)]
  end
  W & A & I <-->|HTTPS / WebSocket<br/>암호문만| R
  R --- S & P & D & B
  S -->|꺼진 기기| F[FCM] --> A
  S -->|꺼진 기기| WP[Web Push] --> I
```

## 스택
| 영역 | 선택 | 이유 |
|---|---|---|
| 모노레포 | pnpm, Turborepo | 요청 사항. 캐시와 작업 순서 관리 |
| 언어 | TypeScript strict, Rust(PC), Kotlin(Android) | 공용 로직은 TS, OS 기능만 네이티브 |
| UI | React, Radix, Tailwind CSS | 접근성이 갖춰진 부품 위에 자체 디자인 |
| PC | Tauri v2 | 상주 앱에 맞는 작은 용량, 자체 상단바, 업데이트 지원 |
| Android | Capacitor | React 화면 재사용, Kotlin 플러그인으로 네이티브 연결 |
| iPhone | Vite + React 웹앱 | App Store 없이 제공 |
| 서버 | Workers, Hono, Durable Objects, D1, R2 | 공간별 실시간 연결을 한곳에서 처리 |
| 랜딩 | Astro | 정적 페이지와 다국어, 적은 JS |
| 검사 | Biome, Vitest, Playwright | 빠르고 설정이 적음 |

**S02에서 고정한 버전**(2026-12-30). 정확한 값은 `package.json`의 `packageManager`와 `pnpm-workspace.yaml`의 catalog가 기준입니다.

Node 24 이상 · `pnpm 12.31.0` · `turbo 2.11.18` · `typescript 7.1.2` · `vitest 5.1.2` · `zod 4.6.7` · `@biomejs/biome 2.6.12` · `react 19.3.1`

TypeScript 7에는 이전 컴파일러 API가 없습니다. `typescript`를 직접 불러오는 도구를 추가할 때는 7.1의 새 API를 지원하는지 먼저 확인합니다. 지금 쓰는 Biome, Vitest, Turborepo는 문제없이 동작합니다.

**아직 설치하지 않은 도구**입니다. 2026-12-30에 확인한 최신 버전이며, 처음 쓰는 세션에서 다시 확인하고 고정합니다.

`vite 8.4.6`(지금은 Vitest를 통해서만 설치됨) · `tailwindcss 4.3.5` · `radix-ui 1.10.1` · `@tauri-apps/cli 2.13.1` · `@capacitor/core 9.2.1` · `hono 5.0.6` · `wrangler 4.177.0` · `astro 7.5.5`

주 버전이 막 바뀐 도구는 서로 호환되는지 확인하고, 안 맞으면 바로 아래 안정 버전을 쓴 뒤 이유를 남깁니다.

## 텍스트 하나가 이동하는 과정
1. 단축키 → 네이티브 모듈이 선택 내용을 읽음
2. `core`가 항목을 만들고 보호된 내용인지, 크기 제한을 넘는지 판단
3. `crypto`가 공간 키로 암호화
4. `client`가 로컬 전송 큐에 **먼저 저장**한 뒤 전송
5. SpaceObject가 순번을 붙여 저장하고 연결된 기기에 전달
6. 연결되지 않은 기기에는 푸시로 깨움
7. 받은 기기가 풀고 저장한 다음 수신 확인

같은 항목이 두 번 와도 ID로 한 번만 처리합니다.

## 환경
| 환경 | 주소 | 용도 |
|---|---|---|
| local | localhost | 개발, 테스트 |
| preview | workers.dev | PR 확인. 운영 데이터와 분리 |
| production | `*.sharely.stream` | 실제 사용 |

클라이언트 주소는 빌드 설정 한 곳에서만 정합니다.
