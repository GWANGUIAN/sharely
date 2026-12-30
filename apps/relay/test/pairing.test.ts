import { evictDurableObject, runDurableObjectAlarm } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { addDevice, findPairing, invite, join, openPairing } from "@sharely/testing";
import { describe, expect, it } from "vitest";
import { createRelay, createSpace, textOf } from "./kit.ts";

describe("pairing", () => {
  it.each(["link", "code"] as const)("lets a device in by %s", async (way) => {
    const host = await createSpace();
    const invitation = await invite(host);
    const from = way === "link" ? { link: invitation.link } : { code: invitation.code };
    const [guest] = await Promise.all([join(createRelay(), from), invitation.admit()]);
    await guest.connect();
    await guest.sendText("hello");
    expect(textOf((await host.receive()).content)).toBe("hello");
  });

  it("works after the relay slept in between", async () => {
    const host = await createSpace();
    const invitation = await invite(host);
    await evictDurableObject(env.PAIRINGS.getByName(invitation.pairingId), {
      webSockets: "hibernate",
    });
    const link = { link: invitation.link };
    const [guest] = await Promise.all([join(createRelay(), link), invitation.admit()]);
    await guest.connect();
  });

  it("answers when a device closes the connection", async () => {
    const { channel } = await invite(await createSpace());
    channel.close();
    expect(await channel.closed).toBe(1000);
  });

  it("uses a code only once", async () => {
    const host = await createSpace();
    const invitation = await invite(host);
    const code = { code: invitation.code };
    await Promise.all([join(createRelay(), code), invitation.admit()]);
    await expect(findPairing(createRelay(), invitation.code)).rejects.toThrow("PAIRING_NOT_FOUND");
  });

  it("withdraws the code after five lookups that led to nothing", async () => {
    const { code, channel } = await invite(await createSpace());
    for (let count = 0; count < 5; count++) await findPairing(createRelay(), code);
    await expect(findPairing(createRelay(), code)).rejects.toThrow("PAIRING_NOT_FOUND");
    expect((await channel.next("error")).code).toBe("PAIRING_CODE_REVOKED");
    await channel.closed;
    await expect(findPairing(createRelay(), code)).rejects.toThrow("PAIRING_NOT_FOUND");
  });

  it("ends after two minutes", async () => {
    const { code, pairingId, channel, expiresAt } = await invite(await createSpace());
    expect(expiresAt - Date.now()).toBeLessThanOrEqual(120_000);
    await runDurableObjectAlarm(env.PAIRINGS.getByName(pairingId));
    expect((await channel.next("error")).code).toBe("PAIRING_EXPIRED");
    await expect(findPairing(createRelay(), code)).rejects.toThrow("PAIRING_NOT_FOUND");
    await expect(openPairing(createRelay(), pairingId, guest)).rejects.toThrow("404");
  });

  it("accepts one host with its ticket and one guest", async () => {
    const { pairingId } = await invite(await createSpace());
    const relay = createRelay();
    const ticket = "A".repeat(43);
    const host = { type: "pair.open", role: "host", ticket } as const;
    await expect(openPairing(relay, pairingId, host)).rejects.toThrow("PAIRING_NOT_FOUND");
    await openPairing(relay, pairingId, guest);
    await expect(openPairing(relay, pairingId, guest)).rejects.toThrow("PAIRING_NOT_FOUND");
  });

  it("refuses messages that belong to the other side", async () => {
    const { pairingId } = await invite(await createSpace());
    const channel = await openPairing(createRelay(), pairingId, guest);
    channel.send({ type: "pair.welcome", sealed: "A".repeat(200) });
    expect((await channel.next("error")).code).toBe("INVALID_MESSAGE");
  });

  it("tells the host when the guest gives up halfway", async () => {
    const { pairingId, channel } = await invite(await createSpace());
    const other = await openPairing(createRelay(), pairingId, guest);
    other.send({ type: "pair.commit", commitment: "A".repeat(43) });
    await channel.next("pair.commit");
    other.close();
    await channel.next("pair.abort");
  });

  it("stops at ten devices", async () => {
    const host = await createSpace();
    for (let count = 1; count < 10; count++) await addDevice(host, `device ${count}`);
    await expect(invite(host)).rejects.toThrow("DEVICE_LIMIT");
  });
});

const guest = { type: "pair.open", role: "guest" } as const;
