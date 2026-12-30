import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { parseCode, REGISTRATION_KEY } from "@sharely/core";
import {
  createInbox,
  createRecoveryCode,
  createRecoveryKeys,
  exportDeviceKeys,
  sealRecovery,
} from "@sharely/crypto";
import { inboxTokenResponse, toBase64Url, toUtf8 } from "@sharely/protocol";
import { invite, join, requestText, unwrap, VirtualDevice } from "@sharely/testing";
import { expect, it, vi } from "vitest";
import { fakePushServices, phoneAddress } from "./fake-push.ts";
import { createRegistrationKey, createRelay, spaceOf } from "./kit.ts";

const MARKER = "a very private sentence";

const dump = (stub: DurableObjectStub) =>
  runInDurableObject(stub, async (_, state) => {
    const { sql } = state.storage;
    const tables = sql
      .exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
      .toArray()
      .filter(({ name }) => !name.startsWith("_cf") && !name.startsWith("sqlite"));
    const rows = tables.map(({ name }) => sql.exec(`SELECT * FROM "${name}"`).toArray());
    return JSON.stringify([rows, [...state.storage.kv.list()]]);
  });

async function dumpDatabase() {
  const names = ["registration_keys", "spaces", "pairing_codes", "recoveries"];
  const queries = names.map((name) => env.DB.prepare(`SELECT * FROM ${name}`));
  return JSON.stringify((await env.DB.batch(queries)).map(({ results }) => results));
}

async function dumpFiles() {
  const { objects } = await env.BLOBS.list({ include: ["customMetadata", "httpMetadata"] });
  const files = objects.map(async ({ key, customMetadata, httpMetadata }) => {
    const bytes = new Uint8Array((await (await env.BLOBS.get(key))?.arrayBuffer()) ?? []);
    const text = new TextDecoder("latin1").decode(bytes);
    return JSON.stringify([key, customMetadata, httpMetadata]) + text;
  });
  return (await Promise.all(files)).join("\n");
}

it("keeps content and secrets out of storage and logs", async () => {
  const logs: string[] = [];
  for (const method of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation((...values) => void logs.push(values.join(" ")));
  }

  // Everything that a relay ever gets to see passes by once, and stays there undelivered.
  const registrationKey = await createRegistrationKey();
  const host = await VirtualDevice.createSpace(createRelay(), registrationKey);
  await host.connect();
  const invitation = await invite(host);
  const [guest] = await Promise.all([
    join(createRelay(), { code: invitation.code }),
    invitation.admit(),
  ]);
  const { pushes, tokenRequests } = fakePushServices();
  await guest.connect();
  await guest.request("PUT", "/push", JSON.stringify(phoneAddress()));
  guest.disconnect();
  const open = await invite(host);
  await host.sendText(MARKER, [guest.id]);
  await host.sendFile(`${MARKER}.txt`, toUtf8(MARKER));

  await host.changeRoster({ inbox: await createInbox(host.key) });
  const path = `/v1/spaces/${host.spaceId}/inbox-tokens`;
  const { token } = await host.requestJson("POST", path, inboxTokenResponse);
  for (const [type, body] of [
    ["text/plain", MARKER],
    ["image/png", toUtf8(MARKER.repeat(5_000))],
  ] as const) {
    const headers = { "X-Sharely-Token": token, "Content-Type": type };
    const request = { method: "POST", path: "/v1/inbox", headers, body } as const;
    await requestText(createRelay().transport, request);
  }

  const recoveryCode = createRecoveryCode();
  const recovery = await createRecoveryKeys();
  await host.changeRoster({ recovery: recovery.publicKeys });
  const { lookup, bundle } = unwrap(await sealRecovery(recoveryCode, recovery.keys, host.roster));
  const anchorRevision = host.roster.roster.revision;
  await host.request("PUT", "/recovery", JSON.stringify({ lookup, bundle, anchorRevision }));

  const { signPrivate, agreePrivate } = await exportDeviceKeys(host.keys);
  const secrets = {
    MARKER,
    markerInBase64: toBase64Url(toUtf8(MARKER)).slice(0, 28),
    registrationKey,
    registrationKeyBody: parseCode(REGISTRATION_KEY, registrationKey) ?? "",
    recoveryCode,
    lookup,
    spaceKey: toBase64Url(host.key.secret),
    signPrivate,
    agreePrivate,
    sessionToken: host.token,
    inboxToken: token.split(".")[1] ?? "",
    ticket: open.ticket,
    code: `"${open.code}"`,
    qrSecret: open.link.split("#")[1]?.slice(24) ?? "",
    pepper: env.REGISTRATION_KEY_PEPPER,
    signingKey: env.SESSION_SIGNING_KEY,
  };
  await vi.waitFor(() => expect(pushes.length).toBeGreaterThan(0));
  await vi.waitFor(() => expect(logs.join("\n")).toContain('"push"'));
  const sent = pushes.map(({ url, headers, body }) =>
    [url, JSON.stringify([...headers]), new TextDecoder().decode(body)].join("\n"),
  );
  const places = {
    pushes: [...sent, ...tokenRequests].join("\n"),
    space: await dump(spaceOf(host)),
    pairing: await dump(env.PAIRINGS.getByName(open.pairingId)),
    database: await dumpDatabase(),
    files: await dumpFiles(),
    logs: logs.join("\n"),
  };
  // The dumps really hold what they should.
  expect(places.space).toContain('"ciphertext');
  expect(places.pairing).toContain(open.pairingId);
  expect(places.database).toContain(host.spaceId);
  expect(places.files).toContain(host.spaceId);
  expect(places.logs).toContain("/v1/inbox");

  for (const [place, text] of Object.entries(places)) {
    for (const [name, secret] of Object.entries(secrets)) {
      expect(secret.length).toBeGreaterThan(5);
      expect(text.includes(secret), `${name} in ${place}`).toBe(false);
    }
  }
  // The push services do not even learn which devices and spaces there are.
  for (const personal of [host.spaceId, host.id, guest.id, host.device.name, guest.device.name]) {
    expect(places.pushes.includes(personal), personal).toBe(false);
  }
  // Nor what tells who someone is.
  for (const personal of [host.spaceId, host.id, host.device.name, "10.", "c".repeat(22)]) {
    expect(places.logs.includes(`"${personal}`), personal).toBe(false);
  }
});
