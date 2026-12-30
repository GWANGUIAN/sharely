// Local measuring server. Records header names, sizes and marker matches, never the content.
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PORT = Number(process.env.PORT ?? 4173);
const LOG = process.env.SPIKE_LOG ?? join(tmpdir(), "sharely-ios-pwa.jsonl");
const MAX_BODY = 20 * 1024 * 1024;
/** Test value for the shortcut's custom header. It protects nothing. */
const TEST_TOKEN = "spike-token-123";
const PUBLIC = new URL("./public/", import.meta.url);
const FILES = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/sw.js": ["sw.js", "text/javascript; charset=utf-8"],
  "/manifest.webmanifest": ["manifest.webmanifest", "application/manifest+json"],
};
const ICON = new URL("../../packages/brand/icons/apple-touch-icon.png", import.meta.url);

const vapid = generateKeyPairSync("ec", { namedCurve: "P-256" });
const jwk = vapid.publicKey.export({ format: "jwk" });
const vapidPublic = Buffer.concat([
  Buffer.from([4]),
  Buffer.from(jwk.x, "base64url"),
  Buffer.from(jwk.y, "base64url"),
]).toString("base64url");

let subscription;

function record(entry) {
  const line = JSON.stringify({ at: new Date().toISOString(), ...entry });
  appendFileSync(LOG, `${line}\n`);
  console.log(line);
}

async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY) throw new RangeError("body too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** The push service must be Apple's: the endpoint comes from the page. */
function parseSubscription(value) {
  const url = new URL(value?.endpoint);
  if (url.protocol !== "https:" || !url.hostname.endsWith(".push.apple.com")) {
    throw new TypeError("not an Apple push endpoint");
  }
  return url;
}

/** Sends a push without a payload, so no payload encryption is needed. */
async function sendPush(endpoint) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const claims = {
    aud: endpoint.origin,
    exp: Math.floor(Date.now() / 1000) + 3600,
    sub: "mailto:spike@example.com",
  };
  const unsigned = `${encode({ typ: "JWT", alg: "ES256" })}.${encode(claims)}`;
  const signature = sign("sha256", Buffer.from(unsigned), {
    key: vapid.privateKey,
    dsaEncoding: "ieee-p1363",
  }).toString("base64url");
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      authorization: `vapid t=${unsigned}.${signature}, k=${vapidPublic}`,
      ttl: "60",
      urgency: "high",
    },
  });
  return response.status;
}

async function handle(request, response) {
  const { pathname } = new URL(request.url, "http://localhost");
  const reply = (status, body = "", type = "text/plain; charset=utf-8") =>
    response.writeHead(status, { "content-type": type, "cache-control": "no-store" }).end(body);

  if (request.method === "GET") {
    if (pathname === "/icon.png") return reply(200, readFileSync(ICON), "image/png");
    if (pathname === "/vapid") return reply(200, vapidPublic);
    const file = FILES[pathname];
    if (!file) return reply(404);
    return reply(200, readFileSync(new URL(file[0], PUBLIC)), file[1]);
  }

  const body = await readBody(request);
  if (pathname === "/report") {
    const { test, context, result } = JSON.parse(body.toString());
    record({ kind: "page", test: String(test), context: String(context), result });
    return reply(204);
  }
  if (pathname === "/subscribe") {
    subscription = parseSubscription(JSON.parse(body.toString()));
    return reply(204);
  }
  if (pathname === "/push") {
    if (!subscription) return reply(409, "no subscription");
    const status = await sendPush(subscription);
    record({ kind: "push", status });
    return reply(200, String(status));
  }
  if (pathname === "/share") {
    record({
      kind: "share",
      method: request.method,
      headerNames: Object.keys(request.headers).sort(),
      contentType: request.headers["content-type"]?.split(";")[0],
      tokenMatches: request.headers["x-sharely-token"] === TEST_TOKEN,
      bearerMatches: request.headers.authorization === `Bearer ${TEST_TOKEN}`,
      bytes: body.length,
      sha256Start: createHash("sha256").update(body).digest("hex").slice(0, 12),
    });
    return reply(200, "ok");
  }
  return reply(404);
}

createServer((request, response) => {
  handle(request, response).catch((error) => {
    record({ kind: "error", name: error.name });
    if (!response.headersSent) response.writeHead(400);
    response.end();
  });
}).listen(PORT, "127.0.0.1", () => console.log(`http://localhost:${PORT} -> ${LOG}`));
