# S02. 모노레포와 CI

[← S01](S01-brand-assets.md) · [세션 목록](README.md) · [S03 →](S03-design-system.md)

## 목표
pnpm과 Turborepo로 작업 공간을 만들고, 이후 세션이 바로 코드를 쓸 수 있는 검사 환경을 갖춘다.

## 작업 환경
Windows · 브랜치 `chore/monorepo`

## 선행 조건
- S01 병합
- [M-02 개발 도구](../manual-tasks.md#m-02-windows-개발-도구) 중 Node와 pnpm

## 먼저 읽을 문서
- [architecture/packages.md](../architecture/packages.md)
- [architecture/code-quality.md](../architecture/code-quality.md)
- [architecture/overview.md](../architecture/overview.md)

## 범위
**포함**

- 루트 설정과 공유 설정 패키지
- 모든 `packages/*`의 최소 골격
- PR 검사 워크플로
- 패키지 의존 규칙 자동 검사

**제외**

- Tauri, Capacitor, Worker 앱 골격(각 세션에서 생성)
- 운영 배포

## 작업
1. 버전을 공식 문서와 npm에서 다시 확인하고 고정. Node 24 이상, `packageManager`, lockfile, pnpm catalog 사용
2. TypeScript 주 버전이 도구들과 호환되는지 먼저 확인
3. `turbo.json`에 `build`, `typecheck`, `lint`, `test` 작업과 캐시 입력/출력 정의
4. 빈 패키지를 만들되 실제 사용되는 최소 예시와 테스트 하나씩 포함
5. 의존 규칙 표를 자동 검사로 구현하고, 일부러 위반했을 때 실패하는지 확인
6. GitHub Actions: 변경 범위만 실행, 캐시, 동시 실행 취소, 최소 권한, 액션 버전 고정
7. 비밀값 검사와 의존성 업데이트 설정
8. `assets/brand` 전체(원본, SVG, `icons`, `review`, `scripts`, `.gitattributes`)를 `packages/brand`로 옮기고 README의 로고 경로와 이미지 문서도 갱신. `scripts/package.json`의 의존성은 `packages/brand`로 합치고 따로 만든 `pnpm-lock.yaml`은 삭제. `@fontsource/outfit`은 6.x에 `woff`가 없으므로 5.x 유지. `verify`를 `pnpm check`에 포함하고 CI(Linux)에서도 같은 파일이 나오는지 확인

## 완료 기준
- [ ] 새로 받은 저장소에서 `pnpm install`과 `pnpm check` 한 번으로 전체 검사 통과
- [ ] 두 번째 실행은 캐시 사용
- [ ] 금지된 의존 관계를 넣으면 CI 실패
- [ ] PR에서 CI 통과

## 검증 방법
- 임시 폴더에 새로 복제해 처음부터 실행
- 의존 규칙 위반 예시로 실패 확인 후 되돌리기
- GitHub Actions 결과 확인

## 위험과 대안
- 새 주 버전끼리 충돌 → 바로 아래 안정 버전을 쓰고 이유 기록
- Windows 경로에 공백이 있어 스크립트가 깨짐 → 공백 있는 경로에서 그대로 검증

## 다음 세션에 넘길 것
- 명령어 목록을 CLAUDE.md에 추가
- 확정 버전을 overview.md에 반영
- [M-15](../manual-tasks.md#m-15-github-환경과-보호-규칙) 안내

## 복사용 프롬프트

```text
Sharely S02 "모노레포와 CI" 세션을 진행해 줘.

먼저 CLAUDE.md와 docs/sessions/S02-monorepo.md를 읽고, 이어서 아래 문서를 읽어 줘.
- docs/architecture/packages.md
- docs/architecture/code-quality.md
- docs/architecture/overview.md

목표: pnpm과 Turborepo로 작업 공간을 만들고, 이후 세션이 바로 코드를 쓸 수 있는 검사 환경을 갖춘다.

이번 세션에서 특히 중요한 점:
설정을 위한 설정은 만들지 말고 꼭 필요한 것만 넣어 줘. 이 저장소 경로에는 공백이 있으니 모든 스크립트가 공백 있는 경로에서 동작하는지 확인해 줘.

진행 방법:
1. 선행 조건이 끝났는지 실제로 확인하고, 빠진 것이 있으면 먼저 알려 줘.
2. 저장소의 현재 코드와 문서를 비교하고, 달라진 라이브러리와 플랫폼 제한은 공식 문서로 다시 확인해 줘.
3. 짧은 구현 계획을 세운 뒤 최신 main에서 `chore/monorepo` 브랜치를 만들어 진행해 줘.
4. 세션 문서의 "제외" 항목은 하지 말고, 필요해 보이면 제안만 해 줘.
5. 완료 기준을 하나씩 실제로 검증해 줘. 확인하지 못한 것은 이유와 함께 그대로 적어 줘.
6. 세션 문서의 "세션 결과", docs/README.md의 진행표, 바뀐 설계 문서와 다음 세션 문서를 갱신해 줘.
7. PR을 열고 내가 직접 할 일을 정리해 줘. 병합은 내가 할게.
```

## 세션 결과
_세션이 끝나면 작성합니다: 완료한 것, 계획과 달라진 것, 확인하지 못한 것, PR 링크._
