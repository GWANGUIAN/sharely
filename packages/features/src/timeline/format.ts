import type { Locale } from "@sharely/i18n";

const units = ["byte", "kilobyte", "megabyte", "gigabyte"] as const;

export function formatSize(bytes: number, locale: Locale): string {
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit: units[unit] ?? "byte",
    // "640 byte" would look like a mistake in English.
    unitDisplay: unit === 0 ? "long" : "short",
    maximumFractionDigits: value < 10 && unit > 0 ? 1 : 0,
  }).format(value);
}

/** In the largest unit that fits, because nobody counts 340 seconds. */
export function formatDuration(seconds: number, locale: Locale): string {
  const [value, unit] =
    seconds < 60
      ? [seconds, "second"]
      : seconds < 3600
        ? [Math.ceil(seconds / 60), "minute"]
        : [Math.ceil(seconds / 3600), "hour"];
  const style = { style: "unit", unit, unitDisplay: "long" } as const;
  return new Intl.NumberFormat(locale, style).format(value);
}

/**
 * `null` within the last minute, then minutes for an hour, then the time of day.
 * `withDay` is for lists that are not split by day.
 */
export function formatTime(
  at: number,
  now: number,
  locale: Locale,
  withDay = false,
): string | null {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return null;
  if (minutes < 60) {
    return new Intl.RelativeTimeFormat(locale, { style: "short" }).format(-minutes, "minute");
  }
  const sameDay = new Date(at).toDateString() === new Date(now).toDateString();
  if (withDay && !sameDay) return formatDay(at, now, locale);
  return new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(at);
}

/** The year takes the place of the weekday, once it is not this one any more. */
export function formatDay(at: number, now: number, locale: Locale): string {
  const isThisYear = new Date(at).getFullYear() === new Date(now).getFullYear();
  return new Intl.DateTimeFormat(locale, {
    month: "long",
    day: "numeric",
    ...(isThisYear ? { weekday: "short" } : { year: "numeric" }),
  }).format(at);
}

/** Commas only. In Korean, `Intl.ListFormat` leaves the commas out or adds "및". */
export const formatNames = (names: readonly string[]) => names.join(", ");
