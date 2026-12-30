/**
 * Raw values. Nothing outside this package uses them directly:
 * `semantic.ts` gives them a purpose and `component.ts` gives them a place.
 */
export const night = {
  0: "#FFFFFF",
  50: "#F3F7FC",
  100: "#E8EEF7",
  200: "#D5DFEA",
  300: "#B4C0CF",
  400: "#8B97A8",
  500: "#6B7B90",
  600: "#526174",
  700: "#2A3340",
  750: "#232C39",
  800: "#1C2430",
  850: "#151A22",
  900: "#0B0F14",
  950: "#06121F",
} as const;

export const sky = {
  50: "#EAF5FF",
  100: "#D3EBFF",
  200: "#A6D8FF",
  300: "#6BC4FF",
  /** Logo colour confirmed in S01. */
  400: "#39AFFF",
  /** Where the two halves of the logo overlap, confirmed in S01. */
  500: "#2899F3",
  600: "#1565BC",
  700: "#0E5CAD",
  800: "#0D47A1",
  900: "#17324D",
} as const;

export const coral = {
  100: "#FBE6DF",
  300: "#F2A48F",
  400: "#E07A5F",
  700: "#9C3F27",
  900: "#3D241F",
};
export const red = {
  100: "#FFE3E3",
  300: "#FF9B9B",
  400: "#FF6B6B",
  500: "#F25555",
  700: "#B3261E",
  900: "#421F26",
};
export const green = { 100: "#D8F5E6", 300: "#6FDDA8", 700: "#0F6B43", 900: "#143529" };
export const amber = { 100: "#FFEFCC", 300: "#F7C766", 700: "#7A5200", 900: "#3A2D14" };

/** Logo colours for places that cannot read CSS, such as native windows. */
export const brandColors = { body: sky[400], overlap: sky[500] } as const;
