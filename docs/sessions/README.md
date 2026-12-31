# 세션 문서

## 사용 방법
1. 진행할 세션 문서의 **선행 조건**을 확인합니다. 사용자가 할 일은 [직접 할 작업](../manual-tasks.md)에 있습니다.
2. 새 Claude Code 세션을 열고 문서 아래쪽의 **복사용 프롬프트**를 붙여 넣습니다. 프롬프트만 모아 보려면 [프롬프트 모음](prompts.md)을 엽니다.
3. PR을 확인하고 병합한 뒤 다음 세션으로 넘어갑니다.

진행 상태는 [진행표](../README.md#진행표)에서 관리합니다.

## 목록
| 세션 | 제목 | 환경 | 목표 |
|---|---|---|---|
| [S01](S01-brand-assets.md) | 이미지와 브랜드 자산 | Windows | 기존 로고를 벡터로 옮기고 모든 앱이 쓸 아이콘을 만든다. 생성 이미지가 있으면 검수하고 정리한다. |
| [S02](S02-monorepo.md) | 모노레포와 CI | Windows | pnpm과 Turborepo로 작업 공간을 만들고, 이후 세션이 바로 코드를 쓸 수 있는 검사 환경을 갖춘다. |
| [S03](S03-design-system.md) | 디자인 시스템 | Windows | 이전 앱의 색과 분위기를 이어받아 Radix 기반의 깔끔한 컴포넌트 패키지를 만든다. |
| [S04](S04-ux-prototype.md) | UX 프로토타입 | Windows | 실제 기능을 만들기 전에 핵심 흐름을 눌러 보며 사용성을 확정한다. |
| [S05](S05-spike-windows.md) | Windows 단축키와 상단바 검증 | Windows | 제품을 만들기 전에 `Ctrl+Shift+C/V`와 자체 상단바가 실제 앱들에서 믿을 만하게 동작하는지 확인한다. |
| [S06](S06-spike-mobile.md) | Android와 iPhone 제약 검증 | Windows + Galaxy S20+ + iPhone | Android 자동 클립보드 공유와 아이폰 공유 방법의 채택 여부를 실제 기기로 결정한다. |
| [S06b](S06b-spike-iphone.md) | 아이폰 웹앱 제약 검증 | **MacBook** (맥에서 Claude Code 실행) | 맥북의 iOS 시뮬레이터로 확인할 수 있는 아이폰 제약을 확인하고, 실제 iPhone에서만 알 수 있는 것을 구분해 남긴다. |
| [S07](S07-protocol-crypto.md) | 프로토콜, 암호화, 코어 | Windows | 모든 앱과 서버가 공유할 데이터 형식과 암호화를 순수 TypeScript로 확정한다. |
| [S08](S08-relay.md) | 중계 서버와 기기 연결 | Windows | 등록키로 공간을 만들고 기기를 연결해 암호화된 항목과 파일을 전달하는 서버를 배포한다. |
| [S09](S09-client-sdk.md) | 클라이언트 SDK와 파일 전송 | Windows | 모든 앱이 똑같이 쓰는 연결, 동기화, 전송 모듈을 만들고 여러 기기 상황에서 검증한다. |
| [S10](S10-features-ui.md) | 공용 화면 | Windows | 승인된 프로토타입을 실제 데이터와 연결된 공용 화면으로 만든다. |
| [S11](S11-windows-app.md) | Windows 앱 | Windows | 단축키, 트레이, 자체 상단바를 갖춘 Windows 앱을 완성한다. |
| [S12](S12-macos-app.md) | macOS 앱 | **MacBook** (맥에서 Claude Code 실행) | macOS에서 단축키와 권한 흐름을 먼저 검증한 뒤 같은 품질의 앱을 완성한다. |
| [S13](S13-push.md) | 알림 서버 | Windows | 앱이 꺼진 Android와 아이폰에도 새 항목을 알린다. |
| [S14](S14-android-app.md) | Android 앱 | Windows + Galaxy S20+ | React 웹뷰 화면과 Kotlin 네이티브 기능을 합친 Android 앱을 완성한다. |
| [S15](S15-iphone-web.md) | 아이폰 웹앱 | MacBook + iOS 시뮬레이터 | 홈 화면에 설치해 쓰는 아이폰 웹앱을 `app.sharely.stream`에 배포한다. |
| [S16](S16-release.md) | 배포와 자동 업데이트 | Windows (맥 빌드와 결과 확인은 MacBook) | 버전 태그 하나로 서버, 웹앱, 설치 파일을 안전하게 배포한다. |
| [S17](S17-landing.md) | 랜딩 페이지와 README | Windows (맥 화면은 MacBook에서 촬영) | `sharely.stream`에 실제 앱 화면을 활용한 고품질 소개 페이지를 열고, 같은 인상의 README를 완성한다. |
| [S18](S18-launch.md) | 전체 점검과 1.0 | Windows, MacBook, S20+, iPhone | 모든 기기 조합과 보안을 점검하고 1.0을 공개한다. |
| [S18b](S18b-launch-verification.md) | 남은 실기기 검증과 공개 | Windows, MacBook, S20+, iPhone | 미검증 조합과 공개 승인 |
| [S19](S19-desktop-paste-preview.md) | 붙여넣기 미리보기와 기록 선택 | Windows, MacBook | 단축키를 누른 채 기록을 고르고 키를 놓으면 붙여넣는다. |

## 순서
```mermaid
flowchart LR
  S01 --> S02 --> S03 --> S04 --> S10
  S02 --> S05 --> S11
  S02 --> S06 --> S14
  S06 --> S07
  S02 --> S07 --> S08 --> S09 --> S10
  S08 --> S13
  S10 --> S11 --> S12 --> S16
  S10 --> S14 --> S16
  S10 --> S15 --> S16
  S06 --> S06b --> S07
  S06b --> S15
  S13 --> S14
  S13 --> S15
  S16 --> S17 --> S18 --> S18b --> S19
```

번호 순서대로 진행하면 됩니다. S06b에서 채택한 단축어의 봉인을 S07에서 만들므로 S06b를 먼저 병합합니다. 시간을 줄이고 싶을 때만 아래 묶음을 동시에 진행하세요.

- S03과 S05: 서로 다른 폴더를 쓰지만 `pnpm-lock.yaml`이 겹칠 수 있습니다. 먼저 끝난 쪽을 병합한 뒤 나머지를 맞춥니다.
- S14와 S15: S13이 끝난 뒤 가능합니다. 공용 화면(`features`)을 고칠 일이 생기면 한쪽에서만 고칩니다.

## 중간 확인 지점
| 시점 | 확인할 것 | 결과가 나쁘면 |
|---|---|---|
| S04 뒤 | 흐름이 정말 쉬운가 | S10 전에 다시 설계 |
| S05 뒤 | 단축키를 믿을 수 있는가 | 기본 조합이나 스택 변경 |
| S06 뒤 | 자동 공유를 약속할 수 있는가 | 기능표에서 제외 |
| S09 뒤 | 끊겨도 잃어버리지 않는가 | 앱 개발 전에 수정 |
| S12 뒤 | 업데이트 후에도 권한이 유지되는가 | 서명 방식 재검토 |

## 한 세션이 너무 커지면
S08, S10, S14는 범위가 큽니다. 문맥이 부족해지면 완료한 부분까지 PR로 정리하고, 문서에 남은 작업을 적은 뒤 `S08b`처럼 이어서 진행합니다.
