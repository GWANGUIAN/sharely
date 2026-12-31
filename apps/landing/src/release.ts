import * as z from "zod/mini";

const size = z.int().check(z.positive());

/** What `/release.json` answers: the newest public version and its downloads, in bytes. */
export const releaseSchema = z.object({
  version: z.string().check(z.regex(/^\d+\.\d+\.\d+$/)),
  sizes: z.object({ windows: size, mac: size, android: size }),
});

export type Release = z.infer<typeof releaseSchema>;

/** Such as "1.0.0 · 6.7 MB". */
export function describeRelease(locale: string, version: string, bytes: number): string {
  const megabytes = new Intl.NumberFormat(locale, {
    style: "unit",
    unit: "megabyte",
    maximumFractionDigits: 1,
  }).format(bytes / 1_000_000);
  return `${version} · ${megabytes}`;
}
