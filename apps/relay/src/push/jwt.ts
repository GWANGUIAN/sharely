import { toBase64Url, toUtf8 } from "@sharely/protocol";

const encode = (value: object) => toBase64Url(toUtf8(JSON.stringify(value)));

/** `sign` gets the bytes that the signature covers. */
export async function createJwt(
  algorithm: "ES256" | "RS256",
  claims: Record<string, string | number>,
  sign: (data: Uint8Array<ArrayBuffer>) => Promise<ArrayBuffer>,
): Promise<string> {
  const unsigned = `${encode({ typ: "JWT", alg: algorithm })}.${encode(claims)}`;
  return `${unsigned}.${toBase64Url(new Uint8Array(await sign(toUtf8(unsigned))))}`;
}
