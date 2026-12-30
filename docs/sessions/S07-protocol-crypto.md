# S07. 프로토콜, 암호화, 코어

[← S06b](S06b-spike-iphone.md) · [세션 목록](README.md) · [S08 →](S08-relay.md)

## 목표
모든 앱과 서버가 공유할 데이터 형식과 암호화를 순수 TypeScript로 확정한다.

## 작업 환경
Windows · 브랜치 `feat/protocol-crypto`

## 선행 조건
- S02 병합
- [S06b](S06b-spike-iphone.md) 병합

## 먼저 읽을 문서
- [architecture/protocol.md](../architecture/protocol.md)
- [architecture/security.md](../architecture/security.md)
- [product/pairing.md](../product/pairing.md)
- [decisions/0003-e2ee.md](../decisions/0003-e2ee.md)

## 범위
**포함**

- `core`, `protocol`, `crypto`, `platform` 인터페이스
- 공용 테스트 벡터

**제외**

- 네트워크와 저장소 구현(S08, S09)
- Kotlin 구현(S14)

## S02에서 넘어온 것
- 공용 tsconfig(`base.json`)에는 DOM과 Node 타입이 없어 전역 `crypto`의 타입도 없습니다. DOM 전체를 켜지 말고 WebCrypto에 필요한 타입만 넣는 방법을 정합니다.
- `core`의 `Result`, `protocol`의 `checkVersion`, `crypto`의 `equalBytes`는 최소 예시입니다. 설계에 맞게 바꿔도 됩니다.

## S04에서 넘어온 것
- QR은 이미 연결된 기기만 보여 줍니다. 새 기기가 QR을 보여 주는 절차는 만들지 않아도 됩니다.
- 복구 코드는 등록키와 같은 칸에 입력하므로 `SRCV-` 같은 구분할 수 있는 접두어가 필요합니다. 프로토타입의 형식 검사는 `packages/features/src/pairing/start-entry.ts`에 있습니다.

## S06에서 넘어온 것
- Android는 자기가 클립보드에 쓴 내용도 새 복사로 감지합니다. 받은 항목을 다시 보내지 않도록 `core`의 보호된 내용 정책 옆에 반복 전송을 막는 규칙을 둡니다.

## S06b에서 넘어온 것
- 아이폰 단축어를 채택했습니다. relay가 공개키로 봉인만 하는 `@sharely/crypto/seal`과 테스트 벡터를 만듭니다. 조건은 [보안 설계](../architecture/security.md#예외-아이폰-단축어)에 있고 정확한 형식은 여기서 정합니다.
- 단축어로 들어온 항목은 파일 이름을 모르고 서버가 봉인했다는 점을 겉 정보로 구분할 수 있어야 합니다.

## 작업
1. `core`: 항목, 기기, 공간, 받는 대상, 만료, 한도, 보호된 내용 정책
2. `protocol`: 메시지 스키마, 버전 협상, 오류 코드, 64KB 기준
3. `crypto`: 기기 키, 공간 키와 교체, 항목 암호화, 파일 조각, QR 연결, 6자리 연결의 약속값과 그림 확인, 복구 코드
4. 연결 절차를 단계별 상태로 구현해 순서가 어긋난 메시지를 거부
5. 변조, 순서 변경, 잘라내기, 잘못된 키, 재전송, 만료 테스트
6. JSON 테스트 벡터 작성. 무작위 값을 고정해 다른 언어에서도 재현 가능하게
7. 실제 브라우저 엔진(Chromium, WebKit)에서 테스트 실행
8. `platform` 인터페이스와 메모리 기반 가짜 구현

## 완료 기준
- [ ] 테스트 벡터가 Node, Chromium, WebKit에서 모두 통과
- [ ] 중간자가 공개키를 바꾸면 연결이 실패하는 테스트
- [ ] 암호문 한 비트를 바꾸면 항상 실패
- [ ] `core`, `protocol`, `crypto`가 플랫폼 코드를 가져오지 않음

## 검증 방법
- 무작위 입력 테스트로 암호화 후 복호화가 같은지 확인
- 별도 관점에서 보안 문서와 구현을 한 줄씩 대조

## 위험과 대안
- 절차를 직접 설계하는 실수 → 표준 구성만 조합하고 의심되면 검증된 규격(HPKE 등)과 비교해 교체
- WebKit의 키 저장 차이 → S15 전에 확인

## 다음 세션에 넘길 것
- 확정된 `protocol.md`와 `security.md`
- 테스트 벡터 위치

## 복사용 프롬프트

```text
Sharely S07 "프로토콜, 암호화, 코어" 세션을 진행해 줘.

먼저 CLAUDE.md와 docs/sessions/S07-protocol-crypto.md를 읽고, 이어서 아래 문서를 읽어 줘.
- docs/architecture/protocol.md
- docs/architecture/security.md
- docs/product/pairing.md
- docs/decisions/0003-e2ee.md

목표: 모든 앱과 서버가 공유할 데이터 형식과 암호화를 순수 TypeScript로 확정한다.

이번 세션에서 특히 중요한 점:
암호 알고리즘은 직접 만들지 말고 WebCrypto만 써 줘. 구현 전에 연결 절차와 키 구조를 짧게 정리하고 공격 시나리오별로 검토한 뒤 시작해 줘. 문서와 다르게 해야 할 이유가 있으면 문서를 먼저 고쳐 줘.

진행 방법:
1. 선행 조건이 끝났는지 실제로 확인하고, 빠진 것이 있으면 먼저 알려 줘.
2. 저장소의 현재 코드와 문서를 비교하고, 달라진 라이브러리와 플랫폼 제한은 공식 문서로 다시 확인해 줘.
3. 짧은 구현 계획을 세운 뒤 최신 main에서 `feat/protocol-crypto` 브랜치를 만들어 진행해 줘.
4. 세션 문서의 "제외" 항목은 하지 말고, 필요해 보이면 제안만 해 줘.
5. 완료 기준을 하나씩 실제로 검증해 줘. 확인하지 못한 것은 이유와 함께 그대로 적어 줘.
6. 세션 문서의 "세션 결과", docs/README.md의 진행표, 바뀐 설계 문서와 다음 세션 문서를 갱신해 줘.
7. PR을 열고 내가 직접 할 일을 정리해 줘. 병합은 내가 할게.
```

## 세션 결과
_세션이 끝나면 작성합니다: 완료한 것, 계획과 달라진 것, 확인하지 못한 것, PR 링크._
