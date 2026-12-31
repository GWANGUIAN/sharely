import * as z from "zod/mini";

const size = z.int().check(z.positive());

/** What `/release.json` answers: the newest public version and its downloads, in bytes. */
export const releaseSchema = z.object({
  version: z.string().check(z.regex(/^\d+\.\d+\.\d+$/)),
  sizes: z.object({ windows: size, mac: size, android: size }),
});

export type Release = z.infer<typeof releaseSchema>;

/** `template` is the message `download.release`, so that the page does not load all the texts. */
export function describeRelease(
  template: string,
  locale: string,
  version: string,
  bytes: number,
): string {
  const megabytes = new Intl.NumberFormat(locale, {
    style: "unit",
    unit: "megabyte",
    maximumFractionDigits: 1,
  }).format(bytes / 1_000_000);
  return template.replace("{version}", version).replace("{size}", megabytes);
}
