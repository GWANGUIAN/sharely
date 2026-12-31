interface Settings {
  RELAY: string;
}

/** On every answer. Nothing runs or loads that is not listed here. */
export function secure(response: Response, { RELAY }: Settings): Response {
  const { headers } = response;
  headers.set("Content-Security-Policy", policyOf(RELAY));
  headers.set("Strict-Transport-Security", "max-age=31536000");
  headers.set("X-Content-Type-Options", "nosniff");
  // The address holds nothing secret, but other sites need not know where a link came from.
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("Cross-Origin-Opener-Policy", "same-origin");
  headers.set("Cross-Origin-Resource-Policy", "same-origin");
  headers.set(
    "Permissions-Policy",
    "camera=(self), clipboard-read=(self), clipboard-write=(self), web-share=(self), geolocation=(), microphone=(), payment=(), usb=()",
  );
  return response;
}

function policyOf(relay: string): string {
  const socket = relay.replace(/^http/, "ws");
  return [
    "default-src 'none'",
    "script-src 'self'",
    // The components set positions as inline styles.
    "style-src 'self' 'unsafe-inline'",
    // Previews of pictures are inside the items.
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self' ${relay} ${socket}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}
