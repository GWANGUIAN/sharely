import * as z from "zod/mini";

/** A file that this app may read. `ref` comes from Rust, which made sure that it was given to us. */
export const fileInfo = z.object({
  name: z.string(),
  mime: z.string(),
  size: z.number(),
  modifiedAt: z.nullable(z.number()),
  ref: z.string(),
});
export type FileInfo = z.infer<typeof fileInfo>;

const event = <Type extends string>(type: Type) => z.object({ type: z.literal(type) });

/** The same list as `Event` in `app.rs`. */
const nativeEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("hotkey"), id: z.number() }),
  z.object({
    type: z.literal("hotkey-arrow"),
    id: z.number(),
    arrow: z.enum(["left", "right"]),
  }),
  z.object({ type: z.literal("hotkey-released"), id: z.number(), isSameApp: z.boolean() }),
  z.object({ type: z.literal("copied"), text: z.string(), isProtected: z.boolean() }),
  z.object({
    type: z.literal("lifecycle"),
    event: z.enum(["resumed", "paused", "online", "offline"]),
  }),
  z.object({ type: z.literal("notification-opened"), id: z.string() }),
  event("files-over"),
  event("files-left"),
  z.object({ type: z.literal("files-dropped"), files: z.readonly(z.array(fileInfo)) }),
  z.object({
    type: z.literal("maximize-button"),
    state: z.enum(["hover", "press", "leave"]),
  }),
  z.object({ type: z.literal("size"), isMaximized: z.boolean(), isFullScreen: z.boolean() }),
  event("hidden"),
  event("access-granted"),
  z.object({ type: z.literal("overlay-action"), action: z.unknown() }),
]);
export type NativeEvent = z.infer<typeof nativeEvent>;

/** Null for something else. */
export const parseNativeEvent = (value: unknown): NativeEvent | null =>
  nativeEvent.safeParse(value).data ?? null;
