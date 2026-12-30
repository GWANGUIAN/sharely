# 0001. 앱과 서버 스택

**상태:** 확정 (2026-12-30)

## 배경
이전 Flutter 앱을 버리고, React 화면을 공유하면서 OS 기능은 깊게 써야 합니다. 디자인 시스템은 Radix, 모노레포는 pnpm + Turborepo가 조건입니다.

## 결정
- PC: Tauri v2
- Android: Capacitor + Kotlin 플러그인
- iPhone: Vite React 웹앱
- 서버: Cloudflare Workers, Durable Objects, D1, R2
- 랜딩: Astro

## 이유
- **Electron 대신 Tauri:** 하루 종일 켜 두는 앱이라 설치 용량과 메모리가 중요합니다. 단축키, 선택 내용 읽기, 상단바는 어느 쪽이든 네이티브 코드가 필요합니다.
- **Tauri 모바일 대신 Capacitor:** 클립보드, 공유, 타일, FCM이 모두 Kotlin 작업이고 Capacitor 쪽이 이 구성에 단순합니다.
- **Durable Objects:** 공간별로 순서와 연결을 한곳에서 관리할 수 있습니다.

## 영향
- 화면 엔진이 WebView2, WKWebView, Android WebView, Safari로 나뉘어 각각 확인해야 합니다.
- Rust와 Kotlin을 함께 관리합니다. 네이티브 코드는 얇게 두고 판단은 `core`에 둡니다.
- Tauri 기본 클립보드 플러그인은 텍스트와 이미지 중심이라 파일 목록은 직접 구현합니다.

## 다시 검토할 조건
S05에서 Tauri로 단축키, 상단바, 스냅 레이아웃 중 하나라도 품질을 맞출 수 없을 때 Electron과 비교합니다.

**S05 결과:** 세 가지 모두 Tauri로 기준을 넘어 그대로 유지합니다. [측정 결과](../research/windows-hotkeys-result.md)
