# S03. 디자인 시스템

[← S02](S02-monorepo.md) · [세션 목록](README.md) · [S04 →](S04-ux-prototype.md)

## 목표
이전 앱의 색과 분위기를 이어받아 Radix 기반의 깔끔한 컴포넌트 패키지를 만든다.

## 작업 환경
Windows · 브랜치 `feat/design-system`

## 선행 조건
- S02 병합

## 먼저 읽을 문서
- [reference/legacy-app.md](../reference/legacy-app.md)
- [product/ux.md](../product/ux.md)
- [architecture/packages.md](../architecture/packages.md)

## 범위
**포함**

- `tokens`, `ui`, `i18n` 기본 구조
- Storybook
- 어두운 테마 완성, 밝은 테마 준비

**제외**

- 타임라인 같은 제품 화면(S04, S10)
- 상단바의 네이티브 동작(S05)

## S02에서 넘어온 것
- `tokens`, `ui`, `i18n`은 최소 예시만 있습니다. `ui`의 `KeyCombo`는 스타일이 없는 구조이므로 여기에 디자인을 입힙니다.
- `config-tailwind` 패키지는 만들지 않았습니다. Tailwind 4는 설정을 CSS에 쓰므로 `tokens`가 테마 CSS를 내보내는 것으로 충분한지 먼저 확인하고, 부족할 때만 만듭니다.
- `apps/storybook`의 의존 규칙은 이미 등록되어 있습니다. Storybook이 TypeScript 7을 지원하는지 먼저 확인합니다.
- 로고는 S 마크가 첫 글자를 대신하고 뒤에 "harely"를 붙입니다. S03 중 사용자가 정했습니다. 글자는 원스토어 모바일POP체의 도형이며 로고에만 씁니다.

## 작업
1. 토큰을 원시값 → 의미 → 컴포넌트 3단계로 정의. 색, 글꼴, 간격, 모서리, 그림자, 움직임. 로고 색은 S01에서 확정한 `#39AFFF`, 겹친 면 `#2899F3`
2. `accent` 위 글자 대비 문제를 해결하고 모든 조합의 대비를 자동 검사
3. 제목과 본문 모두 IBM Plex Sans, IBM Plex Sans KR을 외부 CDN 없이 직접 제공. 라이선스 파일도 함께 포함. 필요한 굵기만, 한글은 나눠 불러오기
4. 컴포넌트: Button, IconButton, Input, Textarea, OtpInput, KeyCombo, Select, Switch, Checkbox, Radio, Slider, Tabs, Chip, Badge, Card, ListRow, Dialog, Sheet, Popover, DropdownMenu, ContextMenu, Tooltip, Toast, Progress, Skeleton, EmptyState, Avatar(기기 아이콘), ScrollArea, QrCode, DotBackground
5. 공통 상태(기본, 호버, 포커스, 누름, 비활성, 로딩, 오류) 구현
6. 움직임 줄이기, 고대비 모드, 키보드 조작 지원
7. Storybook에 사용 예와 한/영 긴 문구 예시 작성

## 완료 기준
- [x] 모든 컴포넌트에 Storybook 예시와 접근성 검사 통과
- [x] 토큰 밖의 색상 코드가 `ui`에 없음
- [x] 모든 글자/배경 조합이 WCAG AA 이상
- [x] 필요한 컴포넌트만 가져올 때 나머지가 번들에 포함되지 않음

## 검증 방법
- Storybook을 실제로 열어 어두운/밝은 테마, 폰/PC 폭 캡처
- 키보드만으로 대화상자, 메뉴, OTP 입력 조작

## 위험과 대안
- 컴포넌트를 너무 많이 만듦 → UX 문서에서 쓰는 것만 구현
- 기본 라이브러리처럼 보임 → 로고의 둥근 겹침과 점무늬를 절제해서 활용

## 다음 세션에 넘길 것
- 컴포넌트 목록과 사용 규칙
- S04에서 부족했던 컴포넌트를 추가할 위치

## 복사용 프롬프트

```text
Sharely S03 "디자인 시스템" 세션을 진행해 줘.

먼저 CLAUDE.md와 docs/sessions/S03-design-system.md를 읽고, 이어서 아래 문서를 읽어 줘.
- docs/reference/legacy-app.md
- docs/product/ux.md
- docs/architecture/packages.md

목표: 이전 앱의 색과 분위기를 이어받아 Radix 기반의 깔끔한 컴포넌트 패키지를 만든다.

이번 세션에서 특히 중요한 점:
기존 로고, 색감, 점무늬 배경은 유지하되 훨씬 완성도 있게 다듬어 줘. 먼저 토큰과 대표 컴포넌트 5개(Button, Input, Card, Dialog, Toast)를 만들어 캡처로 보여 주고, 내가 방향을 확인하면 나머지를 이어서 만들어 줘.

진행 방법:
1. 선행 조건이 끝났는지 실제로 확인하고, 빠진 것이 있으면 먼저 알려 줘.
2. 저장소의 현재 코드와 문서를 비교하고, 달라진 라이브러리와 플랫폼 제한은 공식 문서로 다시 확인해 줘.
3. 짧은 구현 계획을 세운 뒤 최신 main에서 `feat/design-system` 브랜치를 만들어 진행해 줘.
4. 세션 문서의 "제외" 항목은 하지 말고, 필요해 보이면 제안만 해 줘.
5. 완료 기준을 하나씩 실제로 검증해 줘. 확인하지 못한 것은 이유와 함께 그대로 적어 줘.
6. 세션 문서의 "세션 결과", docs/README.md의 진행표, 바뀐 설계 문서와 다음 세션 문서를 갱신해 줘.
7. PR을 열고 내가 직접 할 일을 정리해 줘. 병합은 내가 할게.
```

## 세션 결과
PR: [#6](https://github.com/GWANGUIAN/sharely/pull/6)

**완료한 것**
- 3단계 토큰과 Tailwind 테마 CSS, 어두운 테마와 밝은 테마, 고대비 값
- 작업 4의 컴포넌트 30개와 `Logo`, `LogoMark`, `Spinner`. [목록과 사용 규칙](../architecture/design-system.md)
- Storybook 예시 39개. 한/영 문구, 테마 전환
- `i18n`: 값을 넣는 문구(`{device}`)와 언어 고르기
- 사용자 요청으로 로고 변경: S 마크가 첫 글자를 대신하고 "harely"를 붙임. `packages/brand`의 기존 로고 파일도 함께 바꿈

**검증한 것** (2026-12-30, Windows 11, Chromium)
- `pnpm check` 통과. 모든 예시를 두 테마에서 접근성 검사(78개 테스트)
- 키보드만으로 대화상자, 시트, 메뉴, 선택 목록, 탭, OTP 입력, 붙여넣기 조작
- 일부러 넣은 위반(낮은 대비, 이름 없는 입력 칸, 번들에 섞인 Radix 부품)이 모두 실패
- 폰 375px과 PC 폭, 고대비 모드 캡처를 직접 확인. 가로 넘침과 44px보다 작은 터치 영역 없음
- 움직임 줄이기에서 시트가 밀려 나오지 않고 서서히 나타남
- 화면의 QR 코드를 두 테마에서 해독해 원래 주소와 일치
- 외부 요청 0건(글꼴을 직접 제공)

**계획과 달라진 것**
- 제목 글꼴을 따로 두지 않음. 로고 글자는 원스토어 모바일POP체의 도형이며, 글꼴 파일은 재배포가 금지되어 저장소에 넣지 않음
- `config-tailwind`는 만들지 않음. `tokens`가 내보내는 CSS로 충분함
- OTP는 Radix 부품이 `unstable_` 이름이라 쓰지 않고, 실제 입력 칸 하나 위에 칸을 그림
- 연결 카드 배경의 시작색을 `#1E88E5`에서 `#1565BC`로 어둡게 바꿈. 보조 글자의 대비가 부족했음
- 메뉴와 선택 목록이 열린 예시에서는 axe의 `aria-hidden-focus` 규칙만 끔. Radix가 포커스를 가두는 것을 axe가 알지 못해 생기는 오탐이며, 포커스는 키보드 테스트로 검사
- CI에 Chromium 설치 단계를 추가

**확인하지 못한 것**
- 실제 폰의 길게 누르기와 문자 코드 자동 완성: S04 또는 S06에서 기기로 확인
- 스크린리더로 직접 듣기: 자동 검사만 했음
- Safari와 Firefox: S15에서 아이폰으로 확인
- 원스토어 글꼴의 사용 조건은 눈누에 실린 내용으로 확인. 원스토어 공식 사이트에서는 라이선스 본문을 찾지 못함
