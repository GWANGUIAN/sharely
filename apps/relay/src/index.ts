import { protocolError } from "@sharely/protocol";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { routePath } from "hono/route";
import { isAllowedOrigin } from "./config.ts";
import { log, logError } from "./log.ts";
import { parseServiceAccount } from "./push/fcm.ts";
import { parseVapidKey } from "./push/web-push.ts";
import { blobs } from "./routes/blobs.ts";
import { type AppEnv, errorResponse } from "./routes/http.ts";
import { inbox } from "./routes/inbox.ts";
import { pairings } from "./routes/pairings.ts";
import { push } from "./routes/push.ts";
import { spaces } from "./routes/spaces.ts";

export { PairingObject } from "./pairing/pairing-object.ts";
export { SpaceObject } from "./space/space-object.ts";

const app = new Hono<AppEnv>();

app.use(async (c, next) => {
  const start = Date.now();
  await next();
  log("request", {
    requestId: c.req.header("CF-Ray") ?? null,
    method: c.req.method,
    // The pattern, not the address: IDs do not belong in the log.
    route: routePath(c, -1),
    status: c.res.status,
    ms: Date.now() - start,
    code: c.get("errorCode") ?? null,
  });
});

const allowOrigins = cors({
  origin: (origin, c) => (isAllowedOrigin(c.env, origin) ? origin : null),
  allowMethods: ["GET", "POST", "PUT", "DELETE"],
  allowHeaders: ["Authorization", "Content-Type"],
  exposeHeaders: ["Retry-After"],
  maxAge: 86_400,
});

/** Apps outside a browser send no origin. Everyone still has to prove which device they are. */
app.use(async (c, next) => {
  const origin = c.req.header("Origin");
  if (origin !== undefined && !isAllowedOrigin(c.env, origin)) {
    return errorResponse(c, protocolError("UNAUTHORIZED"));
  }
  if (!c.req.path.endsWith("/socket")) return allowOrigins(c, next);
  if (c.req.header("Upgrade")?.toLowerCase() !== "websocket") {
    return errorResponse(c, protocolError("INVALID_MESSAGE"));
  }
  return next();
});

app.get("/healthz", async (c) => {
  const { REGISTRATION_KEY_PEPPER, SESSION_SIGNING_KEY } = c.env;
  const canPush =
    parseServiceAccount(c.env.FCM_SERVICE_ACCOUNT) && parseVapidKey(c.env.VAPID_PRIVATE_KEY);
  const areSecretsSet = Boolean(REGISTRATION_KEY_PEPPER && SESSION_SIGNING_KEY && canPush);
  await c.env.DB.prepare("SELECT COUNT(*) FROM pairing_codes").first();
  const status = areSecretsSet ? 200 : 503;
  return c.json({ ok: areSecretsSet, version: c.env.VERSION.id }, status);
});

app.route("/", spaces);
app.route("/", pairings);
app.route("/", blobs);
app.route("/", inbox);
app.route("/", push);

app.notFound((c) => c.json(protocolError("INVALID_MESSAGE"), 404));
app.onError((error, c) => {
  logError("request_failed", error, { route: routePath(c, -1) });
  return errorResponse(c, protocolError("UNAVAILABLE"));
});

export default app;
