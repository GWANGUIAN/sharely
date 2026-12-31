import { unwrap } from "@sharely/testing";
import { expect, it } from "vitest";
import { createWorld } from "./world.ts";

it("turns on with the first token, and ends the earlier one of the same device", async () => {
  const world = createWorld();
  const phone = await world.device("phone");
  const pc = await world.device("pc", phone);
  const space = world.relay.space(phone.spaceId);
  expect(phone.client.shortcut.isOn.get()).toBe(false);

  const first = unwrap(await world.settle(phone.client.shortcut.createToken()));
  await world.until(() => pc.client.shortcut.isOn.get());
  unwrap(await world.settle(pc.client.shortcut.createToken()));
  const second = unwrap(await world.settle(phone.client.shortcut.createToken()));
  expect(second).not.toBe(first);
  const owners = space.shortcutTokens.map(({ createdBy }) => createdBy);
  expect(owners).toEqual([pc.client.deviceId, phone.client.deviceId]);

  unwrap(await world.settle(phone.client.shortcut.turnOff()));
  expect(space.shortcutTokens).toEqual([]);
  expect(phone.client.shortcut.isOn.get()).toBe(false);
  expect(space.current.inbox).toBeNull();
});

it("says that it is offline, and changes nothing", async () => {
  const world = createWorld();
  const phone = await world.device("phone");
  const space = world.relay.space(phone.spaceId);
  phone.network.offline();
  expect(await world.settle(phone.client.shortcut.createToken())).toEqual({
    ok: false,
    error: "offline",
  });
  expect(space.shortcutTokens).toEqual([]);
});
