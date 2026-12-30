export const font = {
  /** Titles only. */
  title: '"KerisKedyuche", "IBM Plex Sans KR", system-ui, sans-serif',
  body: '"IBM Plex Sans", "IBM Plex Sans KR", system-ui, sans-serif',
} as const;

/** Only the weights that are bundled. Titles use `bold`, everything else `normal` or `semibold`. */
export const fontWeight = { normal: "400", semibold: "600", bold: "700" } as const;

/** Font size and line height. */
export const text = {
  caption: ["12px", "18px"],
  label: ["14px", "20px"],
  body: ["15px", "24px"],
  /** Text fields. iOS zooms the page when a focused field is smaller than 16px. */
  field: ["16px", "24px"],
  heading: ["19px", "28px"],
  title: ["24px", "32px"],
  display: ["36px", "44px"],
} as const;

export const motion = {
  /** Colour changes. */
  fast: "120ms",
  /** Things that appear or leave. */
  base: "180ms",
  /** Screens and large panels. */
  slow: "240ms",
} as const;

export const ease = {
  out: "cubic-bezier(0.2, 0.8, 0.2, 1)",
  in: "cubic-bezier(0.4, 0, 1, 1)",
} as const;

export const breakpoint = { sm: "480px", md: "768px", lg: "1120px" } as const;

/** Dot pattern measured from the previous app. */
export const dots = { gap: "18px", radius: "1.15px" } as const;
