# 디자인 시스템

`tokens`(값) → `ui`(컴포넌트) → 앱 순서로 씁니다. 예시는 `pnpm --filter @sharely/storybook dev`로 열고, 캡처는 [assets/design-system](../assets/design-system/)에 있습니다.

## 토큰
- `packages/tokens/src`의 원시값 → 의미 → 컴포넌트 3단계입니다. 컴포넌트는 의미나 컴포넌트 이름만 씁니다(`bg-surface`, `text-muted`).
- `theme.css`는 자동으로 만든 파일입니다. `src`를 고친 뒤 `pnpm --filter @sharely/tokens css`를 실행합니다.
- Tailwind의 기본 색, 글자 크기, 모서리는 모두 꺼져 있습니다. 토큰에 없는 이름은 아무 효과가 없으므로 먼저 토큰을 추가합니다.
- 새 글자색은 `contrast.ts`에 놓일 수 있는 배경을 함께 적습니다. 적지 않으면 테스트가 실패합니다.
- `accent` 위의 글자는 흰색이 아니라 `on-accent`(짙은 남색)입니다.

## 앱에서 쓰기
```css
@import "@sharely/ui/styles.css";
@source "../../../packages/features/src"; /* 클래스를 쓰는 다른 패키지 */
```

- 테마는 `<html data-theme="dark">` 또는 `light`로 정합니다. 없으면 어두운 테마입니다.
- 앱의 맨 위에 `ToastProvider`를 하나 둡니다. 화면 아래에 고정된 막대가 있으면 `:root`의 `--toast-lift`에 막대 높이를 넣어 알림이 가리지 않게 합니다.
- 문구는 모두 속성으로 넘깁니다. `ui`는 `i18n`을 가져오지 않습니다.

## 컴포넌트
| 종류 | 컴포넌트 | 쓰는 규칙 |
|---|---|---|
| 동작 | `Button`, `IconButton` | 화면마다 `primary`는 하나. `IconButton`은 `label`이 필수이고, 뜻이 분명하지 않으면 `Tooltip`으로 감쌈 |
| 입력 | `Input`, `Textarea`, `OtpInput`, `Select`, `Slider` | 라벨은 항상 필요. 숨기려면 `hideLabel`. 오류에는 원인과 할 일을 함께 씀. 한 줄로 시작하는 `Textarea`는 `compact` |
| 선택 | `Switch`, `Checkbox`, `RadioGroup` | 바로 적용되면 `Switch`, 나중에 저장하거나 여러 개를 고르면 `Checkbox` |
| 필터와 이동 | `Chip`, `Tabs` | 목록을 거르거나 받는 기기를 고를 때 `Chip`, 다른 내용으로 바꿀 때 `Tabs` |
| 목록 | `ListRow`, `Avatar`, `Badge`, `Progress`, `Card` | `ListRow`의 `onPress`는 줄 전체를 버튼으로 만들고, `trailing`의 버튼은 따로 동작 |
| 띄우기 | `Dialog`, `Sheet`, `Popover`, `Tooltip`, `Toast` | 결정이 필요하면 `Dialog`, 자세한 내용은 `Sheet`(폰은 아래, PC는 오른쪽). `Tooltip`은 터치에서 보이지 않으므로 꼭 필요한 내용을 넣지 않음 |
| 메뉴 | `DropdownMenu`, `ContextMenu` | `ContextMenu`에만 있는 기능을 두지 않음 |
| 빈 화면과 대기 | `EmptyState`, `Skeleton`, `Spinner` | `EmptyState`에는 다음 행동을 넣음 |
| 기타 | `KeyCombo`, `ScrollArea`, `QrCode`, `DotBackground`, `Logo`, `LogoMark` | `Logo`는 높이만 정함. 20px보다 작으면 `LogoMark` |

**스크롤바:** `styles.css`가 모든 스크롤 영역의 막대를 `ScrollArea`와 같은 모양(10px, 둥근 막대, 바탕과 화살표 없음)으로 그립니다. 컴포넌트에서 따로 꾸미지 않습니다. 터치 기기와 고대비 모드에서는 시스템 스크롤바를 씁니다.

## 새 컴포넌트
- 여러 화면이 쓰고 제품 로직이 없으면 `packages/ui/src`에 두고 `index.ts`에 추가합니다. 제품 데이터를 알아야 하면 `packages/features`에 둡니다.
- Radix에 해당 부품이 있으면 그것을 씁니다. 이름이 `unstable_`인 부품은 쓰지 않습니다.
- `apps/storybook/src`에 예시를 추가합니다. 한국어와 영어 긴 문구를 넣고, 조작할 수 있으면 키보드 동작을 `play`로 검사합니다.
- 숨기려고 테두리나 외곽선을 투명하게 만들지 않습니다. Windows 고대비 모드에서는 투명한 선도 보여서 포커스를 구분할 수 없습니다.
- 색만으로 상태를 나타내지 않습니다.

## 자동 검사
`pnpm check`가 다음을 검사합니다.

- 토큰: 네 가지 모드(어두움, 밝음, 각각의 고대비)의 글자 대비 4.5:1, 테두리와 포커스 3:1, `theme.css`가 최신인지
- `ui`: 토큰 밖의 색상 코드, 한 컴포넌트를 가져올 때 다른 컴포넌트가 번들에 섞이는지
- Storybook: 모든 예시를 실제 브라우저에서 두 테마로 열어 접근성과 키보드 조작 확인
