# Sharely 문서

## 지금 할 일

1. [S18 점검표](research/launch-checklist.md)의 실기기 조합과 첫 사용자 연결 시간을 기록합니다.
2. [후속 점검](sessions/S18b-launch-verification.md)에서 남은 보안 공지와 공개 전 결정을 확인합니다.

## 문서 지도

| 영역 | 문서 |
|---|---|
| 제품 | [방향과 범위](product/vision.md) · [UX 설계](product/ux.md) · [기기 연결](product/pairing.md) · [기기별 기능표](product/feature-matrix.md) |
| 구조 | [전체 구조](architecture/overview.md) · [패키지](architecture/packages.md) · [디자인 시스템](architecture/design-system.md) · [프로토콜](architecture/protocol.md) · [보안](architecture/security.md) · [중계 서버](architecture/relay.md) · [클라이언트 SDK](architecture/client.md) · [공용 화면](architecture/features.md) · [아이폰 웹앱](architecture/web.md) · [소개 페이지](architecture/landing.md) · [배포와 업데이트](architecture/release.md) · [코드 품질](architecture/code-quality.md) |
| 결정 | [결정 기록](decisions/README.md) |
| 조사 | [플랫폼 가능 여부](research/platform-feasibility.md) · [Windows 단축키 측정](research/windows-hotkeys-result.md) · [Windows 앱 측정](research/windows-app-result.md) · [macOS 단축키 측정](research/macos-hotkeys-result.md) · [macOS 앱 측정](research/macos-app-result.md) · [Android 클립보드 측정](research/mobile-result.md) · [아이폰 웹앱 측정](research/iphone-result.md) · [푸시 측정](research/push-result.md) |
| 이미지 | [이미지 목록과 프롬프트](assets/image-prompts.md) |
| 이전 앱 | [디자인 값과 교훈](reference/legacy-app.md) |
| 진행 | [세션 문서](sessions/README.md) · [프롬프트 모음](sessions/prompts.md) · [직접 할 작업](manual-tasks.md) |

내용이 서로 다르면 **결정 기록 → 구조/제품 문서 → 세션 문서** 순으로 우선합니다. 다른 점을 발견하면 같은 PR에서 고칩니다.

## 진행표

| 세션 | 상태 | PR |
|---|---|---|
| S00 초기화와 계획 | 완료 | |
| [S01 이미지와 브랜드 자산](sessions/S01-brand-assets.md) | 완료 | [#1](https://github.com/GWANGUIAN/sharely/pull/1) |
| [S02 모노레포와 CI](sessions/S02-monorepo.md) | 완료 | [#2](https://github.com/GWANGUIAN/sharely/pull/2), [#3](https://github.com/GWANGUIAN/sharely/pull/3) |
| [S03 디자인 시스템](sessions/S03-design-system.md) | 완료 | [#6](https://github.com/GWANGUIAN/sharely/pull/6) |
| [S04 UX 프로토타입](sessions/S04-ux-prototype.md) | 완료 | [#7](https://github.com/GWANGUIAN/sharely/pull/7) |
| [S05 Windows 단축키와 상단바 검증](sessions/S05-spike-windows.md) | 완료 | [#8](https://github.com/GWANGUIAN/sharely/pull/8) |
| [S06 Android와 iPhone 제약 검증](sessions/S06-spike-mobile.md) | 완료(Android만) | [#9](https://github.com/GWANGUIAN/sharely/pull/9) |
| [S06b 아이폰 웹앱 제약 검증](sessions/S06b-spike-iphone.md) | 완료(시뮬레이터) | [#10](https://github.com/GWANGUIAN/sharely/pull/10) |
| [S07 프로토콜, 암호화, 코어](sessions/S07-protocol-crypto.md) | 완료 | [#11](https://github.com/GWANGUIAN/sharely/pull/11) |
| [S08 중계 서버와 기기 연결](sessions/S08-relay.md) | 완료 | [#12](https://github.com/GWANGUIAN/sharely/pull/12) |
| [S09 클라이언트 SDK와 파일 전송](sessions/S09-client-sdk.md) | 완료 | [#13](https://github.com/GWANGUIAN/sharely/pull/13) |
| [S10 공용 화면](sessions/S10-features-ui.md) | 완료 | [#14](https://github.com/GWANGUIAN/sharely/pull/14), [#16 복구 코드](https://github.com/GWANGUIAN/sharely/pull/16) |
| [S11 Windows 앱](sessions/S11-windows-app.md) | 완료 | [#18](https://github.com/GWANGUIAN/sharely/pull/18) |
| [S12 macOS 앱](sessions/S12-macos-app.md) | 완료(Windows와의 전송, macOS 27 미확인) | [#17 검증](https://github.com/GWANGUIAN/sharely/pull/17), [#20](https://github.com/GWANGUIAN/sharely/pull/20) |
| [S13 알림 서버](sessions/S13-push.md) | 완료(iPhone 미검증) | [#21](https://github.com/GWANGUIAN/sharely/pull/21) |
| [S14 Android 앱](sessions/S14-android-app.md) | 완료(운영 서버 연결 등 일부 미확인) | [#22](https://github.com/GWANGUIAN/sharely/pull/22) |
| [S15 아이폰 웹앱](sessions/S15-iphone-web.md) | 완료(시뮬레이터, 실제 iPhone 미확인) | [#25](https://github.com/GWANGUIAN/sharely/pull/25) |
| [S16 배포와 자동 업데이트](sessions/S16-release.md) | 진행 중(코드 완료, 첫 릴리스와 실제 업데이트 확인 남음) | [#26](https://github.com/GWANGUIAN/sharely/pull/26) |
| [S17 랜딩 페이지와 README](sessions/S17-landing.md) | 병합·운영 배포 완료, 실제 기기 확인 남음 | [#28](https://github.com/GWANGUIAN/sharely/pull/28) |
| [S18 전체 점검과 1.0](sessions/S18-launch.md) | 점검 중, 실기기·높음 공지·공개 승인 남음 | [#31](https://github.com/GWANGUIAN/sharely/pull/31) |
| [S19 붙여넣기 미리보기와 기록 선택](sessions/S19-desktop-paste-preview.md) | 완료 | [#35](https://github.com/GWANGUIAN/sharely/pull/35) |
