# 테스트 벡터

`v1.json`은 TypeScript와 Kotlin 구현이 **같은 바이트**를 만들고 읽는지 확인하는 값입니다. 키와 내용은 모두 이 파일을 위해 만든 가짜이며 어디에도 쓰이지 않습니다.

- 이진값은 패딩 없는 base64url입니다. 개인키는 PKCS #8, 공개키는 압축하지 않은 65바이트입니다.
- `plaintext`는 UTF-8 문자열 그대로이거나, `plaintextBytes`일 때 base64url입니다.
- 무작위 값(nonce, HPKE 임시 키)이 고정돼 있어 암호화 결과도 똑같이 나와야 합니다. ECDSA 서명만 매번 다르므로 **검증**만 합니다.
- `invalid`의 항목은 모두 거부해야 합니다.
- 바이트 형식은 [프로토콜](../../../docs/architecture/protocol.md#고정된-바이트-형식), 키 구조는 [보안 설계](../../../docs/architecture/security.md)에 있습니다.

`pnpm --filter @sharely/crypto vectors`로 다시 만듭니다. 이미 있는 키와 서명은 그대로 씁니다. **이미 배포한 버전의 값이 바뀌면 기존 기기와 통신할 수 없으므로**, 형식을 바꿀 때는 `v2.json`을 새로 만듭니다.
