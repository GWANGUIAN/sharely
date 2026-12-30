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
- 로고 글자는 가석체(Gasoek One, OFL)입니다. S03 중 사용자가 케리스 케듀체에서 바꿨고, 로고에만 씁니다. 앱에는 글꼴 파일 대신 도형으로 변환된 로고를 넣습니다.

## 작업
1. 토큰을 원시값 → 의미 → 컴포넌트 3단계로 정의. 색, 글꼴, 간격, 모서리, 그림자, 움직임. 로고 색은 S01에서 확정한 `#39AFFF`, 겹친 면 `#2899F3`
2. `accent` 위 글자 대비 문제를 해결하고 모든 조합의 대비를 자동 검사
3. 제목과 본문 모두 IBM Plex Sans, IBM Plex Sans KR을 외부 CDN 없이 직접 제공. 라이선스 파일도 함께 포함. 필요한 굵기만, 한글은 나눠 불러오기
4. 컴포넌트: Button, IconButton, Input, Textarea, OtpInput, KeyCombo, Select, Switch, Checkbox, Radio, Slider, Tabs, Chip, Badge, Card, ListRow, Dialog, Sheet, Popover, DropdownMenu, ContextMenu, Tooltip, Toast, Progress, Skeleton, EmptyState, Avatar(기기 아이콘), ScrollArea, QrCode, DotBackground
5. 공통 상태(기본, 호버, 포커스, 누름, 비활성, 로딩, 오류) 구현
6. 움직임 줄이기, 고대비 모드, 키보드 조작 지원
7. Storybook에 사용 예와 한/영 긴 문구 예시 작성

## 완료 기준
- [ ] 모든 컴포넌트에 Storybook 예시와 접근성 검사 통과
- [ ] 토큰 밖의 색상 코드가 `ui`에 없음
- [ ] 모든 글자/배경 조합이 WCAG AA 이상
- [ ] 필요한 컴포넌트만 가져올 때 나머지가 번들에 포함되지 않음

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
_세션이 끝나면 작성합니다: 완료한 것, 계획과 달라진 것, 확인하지 못한 것, PR 링크._
