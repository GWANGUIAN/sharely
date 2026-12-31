# 소개 페이지

`sharely.stream`에서 보이는 정적 페이지입니다. 코드는 `apps/landing`(Astro), 문구는 `@sharely/i18n/landing`에 있습니다. 앱이 이 문구를 함께 싣지 않도록 앱 문구와 나눴습니다.

## 주소
| 주소 | 내용 |
|---|---|
| `/` | 전에 고른 언어, 없으면 브라우저 언어로 이동. 스크립트가 없으면 언어 두 개를 보여 줌 |
| `/ko`, `/en` | 소개 페이지 |
| `/healthz` | 배포한 버전. Worker가 답하는 유일한 주소이고 나머지는 파일 그대로 제공 |

응답 헤더는 `public/_headers`에 있습니다.

## 디자인
- 리본 하나가 기기를 잇습니다. 첫 화면은 L-01 그림을 앞뒤 두 장으로 잘라 폰을 접힌 곳에 끼웠고, 다른 구역은 `satin.astro`가 SVG로 그립니다.
- 첫 화면의 위치는 모두 L-01의 픽셀 좌표입니다. `--u`가 그림 1픽셀의 크기입니다.
- 움직임은 CSS 스크롤 애니메이션이고 위치와 투명도만 바꿉니다. 지원하지 않는 브라우저와 움직임 줄이기 설정에서는 끝난 모습이 보입니다. 줄여 쓰는 `animation` 속성은 쓰지 않습니다. 빌드가 스크롤 설정까지 한 줄로 합쳐 브라우저가 무시하기 때문이며, `build`가 이를 검사합니다. **움직임은 개발 화면이 아니라 빌드한 페이지에서 확인합니다.**
- 스크립트는 방문 기기의 다운로드 카드를 앞으로 옮기기, Mac 단축키 표시, 언어 기억에만 씁니다. 없어도 내용은 모두 보입니다.
- Apple과 Microsoft는 허가 없는 로고 사용을 금지하고([Apple](https://www.apple.com/legal/intellectual-property/guidelinesfor3rdparties.html), [Microsoft](https://www.microsoft.com/en-us/legal/intellectualproperty/trademarks)) Android 로봇은 승인 조건이 있습니다. 그래서 로고 대신 직접 그린 기기 아이콘(`device-icon.astro`)을 씁니다.
- 기기별 표에서 Windows와 Mac의 보내기·붙여넣기 기본 단축키에 변경 가능 여부를 표시합니다. 푸터의 저장소 링크는 GitHub 마크를 쓰고 화면 읽기 프로그램에는 현재 언어로 링크 이름을 제공합니다.
- 기능 문구는 [기기별 기능표](../product/feature-matrix.md)에서 확인된 것만 씁니다.

## 그림 다시 만들기
| 명령 | 결과 |
|---|---|
| `pnpm --filter @sharely/landing pictures` | 리본 두 장과 캡슐. 원본은 `packages/brand/generated/` |
| `pnpm --filter @sharely/landing share-images` | 링크를 보냈을 때 보이는 언어별 그림 |
| `pnpm --filter @sharely/landing readme-images` | README 대표 그림. 먼저 `build` 실행 |

앱 화면은 실제 앱을 예시 내용으로 채워 찍습니다. 로컬 중계 서버와 임시 데이터를 쓰고 끝나면 지우므로, 설치된 Sharely와 운영 서버는 건드리지 않습니다. 사용법은 `tools/device/scripts/capture/capture.ts` 맨 위에 있습니다. 결과를 `apps/landing/src/assets/screens/`에 넣습니다.

- Android는 `ANDROID_SERIAL`로 기기를 고릅니다. S20+에서는 Play 프로텍트가 개발용 앱 설치를 막아 에뮬레이터로 찍었습니다.
- `captures`라는 폴더 이름은 `.gitignore`에 있어 커밋되지 않습니다.

## 배포
`main`에 병합한 내용이 이 페이지나 이 페이지가 쓰는 패키지를 바꾸면 `deploy-landing.yml`이 배포합니다. 앱 릴리스와 서로 기다리지 않습니다. 버전을 확인하고 실패하면 되돌립니다. 직접 할 때는 `pnpm --filter @sharely/landing release`를 씁니다.

첫 릴리스를 공개하기 전에는 다운로드 버튼이 "준비 중" 화면으로 연결됩니다.
