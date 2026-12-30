# S16. 배포와 자동 업데이트

[← S15](S15-iphone-web.md) · [세션 목록](README.md) · [S17 →](S17-landing.md)

## 목표
버전 태그 하나로 서버, 웹앱, 설치 파일을 안전하게 배포한다.

## 작업 환경
Windows (맥 결과 확인은 MacBook) · 브랜치 `ci/release`

## 선행 조건
- S11, S12, S14, S15 병합
- [M-06](../manual-tasks.md#m-06-cloudflare-api-토큰), [M-10](../manual-tasks.md#m-10-android-배포-서명키), [M-13](../manual-tasks.md#m-13-업데이트-서명키), [M-18](../manual-tasks.md#m-18-macos-서명-인증서)

## 먼저 읽을 문서
- [decisions/0007-distribution.md](../decisions/0007-distribution.md)
- [architecture/relay.md](../architecture/relay.md)
- [architecture/code-quality.md](../architecture/code-quality.md)

## 범위
**포함**

- 배포 워크플로, 버전 관리, 업데이트
- 다운로드 고정 주소

**제외**

- 스토어 출시
- 유료 서명

## S12에서 넘어온 것
- DMG는 `pnpm --filter @sharely/desktop installer`로 만듭니다(`apps/desktop/scripts/installer.mjs`). 키체인에 `Sharely` 인증서가 있으면 그것으로 서명하고, 없으면 경고한 뒤 ad-hoc으로 서명합니다. **CI에서는 ad-hoc이면 실패하게 해야 합니다.** 그대로 배포하면 사용자의 손쉬운 사용 권한이 풀립니다.
- CI에서 필요한 비밀값은 `.p12` 파일과 그 비밀번호입니다([M-18](../manual-tasks.md#m-18-macos-서명-인증서)). 임시 키체인에 넣고, 끝나면 지웁니다. 신뢰 설정 없이도 서명됩니다.
- 유료 인증서가 생기면 `APPLE_SIGNING_IDENTITY`와 공증용 환경 변수를 넣는 것으로 바뀝니다. 신원이 바뀌므로 권한을 한 번 다시 켜야 합니다.

## 작업
1. 버전 하나로 모든 앱 관리, 변경 기록 자동 생성
2. `v*` 태그: 검사 → Windows, macOS, Android 병렬 빌드 → 서명 → 초안 릴리스 → 확인 → 공개
3. relay와 웹앱은 `main` 병합 시 배포, 앱보다 서버를 먼저 배포
4. 파일 해시와 출처 증명 첨부
5. Tauri 업데이트 정보 파일과 서명, 앱 안 업데이트 화면. 전송 중에는 설치하지 않음
6. Android 최신 버전 정보와 최소 지원 버전
7. `/download/windows|macos|android` 고정 주소. 랜딩 전까지 임시 연결
8. Apple과 Windows 인증서가 있으면 정식 서명하는 조건 준비
9. 되돌리는 절차 문서
10. 가능한 작업은 Cloudflare API 토큰 대신 더 짧은 수명의 인증이 지원되는지 확인

## 완료 기준
- [ ] 시험 태그로 세 설치 파일과 릴리스 초안 생성
- [ ] 이전 버전이 설치된 Windows와 macOS에서 자동 업데이트 성공
- [ ] 서명이 틀린 업데이트 거부
- [ ] APK 서명이 배포 키와 일치
- [ ] 외부 PR에서 비밀값에 접근 불가

## 검증 방법
- `v0.9.0` → `v0.9.1` 실제 업데이트
- 릴리스 파일을 새로 내려받아 설치

## 위험과 대안
- macOS 업데이트 뒤 권한 재설정 → 모든 버전을 같은 자체 서명 인증서로 서명(결정 0007). CI에서 이전 버전과 인증서가 같은지 확인
- macOS 빌드 비용과 시간 → 태그에서만 실행

## 다음 세션에 넘길 것
- 다운로드 주소
- 배포와 되돌리기 문서

## 복사용 프롬프트

```text
Sharely S16 "배포와 자동 업데이트" 세션을 진행해 줘.

먼저 CLAUDE.md와 docs/sessions/S16-release.md를 읽고, 이어서 아래 문서를 읽어 줘.
- docs/decisions/0007-distribution.md
- docs/architecture/relay.md
- docs/architecture/code-quality.md

목표: 버전 태그 하나로 서버, 웹앱, 설치 파일을 안전하게 배포한다.

이번 세션에서 특히 중요한 점:
태그를 만들거나 릴리스를 공개하기 전에는 꼭 확인받아 줘. 실제로 이전 버전에서 새 버전으로 업데이트되는 것까지 확인해야 완료야. 서명 비밀번호와 토큰은 내가 직접 등록할게.

진행 방법:
1. 선행 조건이 끝났는지 실제로 확인하고, 빠진 것이 있으면 먼저 알려 줘.
2. 저장소의 현재 코드와 문서를 비교하고, 달라진 라이브러리와 플랫폼 제한은 공식 문서로 다시 확인해 줘.
3. 짧은 구현 계획을 세운 뒤 최신 main에서 `ci/release` 브랜치를 만들어 진행해 줘.
4. 세션 문서의 "제외" 항목은 하지 말고, 필요해 보이면 제안만 해 줘.
5. 완료 기준을 하나씩 실제로 검증해 줘. 확인하지 못한 것은 이유와 함께 그대로 적어 줘.
6. 세션 문서의 "세션 결과", docs/README.md의 진행표, 바뀐 설계 문서와 다음 세션 문서를 갱신해 줘.
7. PR을 열고 내가 직접 할 일을 정리해 줘. 병합은 내가 할게.
```

## 세션 결과
_세션이 끝나면 작성합니다: 완료한 것, 계획과 달라진 것, 확인하지 못한 것, PR 링크._
