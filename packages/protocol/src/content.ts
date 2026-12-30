import { chunkCount, err, ok, type Result } from "@sharely/core";
import * as z from "zod/mini";
import { type Bytes, fromUtf8, toUtf8 } from "./bytes.ts";
import { count, hash } from "./schema.ts";

/** How to fetch and open content that is too large for the message itself. */
const fileSchema = z
  .object({
    /** 256-bit key of this file only. */
    key: hash,
    size: count,
    chunks: z.int().check(z.positive()),
  })
  .check(z.refine((file) => file.chunks === chunkCount(file.size)));
export type FileReference = z.infer<typeof fileSchema>;

const source = z.optional(z.object({ app: z.optional(z.string()) }));
const inlineText = z.object({ kind: z.literal("text"), text: z.string(), source });
const longText = z.object({
  kind: z.literal("text"),
  file: fileSchema,
  /** The beginning, to show before the rest arrives. */
  preview: z.string(),
  source,
});
const named = {
  name: z.string().check(z.minLength(1), z.maxLength(255)),
  mime: z.string().check(z.maxLength(255)),
  file: fileSchema,
  source,
};
const schemas = {
  text: z.union([inlineText, longText]),
  link: z.object({
    kind: z.literal("link"),
    url: z.url({ protocol: /^https?$/ }),
    title: z.optional(z.string()),
    source,
  }),
  image: z.object({
    kind: z.literal("image"),
    ...named,
    /** Small picture as a base64url WebP or JPEG. */
    preview: z.optional(z.string()),
  }),
  file: z.object({ kind: z.literal("file"), ...named }),
};

export type ItemContent = z.infer<(typeof schemas)[keyof typeof schemas]>;

/** Made by a newer app. Shown as "update to see this item". */
export interface UnknownContent {
  kind: "unknown";
}

export function encodeContent(content: ItemContent): Bytes {
  return toUtf8(JSON.stringify(content));
}

const isKnownKind = (kind: string): kind is keyof typeof schemas => Object.hasOwn(schemas, kind);

export function decodeContent(
  bytes: Bytes,
): Result<ItemContent | UnknownContent, "invalid-content"> {
  const value = parseJson(fromUtf8(bytes));
  const tagged = z.object({ kind: z.string() }).safeParse(value);
  if (!tagged.success) return err("invalid-content");
  const { kind } = tagged.data;
  if (!isKnownKind(kind)) return ok({ kind: "unknown" });
  const content = schemas[kind].safeParse(value);
  return content.success ? ok(content.data) : err("invalid-content");
}

/** Returns undefined, which JSON cannot contain, when the text is not JSON. */
export function parseJson(text: string | null): unknown {
  if (text === null) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined; // Untrusted text. The schema check that follows reports it.
  }
}
