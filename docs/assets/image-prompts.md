# 이미지 목록과 생성 프롬프트

이미지마다 완성된 프롬프트가 있습니다. **프롬프트 칸 하나만 복사하면 됩니다.** 스타일, 크기, 제외 조건이 모두 들어 있어 다른 내용을 붙일 필요가 없습니다.

## 진행 방법

1. [생성할 이미지](#2-생성할-이미지)에서 위부터 차례로 만듭니다.
2. 적힌 이미지를 첨부하고 프롬프트를 복사해 이미지 생성 도구에 붙여 넣습니다.
3. 결과를 적힌 경로에 저장하고 체크합니다. 후보가 여러 장이면 `-a`, `-b`를 붙입니다.
4. 크기 변환, 압축, 배경 제거와 검수는 Claude에게 맡깁니다. 최종본은 `packages/brand/assets/`에 둡니다.

이미지가 없어도 개발은 막히지 않습니다. 준비되기 전에는 아이콘과 CSS 배경으로 대신합니다. 이미지에는 글자를 넣지 않습니다. 한국어와 영어를 모두 지원하므로 문구는 코드로 얹습니다.

같은 문장이 여러 프롬프트에 있는 것은 하나만 복사해도 되게 하려는 것이므로 한곳으로 모으지 않습니다.

---

## 1. 생성하지 않고 만드는 자산

로고는 이미 확정이므로 **AI로 다시 그리지 않습니다.** 원본을 옮긴 SVG에서 스크립트로 모든 크기를 만듭니다.

- **원본 SVG:** `packages/brand/logo-mark.svg`(32px 이상), `logo-mark-small.svg`(24px 이하, 리본 사이 틈을 넓힘)
- **결과:** `packages/brand/icons/`. 직접 고치지 말고 스크립트로 다시 만듭니다.
- **미리보기:** `packages/brand/review/`

```powershell
pnpm --filter @sharely/brand icons
```
```powershell
pnpm --filter @sharely/brand test
```

`icons`는 모든 아이콘을 다시 만듭니다. `test`는 `pnpm check`에도 포함되며, 원본과의 윤곽 차이, 크기, 형식, 안전 영역, 다시 만든 파일과의 일치를 검사합니다. `preview`는 미리보기 `icons.png`를 만듭니다.

| ID | 파일명 | 크기 | 용도 |
|---|---|---|---|
| B-01 | `logo-mark.svg`, `logo-mark-small.svg` | 벡터 | 모든 아이콘의 원본. `packages/brand/source/app_icon_1024.png`를 따라 그림. small은 24px 이하와 `favicon.svg`, 알림 아이콘용 |
| B-02 | `logo-lockup.svg`, `logo-lockup-on-dark.svg` | 벡터 | S 마크가 첫 글자를 대신하고 뒤에 `logo-title.svg`의 "harely"를 붙임. 글자는 원스토어 모바일POP체의 외곽선이며, 로고 사용은 허용되지만 **글꼴 파일의 재배포는 금지**라서 파일은 저장소에 넣지 않음. 그라데이션: 밝은 배경 `#39AFFF` → `#1565C0`, 어두운 배경 `#39AFFF` → `#8FD3FF` |
| B-03 | `logo-mono-black.svg`, `logo-mono-white.svg` | 벡터 | 단색. 겹친 면은 투명도로 구분 |
| B-04 | `app-icon.png` | 1024×1024 | 데스크톱 기본 아이콘. 흰색 둥근 사각형 배경 |
| B-05 | `app-icon.ico` | 16, 20, 24, 32, 40, 48, 64, 256 | Windows. 기존 파일은 48px 하나뿐이라 흐림 |
| B-06 | `app-icon.icns` | 16~1024 | macOS. 1024 안에 824 크기 바탕 |
| B-07 | `tray.ico`, `tray-light.ico` | 16, 20, 24, 32 | Windows 트레이(어두운/밝은 작업 표시줄). 밝은 쪽은 대비를 위해 `#1E88E5`, 겹친 면 `#0D5CA6` |
| B-08 | `trayTemplate.png`, `@2x` | 18, 36 | macOS 메뉴 막대. 검정 + 투명 |
| B-09 | `android-foreground.svg`, `android-monochrome.svg` | 108dp, 안전 영역 66dp | Android 적응형 아이콘과 테마 아이콘. 배경 레이어는 단색 `#FFFFFF` |
| B-10 | `android-notification.svg` | 24dp | Android 알림. 흰색 + 투명 |
| B-11 | `apple-touch-icon.png` | 180×180 | 아이폰 홈 화면. 흰 배경, **투명 금지** |
| B-12 | `pwa-192.png`, `pwa-512.png`, `pwa-maskable-512.png` | 표기대로 | 웹앱 매니페스트. 흰 배경 |
| B-13 | `favicon.svg`, `favicon.ico` | 벡터, 16/32/48 | 웹 |
| B-14 | `tray-paused.ico`, `tray-offline.ico`(각 `-light`), `trayPausedTemplate.png`, `trayOfflineTemplate.png`(각 `@2x`) | B-07, B-08과 동일 | 회색 로고 + 일시정지 막대 / × 표시 |

**B-01 검수:** 원본과 겹쳐 봤을 때 윤곽 차이가 1024px 기준 2px 이하, 점(node) 수가 과하지 않음, 16px에서도 S로 읽힘.

---

## 2. 생성할 이미지

A-01을 가장 먼저 만듭니다. 다른 이미지가 A-01을 첨부해 스타일을 맞춥니다. 파일을 저장했으면 `[ ]`를 `[x]`로 바꿉니다.

### A-01 온보딩 대표 삽화
- [x] 생성해서 저장함: `packages/brand/generated/onboarding-hero.png` (받은 크기 1448×1086)
- **첨부할 이미지:** `packages/brand/source/app_icon_1024.png`
- **크기:** 2048×1536 (4:3), 투명 배경
- **용도:** 첫 실행 화면
- **만드는 때:** 앱 개발 중(먼저 만들면 좋음)

```text
A minimal 3D illustration of three simplified, unbranded devices floating in a loose triangle: one laptop and two phones. A single thick, soft, glossy ribbon in sky blue flows between them in a gentle S-shaped curve, overlapping itself once.

Style: soft, rounded, minimal 3D render. Solid objects are smooth matte dark slate (#1C2430) with generously rounded corners. If the scene has devices, their screens are dark and blank; do not add devices that are not described. The accent is a thick, soft, glossy sky blue (#39AFFF) ribbon material, with a slightly deeper blue (#2899F3) wherever it overlaps itself. Soft studio lighting from the upper left, subtle ambient shadows, calm and precise mood, generous empty space. A thin, soft light edge keeps the dark objects readable on both dark and light backgrounds.

Use the attached image only as a reference for color and for the soft folded ribbon shape. Do not reproduce it as a logo or a letter.

Transparent background (PNG with alpha), no floor, no backdrop. Centered composition, landscape 4:3 aspect ratio, 2048x1536 pixels.

Avoid: any text, letters, numbers, watermarks, brand logos, user interface screenshots, human faces, hands, purple or magenta tones, harsh neon glow, lens flare, clutter, photorealistic branded devices, a ribbon shaped like a readable letter or a copy of the logo.
```

**확인할 것:** 로고를 그대로 베끼거나 변형한 글자 모양이 아님, 어두운 배경과 밝은 배경 모두에서 윤곽이 보임, 글자, 로고, 사람 얼굴이 없음

### A-02 빈 타임라인
- [x] 생성해서 저장함: `packages/brand/generated/empty-timeline.png` (받은 크기 1254×1254)
- **첨부할 이미지:** `packages/brand/generated/onboarding-hero.png` (먼저 만든 이미지)
- **크기:** 1024×1024 (1:1), 투명 배경
- **용도:** 아직 공유한 항목이 없을 때
- **만드는 때:** A-01 다음

```text
A minimal 3D illustration of a rounded, open tray in matte dark slate with one small sky blue paper-like card gently floating down into it, trailing a short soft ribbon curve. Friendly and quiet. The shapes are large and simple enough to stay readable at 128 pixels.

Style: soft, rounded, minimal 3D render. Solid objects are smooth matte dark slate (#1C2430) with generously rounded corners. If the scene has devices, their screens are dark and blank; do not add devices that are not described. The accent is a thick, soft, glossy sky blue (#39AFFF) ribbon material, with a slightly deeper blue (#2899F3) wherever it overlaps itself. Soft studio lighting from the upper left, subtle ambient shadows, calm and precise mood, generous empty space. A thin, soft light edge keeps the dark objects readable on both dark and light backgrounds.

Match the material, lighting, colors and softness of the attached reference image exactly, so that both look like one set.

Transparent background (PNG with alpha), no floor, no backdrop. Centered composition, square 1:1 aspect ratio, 1024x1024 pixels.

Avoid: any text, letters, numbers, watermarks, brand logos, user interface screenshots, human faces, hands, purple or magenta tones, harsh neon glow, lens flare, clutter, photorealistic branded devices.
```

**확인할 것:** 128px로 줄여도 내용이 보임, 글자, 로고, 사람 얼굴이 없음

### A-03 연결된 기기 없음
- [x] 생성해서 저장함: `packages/brand/generated/empty-devices.png` (받은 크기 1254×1254)
- **첨부할 이미지:** `packages/brand/generated/onboarding-hero.png` (먼저 만든 이미지)
- **크기:** 1024×1024 (1:1), 투명 배경
- **용도:** 기기가 하나뿐일 때 연결 유도
- **만드는 때:** A-01 다음

```text
A minimal 3D illustration of one unbranded phone in matte dark slate standing upright, with a soft sky blue ribbon extending from its side and ending in an open loop, as if waiting to connect to something. A faint dotted outline of a second device sits just beyond the end of the ribbon. The ribbon does not touch the outline.

Style: soft, rounded, minimal 3D render. Solid objects are smooth matte dark slate (#1C2430) with generously rounded corners. If the scene has devices, their screens are dark and blank; do not add devices that are not described. The accent is a thick, soft, glossy sky blue (#39AFFF) ribbon material, with a slightly deeper blue (#2899F3) wherever it overlaps itself. Soft studio lighting from the upper left, subtle ambient shadows, calm and precise mood, generous empty space. A thin, soft light edge keeps the dark objects readable on both dark and light backgrounds.

Match the material, lighting, colors and softness of the attached reference image exactly, so that both look like one set.

Transparent background (PNG with alpha), no floor, no backdrop. Centered composition, square 1:1 aspect ratio, 1024x1024 pixels.

Avoid: any text, letters, numbers, watermarks, brand logos, user interface screenshots, human faces, hands, purple or magenta tones, harsh neon glow, lens flare, clutter, photorealistic branded devices.
```

**확인할 것:** 글자 없이도 연결을 기다리는 느낌이 남, 글자, 로고, 사람 얼굴이 없음

### A-04 연결 완료
- [x] 생성해서 저장함: `packages/brand/generated/pair-success.png` (받은 크기 1254×1254)
- **첨부할 이미지:** `packages/brand/generated/onboarding-hero.png` (먼저 만든 이미지), `packages/brand/generated/empty-devices.png` (먼저 만든 이미지)
- **크기:** 1024×1024 (1:1), 투명 배경
- **용도:** 기기 연결 성공 화면
- **만드는 때:** A-01, A-03 다음

```text
A minimal 3D illustration of two unbranded devices in matte dark slate, a laptop and a phone, joined by one continuous sky blue ribbon that forms a smooth closed link between them. A few tiny soft blue spheres float nearby as a restrained celebration.

Style: soft, rounded, minimal 3D render. Solid objects are smooth matte dark slate (#1C2430) with generously rounded corners. If the scene has devices, their screens are dark and blank; do not add devices that are not described. The accent is a thick, soft, glossy sky blue (#39AFFF) ribbon material, with a slightly deeper blue (#2899F3) wherever it overlaps itself. Soft studio lighting from the upper left, subtle ambient shadows, calm and precise mood, generous empty space. A thin, soft light edge keeps the dark objects readable on both dark and light backgrounds.

Match the material, lighting, colors and softness of the attached reference images exactly. It should read as the moment after the scene with the single waiting phone: the open ribbon is now closed and connected.

Transparent background (PNG with alpha), no floor, no backdrop. Centered composition, square 1:1 aspect ratio, 1024x1024 pixels.

Avoid: any text, letters, numbers, watermarks, brand logos, user interface screenshots, human faces, hands, purple or magenta tones, harsh neon glow, lens flare, clutter, photorealistic branded devices, confetti.
```

**확인할 것:** A-03과 나란히 놓으면 연결 전과 후로 읽힘, 글자, 로고, 사람 얼굴이 없음

### A-05 DMG 설치 창 배경
- [x] 생성해서 저장함: `packages/brand/generated/dmg-background@2x.png` (받은 크기 1610×977)
- **첨부할 이미지:** `packages/brand/source/app_icon_1024.png`
- **크기:** 1320×800 (33:20), 불투명
- **용도:** macOS 설치 창. 왼쪽 앱 아이콘(180, 200), 오른쪽 Applications(480, 200) 자리
- **만드는 때:** S12 전

```text
A very quiet, wide background for a software installer window. A soft light blue-grey gradient from #F4F8FC to #E3EEF9 with one subtle, large, blurred sky blue (#39AFFF) ribbon curve flowing from left to right across the middle, suggesting a direction of movement. The left third and the right third stay clean and nearly empty, so that icons with small black file names below them can be placed on top.

Style: flat, elegant, extremely low contrast, smooth gradients without banding, light and airy.

Use the attached image only as a reference for the blue color. Do not reproduce it.

Full-bleed opaque background, landscape 33:20 aspect ratio, 1320x800 pixels.

Avoid: any text, letters, numbers, watermarks, brand logos, user interface screenshots, human faces, hands, purple or magenta tones, harsh neon glow, lens flare, clutter, photorealistic branded devices, arrows, icons, dark areas.
```

**확인할 것:** 아이콘 아래의 검은 파일 이름이 읽힘, 화살표가 없음(필요하면 코드로 추가), 글자, 로고, 사람 얼굴이 없음

저장한 뒤 Claude가 `dmg-background.png`(660×400)와 `dmg-background@2x.png`(1320×800)로 나눕니다.

### L-01 랜딩 첫 화면 배경
- [x] 생성해서 저장함: `packages/brand/generated/landing-hero.png` (받은 크기 1586×992. **2배 확대 필요**)
- **첨부할 이미지:** `packages/brand/source/app_icon_1024.png`
- **크기:** 3200×2000 (16:10), 불투명
- **용도:** `sharely.stream` 첫 화면. 앞에 실제 앱 캡처를 얹음
- **만드는 때:** S17 전

```text
An abstract, cinematic wide background on near-black blue (#0B0F14). One oversized, thick, softly glossy ribbon in sky blue (#39AFFF) sweeps in from the right edge, folds over itself once with a deeper blue overlap (#1E88E5), and exits at the lower left. The upper left and the center stay dark and empty, because a white headline and a picture of the product will be placed there.

Style: matte-satin surface, fine and realistic soft shadows, very subtle grain, restrained, premium and calm.

Use the attached image only as a reference for color and for the soft folded ribbon shape. Do not reproduce it as a logo or a letter.

Full-bleed opaque background, landscape 16:10 aspect ratio, 3200x2000 pixels.

Avoid: any text, letters, numbers, watermarks, brand logos, user interface screenshots, human faces, hands, purple or magenta tones, harsh neon glow, lens flare, clutter, photorealistic branded devices, devices, any other objects.
```

**확인할 것:** 왼쪽 위에 흰 제목을 올렸을 때 대비 4.5:1 이상, `.avif`, `.webp`로 바꾼 뒤 250KB 이하(변환은 Claude가 함), 글자, 로고, 사람 얼굴이 없음

### L-02 "네트워크가 달라도" 삽화
- [x] 생성해서 저장함: `packages/brand/generated/landing-anywhere.png` (받은 크기 1536×1024. 2배 확대 권장)
- **첨부할 이미지:** `packages/brand/generated/onboarding-hero.png` (먼저 만든 이미지)
- **크기:** 2400×1600 (3:2), 투명 배경
- **용도:** 다른 네트워크에서도 공유되는 점 설명
- **만드는 때:** S17 전, A-01 다음

```text
A minimal 3D illustration of two small, clearly separate floating islands in matte dark slate. One holds a simplified desk with an unbranded laptop, the other holds a simplified cafe table with an unbranded phone. A single sky blue ribbon arcs high between them, passing through one small smooth sphere at its peak.

Style: soft, rounded, minimal 3D render. Solid objects are smooth matte dark slate (#1C2430) with generously rounded corners. If the scene has devices, their screens are dark and blank; do not add devices that are not described. The accent is a thick, soft, glossy sky blue (#39AFFF) ribbon material, with a slightly deeper blue (#2899F3) wherever it overlaps itself. Soft studio lighting from the upper left, subtle ambient shadows, calm and precise mood, generous empty space. A thin, soft light edge keeps the dark objects readable on both dark and light backgrounds.

Match the material, lighting, colors and softness of the attached reference image exactly, so that both look like one set.

Transparent background (PNG with alpha), no floor, no backdrop. Wide composition, landscape 3:2 aspect ratio, 2400x1600 pixels.

Avoid: any text, letters, numbers, watermarks, brand logos, user interface screenshots, human faces, hands, purple or magenta tones, harsh neon glow, lens flare, clutter, photorealistic branded devices, clouds, wifi symbols.
```

**확인할 것:** 두 장소가 떨어져 보임, 가운데 지점(중계 서버)을 지나는 것이 보임, 글자, 로고, 사람 얼굴이 없음

### L-03 "우리도 볼 수 없어요" 삽화
- [x] 생성해서 저장함: `packages/brand/generated/landing-private.png` (받은 크기 1254×1254)
- **첨부할 이미지:** `packages/brand/generated/onboarding-hero.png` (먼저 만든 이미지)
- **크기:** 1600×1600 (1:1), 투명 배경
- **용도:** 종단간 암호화 설명
- **만드는 때:** S17 전, A-01 다음

```text
A minimal 3D illustration of a small sky blue card fully enclosed inside a smooth, frosted, translucent dark capsule. The card is visible only as a soft blurred glow, so its content cannot be read. A simple rounded keyhole detail sits on the front of the capsule. A short sky blue ribbon enters on one side and leaves on the other.

Style: soft, rounded, minimal 3D render. Solid objects are smooth matte dark slate (#1C2430) with generously rounded corners. If the scene has devices, their screens are dark and blank; do not add devices that are not described. The accent is a thick, soft, glossy sky blue (#39AFFF) ribbon material, with a slightly deeper blue (#2899F3) wherever it overlaps itself. Soft studio lighting from the upper left, subtle ambient shadows, calm and precise mood, generous empty space. A thin, soft light edge keeps the dark objects readable on both dark and light backgrounds.

Match the material, lighting, colors and softness of the attached reference image exactly, so that both look like one set.

Transparent background (PNG with alpha), no floor, no backdrop. Centered composition, square 1:1 aspect ratio, 1600x1600 pixels.

Avoid: any text, letters, numbers, watermarks, brand logos, user interface screenshots, human faces, hands, purple or magenta tones, harsh neon glow, lens flare, clutter, photorealistic branded devices, padlocks, shields, keys, security clip art.
```

**확인할 것:** 자물쇠 클립아트처럼 보이지 않음, 글자, 로고, 사람 얼굴이 없음

### L-04 공유 썸네일 배경
- [x] 생성해서 저장함: `packages/brand/generated/og-background.png` (받은 크기 1731×909)
- **첨부할 이미지:** `packages/brand/generated/landing-hero.png` (먼저 만든 이미지)
- **크기:** 2400×1260 (약 1.9:1), 불투명
- **용도:** 링크 공유 미리보기의 배경. 로고와 문구는 코드로 얹음
- **만드는 때:** S17 전, L-01 다음

```text
A wide abstract background on near-black blue (#0B0F14) with one thick satin ribbon in sky blue (#39AFFF) folding once along the right third of the frame, with a deeper blue (#1E88E5) where it overlaps. The left two thirds are completely clean and dark, because a logo and a headline will be placed there.

Style: matte-satin surface, fine soft shadows, subtle grain, restrained, premium and calm.

Match the material, lighting, colors and softness of the attached reference image exactly, so that both look like one set.

Full-bleed opaque background, landscape 1.9:1 aspect ratio, 2400x1260 pixels.

Avoid: any text, letters, numbers, watermarks, brand logos, user interface screenshots, human faces, hands, purple or magenta tones, harsh neon glow, lens flare, clutter, photorealistic branded devices, devices, any other objects.
```

**확인할 것:** 600×315로 줄여도 왼쪽이 깨끗해 로고와 제목이 읽힘, 글자, 로고, 사람 얼굴이 없음

---

## 3. 생성하지 않고 실제로 촬영할 화면

앱 화면은 **AI로 만들지 않습니다.** S17에서 완성된 앱을 직접 캡처하고 녹화합니다. 개인 정보가 없는 예시 데이터만 씁니다.

| ID | 파일명(`-ko`, `-en` 각각) | 내용 | 촬영 환경 |
|---|---|---|---|
| C-01 | `cap-windows-timeline.png` | 타임라인 전체, 자체 상단바 | Windows, 200% 배율 |
| C-02 | `cap-macos-timeline.png` | 타임라인 전체 | MacBook |
| C-03 | `cap-android-timeline.png` | 타임라인 | S20+, `adb exec-out screencap` |
| C-04 | `cap-iphone-timeline.png` | 홈 화면 웹앱 | iPhone |
| C-05 | `rec-hotkey-copy-paste.mp4` | 단축키 복사 → 다른 기기에서 붙여넣기, 8초 이내 | Windows + Mac |
| C-06 | `rec-pair-qr.mp4` | QR로 기기 연결, 10초 이내 | Windows + S20+ |
| C-07 | `rec-android-share.mp4` | 공유 시트 → PC 도착, 8초 이내 | S20+ + Windows |
| C-08 | `cap-quick-panel.png` | 빠른 패널 | Windows |

영상은 소리 없는 `webm`과 `mp4`, 첫 장면 포스터를 함께 만들고 각 2MB 이하로 맞춥니다.

## 4. 진행 기록

| ID | 상태 | 비고 |
|---|---|---|
| B-01 ~ B-14 | 완료 | S01. macOS와 Android 실제 표시는 S12, S14에서 확인 |
| A-01 ~ A-05, L-01 ~ L-04 | [생성할 이미지](#2-생성할-이미지)의 체크 칸 | |
| C-01 | 완료. 기기 추가 화면도 함께 찍음 | S17 |
| C-03 | 완료. S20+가 아니라 에뮬레이터로 찍음 | S17 |
| C-02, C-04 ~ C-08 | 대기 | [S17 세션 결과](../sessions/S17-landing.md#세션-결과) |
