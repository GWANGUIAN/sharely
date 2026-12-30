import { err, ok, type Result, type Roster } from "@sharely/core";
import { type Bytes, fromBase64Url, fromUtf8 } from "./bytes.ts";
import { parseJson } from "./content.ts";
import { rosterSchema, type SignedRoster } from "./schema.ts";

/** Reads a roster without checking its signature. `body` is what the signature covers. */
export function readRoster(
  signed: SignedRoster,
): Result<{ roster: Roster; body: Bytes }, "invalid-roster"> {
  const body = fromBase64Url(signed.body);
  if (body === null) return err("invalid-roster");
  const parsed = rosterSchema.safeParse(parseJson(fromUtf8(body)));
  return parsed.success ? ok({ roster: parsed.data, body }) : err("invalid-roster");
}
