// More exact than the generated types, and the same as what `@sharely/crypto` is written against.

interface SubtleCrypto {
  generateKey(
    algorithm: { name: "ECDH" | "ECDSA"; namedCurve: "P-256" },
    extractable: boolean,
    usages: readonly string[],
  ): Promise<CryptoKeyPair>;
  importKey(
    format: "pkcs8" | "raw",
    data: ArrayBuffer | ArrayBufferView,
    algorithm: SubtleCryptoImportKeyAlgorithm,
    extractable: boolean,
    usages: readonly string[],
  ): Promise<CryptoKey>;
}
