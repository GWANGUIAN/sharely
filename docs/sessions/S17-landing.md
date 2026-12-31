# S17. 랜딩 페이지와 README

[← S16](S16-release.md) · [세션 목록](README.md) · [S18 →](S18-launch.md)

## 목표
`sharely.stream`에 실제 앱 화면을 활용한 고품질 소개 페이지를 열고, 같은 인상의 README를 완성한다.

## 작업 환경
Windows (맥 화면은 MacBook에서 촬영) · 브랜치 `feat/landing`

## 선행 조건
- S16 병합
- [M-03 이미지](../manual-tasks.md#m-03-이미지-생성) L-01 ~ L-04. 원본은 `packages/brand/generated/`. L-01은 배경이 `#0B0F14`보다 어두우므로 페이지와 이어지는 곳을 맞춤

## 먼저 읽을 문서
- [assets/image-prompts.md](../assets/image-prompts.md)
- [product/vision.md](../product/vision.md)
- [product/feature-matrix.md](../product/feature-matrix.md)
- [decisions/0007-distribution.md](../decisions/0007-distribution.md)

## 범위
**포함**

- `apps/landing` 한국어와 영어
- 실제 앱 캡처와 녹화 C-01 ~ C-08
- `README.md`와 `README.en.md`

**제외**

- 블로그, 결제, 공개 가입
- 실제로 동작하지 않는 기능 홍보

## S16에서 넘어온 것
- 다운로드 주소는 첫 릴리스를 공개한 뒤부터 동작합니다. `node scripts/check-release.mjs <버전>`이 세 주소를 확인합니다.
- 랜딩 배포는 `.github/workflows/deploy.yml`에 웹앱처럼 작업을 추가합니다. `apps/landing/**`도 실행 조건에 넣습니다.
- 버전은 저장소 맨 위 `package.json`에 있습니다. 배포와 되돌리기는 [배포와 업데이트](../architecture/release.md)를 봅니다.
- macOS 안내에 적을 것: 처음 열 때 허용이 필요하고, DMG로 직접 새 버전을 덮어쓰면 키체인을 한 번 묻습니다(`항상 허용`). 앱 안에서 업데이트하면 묻지 않습니다.

## S15에서 넘어온 것
- 다운로드 버튼은 `https://app.sharely.stream/download/windows|macos|android`를 씁니다.
- 아이폰은 `https://app.sharely.stream`을 Safari로 열라고만 안내합니다. 설치 순서는 iOS 버전마다 달라 그 페이지가 알려 줍니다.
- 실제 iPhone에서 확인하기 전에는 아이폰의 알림과 단축어를 약속하지 않습니다([M-23](../manual-tasks.md#m-23-iphone-직접-확인)).

## 작업
1. 구성: 첫 화면 → 단축키 시연 → 기기 조합 → 연결 방법 → 개인정보 보호 → 플랫폼별 기능과 제한 → 다운로드 → 자주 묻는 질문
2. 예시 데이터로 실제 앱을 캡처하고 녹화. 개인 알림, 이름, 이메일이 보이지 않게 확인
3. 방문 기기에 맞는 다운로드 버튼을 먼저 보여 주고 나머지도 제공. 아이폰은 `app.sharely.stream` 설치 안내
4. 등록키가 필요하다는 점을 다운로드 근처에 표시
5. 스크롤 애니메이션: 리본이 기기 사이를 이어 주는 하나의 주제로 통일. 위치와 투명도만 사용
6. 움직임 줄이기 설정이면 정지 화면, 자바스크립트가 없어도 내용 표시
7. `/ko`, `/en`, 첫 방문 언어 선택과 기억, `hreflang`, 언어별 공유 썸네일, 사이트맵
8. Windows SmartScreen, macOS 첫 실행, Android 설치 안내
9. 개인정보 안내: 서버가 아는 것과 모르는 것
10. **README:** 로고, 한 줄 소개, 언어 전환, 상태 배지, 대표 캡처, 짧은 시연 GIF 또는 영상, 다운로드 표, 주요 기능, 플랫폼별 지원표, 보안 요약, 구조 그림, 개발 시작 방법, 문서 링크
11. README 이미지는 어두운/밝은 GitHub 테마 모두에서 보이게 준비하고 저장소 용량을 고려해 압축

## 완료 기준
- [ ] 모바일 Lighthouse 성능 95, 접근성 100, 검색 최적화 100
- [ ] 375px ~ 1920px에서 한/영 모두 깨짐 없음
- [ ] 모든 다운로드 버튼이 실제 최신 파일로 연결
- [ ] 스크롤 애니메이션이 S20+에서 끊기지 않음
- [ ] README가 GitHub의 어두운/밝은 테마와 모바일에서 제대로 보이고 모든 링크가 동작

## 검증 방법
- 운영 주소를 실제 PC, S20+, iPhone으로 확인
- 느린 네트워크와 움직임 줄이기 설정으로 확인
- 기능 문구를 기능표와 하나씩 대조
- GitHub에서 렌더링된 README를 직접 확인

## 위험과 대안
- 영상 때문에 느려짐 → 화면에 들어올 때만 불러오고 포스터 제공
- 애니메이션이 과함 → 구역마다 핵심 움직임 하나

## 다음 세션에 넘길 것
- 캡처 원본과 다시 찍는 방법
- 배포된 주소

## 복사용 프롬프트

```text
Sharely S17 "랜딩 페이지와 README" 세션을 진행해 줘.

먼저 CLAUDE.md와 docs/sessions/S17-landing.md를 읽고, 이어서 아래 문서를 읽어 줘.
- docs/assets/image-prompts.md
- docs/product/vision.md
- docs/product/feature-matrix.md
- docs/decisions/0007-distribution.md

목표: `sharely.stream`에 실제 앱 화면을 활용한 고품질 소개 페이지를 열고, 같은 인상의 README를 완성한다.

이번 세션에서 특히 중요한 점:
흔한 템플릿처럼 보이지 않게, 로고의 리본이 기기들을 이어 주는 아이디어로 예쁘고 깔끔하게 만들어 줘. 앱 화면은 AI로 만들지 말고 실제 앱을 캡처하거나 녹화해서 써 줘. 첫 화면 디자인을 먼저 보여 주고 확인받은 뒤 나머지를 진행하고, 마지막에 README도 랜딩과 같은 느낌으로 한국어와 영어 모두 예쁘게 작성해 줘.

진행 방법:
1. 선행 조건이 끝났는지 실제로 확인하고, 빠진 것이 있으면 먼저 알려 줘.
2. 저장소의 현재 코드와 문서를 비교하고, 달라진 라이브러리와 플랫폼 제한은 공식 문서로 다시 확인해 줘.
3. 짧은 구현 계획을 세운 뒤 최신 main에서 `feat/landing` 브랜치를 만들어 진행해 줘.
4. 세션 문서의 "제외" 항목은 하지 말고, 필요해 보이면 제안만 해 줘.
5. 완료 기준을 하나씩 실제로 검증해 줘. 확인하지 못한 것은 이유와 함께 그대로 적어 줘.
6. 세션 문서의 "세션 결과", docs/README.md의 진행표, 바뀐 설계 문서와 다음 세션 문서를 갱신해 줘.
7. PR을 열고 내가 직접 할 일을 정리해 줘. 병합은 내가 할게.
```

## 세션 결과
PR: [#28](https://github.com/GWANGUIAN/sharely/pull/28)

**완료한 것**

- `apps/landing` 한국어와 영어: 첫 화면, 단축키 시연, 기기 조합, 연결 방법, 개인정보, 기능표, 다운로드, 질문
- 실제 앱 캡처: Windows 타임라인과 기기 추가 화면, Android 타임라인. 예시 내용으로 채워 찍는 도구는 `tools/device/scripts/capture`
- 언어 선택과 기억, `hreflang`, 사이트맵, 언어별 공유 그림
- `README.md`, `README.en.md`, [소개 페이지 문서](../architecture/landing.md)
- 배포 설정과 `release` 명령. 실제 배포는 하지 않음

**완료 기준**

| 기준 | 결과 |
|---|---|
| 모바일 Lighthouse 95 / 100 / 100 | 한국어와 영어 모두 99 / 100 / 100. 이 PC에서 띄운 빌드로 측정했고 운영 주소는 아님 |
| 375 ~ 1920px | 375, 768, 1120, 1440, 1920에서 두 언어 모두 가로 넘침 없음 |
| 다운로드 버튼 | **미확인.** 릴리스가 없어 세 주소가 404 |
| S20+ 스크롤 | **미확인.** 배포한 뒤 확인 |
| README | 파일 링크는 모두 확인. GitHub 화면은 PR에서 확인할 것 |

**계획과 달라진 것**

- 첫 화면에서 네트워크와 암호화 문구를 빼고 단축키를 제목 옆에 넣음(사용자 결정)
- OS 로고 대신 직접 그린 기기 아이콘. Apple과 Microsoft가 허가 없는 로고 사용을 금지함
- L-02는 쓰지 않음. 기기 조합은 글과 SVG 리본으로 표현
- README의 시연 영상은 넣지 않음. 실제 녹화가 필요함
- `deploy.yml`은 건드리지 않음(사용자 지시). 소개 페이지 작업을 넣으면 웹앱처럼 자동으로 배포됨

**찍지 못한 화면**

- C-02: MacBook 필요 · C-04: 실제 iPhone 필요 · C-05 ~ C-07: 두 기기를 함께 녹화해야 함 · C-08: 이 PC에 설치된 Sharely가 단축키를 쓰고 있음
