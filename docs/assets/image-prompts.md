# 이미지 목록과 생성 프롬프트

이미지 작업([S01](../sessions/S01-brand-assets.md))에서 가장 먼저 쓰는 문서입니다. 이미지마다 파일명, 크기, 참고 이미지, 프롬프트, 검수 기준을 따로 적었습니다.

## 진행 방법

1. [생성할 이미지](#2-생성할-이미지)의 프롬프트를 이미지 생성 도구에 넣고, **참고 이미지**에 적힌 파일을 함께 첨부합니다.
2. 결과를 `packages/brand/generated/<파일명>`에 저장합니다. 후보가 여러 장이면 `-a`, `-b`를 붙입니다.
3. S01에서 Claude가 크기 변환, 압축, 배경 제거와 검수를 합니다.
4. 최종본은 `packages/brand/assets/`로 옮깁니다(패키지는 S02에서 생성).

생성 도구가 없어도 개발은 막히지 않습니다. `A-*`와 `L-*`가 준비되기 전에는 아이콘과 CSS 배경으로 대신합니다.

## 공통 스타일

| 항목 | 값 |
|---|---|
| 로고 파랑 | 밝은 면 `#39AFFF`, 겹친 면 `#2899F3`(S01에서 원본 기준으로 추출). 24px 이하 겹친 면은 `#1A7FDB` |
| 배경 | `#0B0F14`, 표면 `#151A22`, 선 `#2A3340` |
| 강조 | `#4AA9FF`, 진한 강조 `#1E88E5` |
| 형태 | 로고처럼 둥글고 두툼한 리본, 부드러운 겹침, 넓은 여백 |
| 금지 | 글자, 가짜 UI, 다른 회사 로고, 실제 제품과 똑같은 기기, 사람 얼굴, 보라색 계열, 강한 네온 |

글자는 이미지에 넣지 않습니다. 한국어와 영어를 모두 지원하므로 문구는 코드로 얹습니다.

모든 프롬프트 뒤에 붙이는 **공통 제외 조건**:

```text
Avoid: any text, letters, numbers, watermarks, brand logos, user interface screenshots, human faces, hands, purple or magenta tones, harsh neon glow, lens flare, clutter, photorealistic branded devices.
```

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

### A-01 온보딩 대표 삽화
- **파일명:** `onboarding-hero.png` / 2048×1536, 투명 배경
- **용도:** 첫 실행 화면
- **참고 이미지:** `packages/brand/source/app_icon_1024.png`(색과 형태)
- **필요 시점:** S10
```text
A minimal 3D illustration of three simplified, unbranded devices floating in a loose triangle: a laptop, a phone, and a second phone. A single thick, soft, glossy ribbon in sky blue (#39AFFF) flows between them in a gentle S-shaped curve, overlapping itself once with a slightly deeper blue, echoing the attached logo shape. Devices are matte dark slate (#1C2430) with blank dark screens and rounded corners. Soft studio lighting from the upper left, subtle ambient shadows, generous empty space, calm and precise mood. Transparent background, centered composition, 4:3.
```
- **검수:** 로고 원본을 복제하거나 변형한 글자 모양이 아님, 어두운 배경과 밝은 배경 모두에서 윤곽이 보임

### A-02 빈 타임라인
- **파일명:** `empty-timeline.png` / 1024×1024, 투명 배경
- **용도:** 아직 공유한 항목이 없을 때
- **참고 이미지:** 완성된 A-01(재질과 조명 통일)
- **필요 시점:** S10
```text
A minimal 3D illustration of a rounded, open tray in matte dark slate (#1C2430) with one small sky blue (#39AFFF) paper-like card gently floating down into it, trailing a short soft ribbon curve. Same material, lighting and softness as the attached reference. Friendly, quiet, lots of empty space. Transparent background, centered, square.
```
- **검수:** 128px로 줄여도 내용이 보임

### A-03 연결된 기기 없음
- **파일명:** `empty-devices.png` / 1024×1024, 투명 배경
- **용도:** 기기가 하나뿐일 때 연결 유도
- **참고 이미지:** 완성된 A-01
- **필요 시점:** S10
```text
A minimal 3D illustration of one unbranded phone in matte dark slate (#1C2430) standing upright, with a soft sky blue (#39AFFF) ribbon extending from its side and ending in an open loop, as if waiting to connect to something. A faint dotted outline of a second device sits beyond the ribbon end. Same material and lighting as the attached reference. Transparent background, centered, square.
```
- **검수:** "연결을 기다림"이 글자 없이 전달됨

### A-04 연결 완료
- **파일명:** `pair-success.png` / 1024×1024, 투명 배경
- **용도:** 기기 연결 성공 화면
- **참고 이미지:** 완성된 A-01, A-03
- **필요 시점:** S10
```text
A minimal 3D illustration of two unbranded devices in matte dark slate (#1C2430), a laptop and a phone, joined by one continuous sky blue (#39AFFF) ribbon that forms a smooth closed link between them, with a slightly deeper blue where it overlaps. A few tiny soft blue spheres float nearby as a restrained celebration. Same material and lighting as the attached references. Transparent background, centered, square.
```
- **검수:** A-03과 나란히 놓았을 때 전후 관계로 읽힘

### A-05 DMG 설치 창 배경
- **파일명:** `dmg-background.png` 660×400, `dmg-background@2x.png` 1320×800
- **용도:** macOS 설치 창. 왼쪽 앱 아이콘(180, 200), 오른쪽 Applications(480, 200) 자리
- **참고 이미지:** `packages/brand/source/app_icon_1024.png`(색)
- **필요 시점:** S12
```text
A very quiet, wide background for a software installer window. Soft light blue-grey gradient (#F4F8FC to #E3EEF9) with one subtle, large, blurred sky blue ribbon curve flowing from left to right across the middle, suggesting direction of movement. The left third and right third must remain clean and nearly empty so icons can be placed on top. Extremely low contrast, flat, elegant. Aspect ratio 33:20.
```
- **검수:** 아이콘 아래에 검은 파일 이름이 올라가도 읽힘. 화살표가 필요하면 코드로 추가

### L-01 랜딩 첫 화면 배경
- **파일명:** `landing-hero.png` / 3200×2000 (`.avif`, `.webp`로 변환)
- **용도:** `sharely.stream` 첫 화면. 앞에 실제 앱 캡처를 얹음
- **참고 이미지:** `packages/brand/source/app_icon_1024.png`(형태와 색)
- **필요 시점:** S17
```text
An abstract, cinematic wide background on near-black blue (#0B0F14). One oversized, thick, softly glossy ribbon in sky blue (#39AFFF) sweeps in from the right edge, folds over itself once with a deeper blue overlap (#1E88E5), and exits at the lower left. Fine, realistic soft shadows, matte-satin surface, very subtle grain. The upper left and center areas stay dark and empty for a headline and product screenshot. Restrained, premium, calm. Aspect ratio 16:10.
```
- **검수:** 왼쪽 위에 흰 제목을 올렸을 때 대비 4.5:1 이상, 변환 후 250KB 이하

### L-02 "네트워크가 달라도" 삽화
- **파일명:** `landing-anywhere.png` / 2400×1600, 투명 배경
- **용도:** 다른 네트워크에서도 공유되는 점 설명
- **참고 이미지:** 완성된 A-01
- **필요 시점:** S17
```text
A minimal 3D illustration showing two small separate floating islands in matte dark slate (#1C2430): one holds a simplified desk with an unbranded laptop, the other holds a simplified cafe table with an unbranded phone. A single sky blue (#39AFFF) ribbon arcs high between them, passing through one small smooth sphere at its peak. Same material and lighting as the attached reference. Wide composition with generous space, transparent background, 3:2.
```
- **검수:** 두 장소가 떨어져 있고 중간 지점(중계 서버)을 지나는 것이 보임

### L-03 "우리도 볼 수 없어요" 삽화
- **파일명:** `landing-private.png` / 1600×1600, 투명 배경
- **용도:** 종단간 암호화 설명
- **참고 이미지:** 완성된 A-01
- **필요 시점:** S17
```text
A minimal 3D illustration of a small sky blue (#39AFFF) card fully enclosed inside a smooth, frosted, translucent dark capsule. The card shape is visible only as a soft blurred glow, so its content cannot be read. A simple rounded keyhole detail sits on the front of the capsule. A short ribbon enters one side and leaves the other. Same material and lighting as the attached reference. Transparent background, centered, square.
```
- **검수:** 자물쇠 클립아트처럼 보이지 않음

### L-04 공유 썸네일 배경
- **파일명:** `og-background.png` / 2400×1260
- **용도:** 링크 공유 미리보기의 배경. 로고와 문구는 `og-ko.png`, `og-en.png`로 코드에서 합성
- **참고 이미지:** 완성된 L-01
- **필요 시점:** S17
```text
A wide abstract background matching the attached reference: near-black blue (#0B0F14) with a thick satin sky blue ribbon (#39AFFF) folding once along the right third of the frame. The left two thirds are completely clean and dark for text. Subtle grain, soft shadows, no other objects. Aspect ratio 1.9:1.
```
- **검수:** 600×315로 줄여도 로고와 제목이 읽힘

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
| A-01 ~ A-05 | 대기 | 사용자 생성 또는 연결된 생성 도구 사용 |
| L-01 ~ L-04 | 대기 | A-01 완성 후 진행하면 스타일을 맞추기 쉬움 |
| C-01 ~ C-08 | 대기 | S17 |
