import * as z from "zod/mini";

/** A file that this app may read. `ref` comes from Kotlin, which made sure that it was given to us. */
export const fileInfo = z.object({
  name: z.string(),
  mime: z.string(),
  size: z.number(),
  modifiedAt: z.nullable(z.number()),
  ref: z.string(),
});
export type FileInfo = z.infer<typeof fileInfo>;

const event = <Type extends string>(type: Type) => z.object({ type: z.literal(type) });

/** What `Bridge.tell` sends. */
const nativeEvent = z.discriminatedUnion("type", [
  /** Kotlin wants to work on the database, for example because the app is not in front any more. */
  event("hand-over"),
  event("take-back"),
  event("wake"),
  event("back"),
  z.object({ type: z.literal("push-id"), id: z.string() }),
  z.object({ type: z.literal("notification-opened"), id: z.string() }),
]);
export type NativeEvent = z.infer<typeof nativeEvent>;

/** Null for something else. */
export function parseNativeEvent(text: string): NativeEvent | null {
  try {
    return nativeEvent.safeParse(JSON.parse(text)).data ?? null;
  } catch {
    return null; // Not JSON, so not from the app.
  }
}
