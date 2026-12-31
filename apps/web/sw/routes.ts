/** Addresses that show the app or the guide. The server knows the same ones. */
export const PAGES = ["/", "/pair"] as const;

export const isPage = (path: string) => PAGES.some((page) => page === path);

/** Hashed files that are too many to load before they are needed. */
export const isRuntimeFile = (path: string) => /^\/assets\/[^/]+\.woff2?$/.test(path);

export const cacheNames = (version: string) => ({ app: `app-${version}`, fonts: "fonts" });
