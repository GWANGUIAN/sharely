// Reads the signatures that installed apps check before an update, as minisign writes them.
import { createHash, createPublicKey, verify } from "node:crypto";

/** The start of every Ed25519 key in this form. The 32 bytes of the key follow. */
const KEY_START = Buffer.from("302a300506032b6570032100", "hex");

const lineOf = (text, index) => Buffer.from(text.split("\n")[index] ?? "", "base64");
const decode = (text) => Buffer.from(text, "base64").toString("utf8");

/** Why the apps would refuse this file as an update to `version`. Null when they take it. */
export function problemOf({ file, signature, publicKey, version }) {
  const key = lineOf(decode(publicKey), 1);
  const text = decode(signature);
  const signed = lineOf(text, 1);
  const comment = /^trusted comment: (.*)$/m.exec(text)?.[1] ?? "";
  if (key.length !== 42 || signed.length !== 74) return "the key or the signature is damaged";
  if (!key.subarray(2, 10).equals(signed.subarray(2, 10))) return "it is signed with another key";
  const ours = createPublicKey({
    key: Buffer.concat([KEY_START, key.subarray(10)]),
    format: "der",
    type: "spki",
  });
  const hash = createHash("blake2b512").update(file).digest();
  if (signed.subarray(0, 2).toString() !== "ED" || !verify(null, hash, ours, signed.subarray(10)))
    return "the signature is not of this file";
  const all = Buffer.concat([signed.subarray(10), Buffer.from(comment)]);
  if (!verify(null, all, ours, lineOf(text, 3))) return "the comment of the signature was changed";
  const [, forVersion] = /\bversion:(\S+)/.exec(comment) ?? [];
  if (forVersion !== version) return `it is signed for version ${forVersion ?? "(none)"}`;
  return null;
}
