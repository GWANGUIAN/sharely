// The few web globals that Node, browsers and Workers all have. `core`, `protocol` and `crypto`
// must not see the rest of the DOM, so this file replaces "lib": ["dom"] for them.
// Apps compile the same sources against their own full types.

type BufferSource = ArrayBuffer | ArrayBufferView<ArrayBuffer>;

type KeyUsage =
  "decrypt" | "deriveBits" | "deriveKey" | "encrypt" | "sign" | "unwrapKey" | "verify" | "wrapKey";

interface CryptoKey {
  readonly algorithm: { name: string };
  readonly extractable: boolean;
  readonly type: "private" | "public" | "secret";
  readonly usages: KeyUsage[];
}

/** Only to recognise a key that a store gives back. Keys come from `crypto.subtle`. */
declare const CryptoKey: { new (): CryptoKey; prototype: CryptoKey };

interface CryptoKeyPair {
  privateKey: CryptoKey;
  publicKey: CryptoKey;
}

interface AesGcmParams {
  name: "AES-GCM";
  iv: BufferSource;
  additionalData: BufferSource;
}

interface HkdfParams {
  name: "HKDF";
  hash: "SHA-256";
  salt: BufferSource;
  info: BufferSource;
}

interface EcdsaParams {
  name: "ECDSA";
  hash: "SHA-256";
}

interface EcKeyParams {
  name: "ECDH" | "ECDSA";
  namedCurve: "P-256";
}

interface HmacParams {
  name: "HMAC";
  hash: "SHA-256";
}

interface SubtleCrypto {
  decrypt(algorithm: AesGcmParams, key: CryptoKey, data: BufferSource): Promise<ArrayBuffer>;
  deriveBits(
    algorithm: HkdfParams | { name: "ECDH"; public: CryptoKey },
    baseKey: CryptoKey,
    length: number,
  ): Promise<ArrayBuffer>;
  digest(algorithm: "SHA-256", data: BufferSource): Promise<ArrayBuffer>;
  encrypt(algorithm: AesGcmParams, key: CryptoKey, data: BufferSource): Promise<ArrayBuffer>;
  exportKey(format: "pkcs8" | "raw", key: CryptoKey): Promise<ArrayBuffer>;
  generateKey(
    algorithm: EcKeyParams,
    extractable: boolean,
    keyUsages: readonly KeyUsage[],
  ): Promise<CryptoKeyPair>;
  importKey(
    format: "pkcs8" | "raw",
    keyData: BufferSource,
    algorithm: EcKeyParams | HmacParams | "AES-GCM" | "HKDF",
    extractable: boolean,
    keyUsages: readonly KeyUsage[],
  ): Promise<CryptoKey>;
  sign(algorithm: EcdsaParams | "HMAC", key: CryptoKey, data: BufferSource): Promise<ArrayBuffer>;
  verify(
    algorithm: EcdsaParams | "HMAC",
    key: CryptoKey,
    signature: BufferSource,
    data: BufferSource,
  ): Promise<boolean>;
}

declare const crypto: {
  readonly subtle: SubtleCrypto;
  getRandomValues(array: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer>;
  randomUUID(): string;
};

declare class TextEncoder {
  encode(input: string): Uint8Array<ArrayBuffer>;
}

declare class TextDecoder {
  constructor(label: "utf-8", options: { fatal: boolean; ignoreBOM: boolean });
  decode(input: BufferSource): string;
}
