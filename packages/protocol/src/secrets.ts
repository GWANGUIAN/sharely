import type { Result } from "@sharely/core";
import { err, ok } from "@sharely/core";
import * as z from "zod/mini";
import { type Bytes, fromUtf8, toUtf8 } from "./bytes.ts";
import { parseJson } from "./content.ts";
import { hash, signedRosterSchema } from "./schema.ts";

// These only ever travel encrypted. The server never sees them.

const welcomeSchema = z.object({ roster: signedRosterSchema, spaceKey: hash });
/** What a connected device gives a new one. */
export type Welcome = z.infer<typeof welcomeSchema>;

const recoverySchema = z.object({
  signPrivate: z.string(),
  agreePrivate: z.string(),
  roster: signedRosterSchema,
});
/** What the recovery code unlocks. */
export type RecoveryBundle = z.infer<typeof recoverySchema>;

export const encodeSecret = (content: Welcome | RecoveryBundle): Bytes =>
  toUtf8(JSON.stringify(content));

const reader =
  <Content>(schema: z.ZodMiniType<Content>) =>
  (bytes: Bytes): Result<Content, "invalid-content"> => {
    const parsed = schema.safeParse(parseJson(fromUtf8(bytes)));
    return parsed.success ? ok(parsed.data) : err("invalid-content");
  };

export const decodeWelcome = reader<Welcome>(welcomeSchema);
export const decodeRecovery = reader<RecoveryBundle>(recoverySchema);
