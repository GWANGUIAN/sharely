import { createObservable } from "@sharely/client";
import { err, ok, type Result } from "@sharely/core";
import type { AvailableUpdate, UpdateError, UpdaterPort } from "@sharely/platform";
import { createFakeClock } from "@sharely/testing";
import { expect, test, vi } from "vitest";
import { createUpdates } from "../src/state/updates.ts";

const HOURS = 60 * 60 * 1000;

type Check = Result<AvailableUpdate | null, "unavailable">;

function world(way: UpdaterPort["way"] = "restart", check: Check = ok({ version: "1.0.1" })) {
  const clock = createFakeClock();
  const isMoving = createObservable(false);
  const answers = {
    check,
    download: ok(undefined) as Result<void, UpdateError>,
  };
  const updater = {
    way,
    current: "1.0.0",
    check: vi.fn(async () => answers.check),
    download: vi.fn(async () => answers.download),
    install: vi.fn(async () => ok(undefined)),
  };
  const onStart = vi.fn();
  const updates = createUpdates({ updater, clock, isMoving, onStart });
  return { clock, isMoving, answers, updater, updates, onStart };
}

test("tells about a new version by itself, and installs it only when asked", async () => {
  const { clock, updater, updates, onStart } = world();
  await clock.advance(0);
  expect(updates.state.get()).toEqual({ step: "available", version: "1.0.1" });
  expect(updater.download).not.toHaveBeenCalled();
  await updates.install();
  expect(onStart).toHaveBeenCalledOnce();
  expect(updater.install).toHaveBeenCalledOnce();
});

test("looks again after some hours, and keeps quiet about a failure", async () => {
  const { clock, answers, updates } = world("restart", err("unavailable"));
  await clock.advance(5 * HOURS);
  expect(updates.state.get()).toEqual({ step: "idle" });
  answers.check = ok({ version: "1.0.2" });
  await clock.advance(1 * HOURS);
  expect(updates.state.get()).toEqual({ step: "available", version: "1.0.2" });
});

test("never restarts the app while files are on their way", async () => {
  const { clock, isMoving, updater, updates } = world();
  await clock.advance(0);
  isMoving.set(true);
  void updates.install();
  await clock.advance(1 * HOURS);
  expect(updates.state.get()).toEqual({ step: "waiting", version: "1.0.1" });
  expect(updater.install).not.toHaveBeenCalled();
  isMoving.set(false);
  await clock.advance(0);
  expect(updater.install).toHaveBeenCalledOnce();
});

test("does not install a file with a wrong signature, and can try again", async () => {
  const { clock, answers, updater, updates } = world();
  await clock.advance(0);
  answers.download = err("invalid-signature");
  await updates.install();
  const failed = { step: "failed", reason: "invalid-signature", version: "1.0.1" };
  expect(updates.state.get()).toEqual(failed);
  expect(updater.install).not.toHaveBeenCalled();
  answers.download = ok(undefined);
  await updates.install();
  expect(updater.install).toHaveBeenCalledOnce();
});

test("a press while an update is under way does not start another one", async () => {
  const { clock, updater, updates } = world();
  await clock.advance(0);
  await Promise.all([updates.install(), updates.install(), updates.check()]);
  expect(updater.download).toHaveBeenCalledOnce();
  expect(updater.check).toHaveBeenCalledOnce();
});

test("says so when there is nothing newer or no connection", async () => {
  const { answers, updates, clock } = world("by-hand");
  await clock.advance(0);
  answers.check = ok(null);
  await updates.check();
  expect(updates.state.get()).toEqual({ step: "latest" });
  answers.check = err("unavailable");
  await updates.check();
  expect(updates.state.get()).toEqual({ step: "failed", reason: "unavailable", version: null });
});

test("where the person installs the file, moving files do not matter and the way stays open", async () => {
  const { clock, isMoving, updater, updates } = world("by-hand");
  await clock.advance(0);
  isMoving.set(true);
  await updates.install();
  expect(updater.install).toHaveBeenCalledOnce();
  expect(updates.state.get()).toEqual({ step: "available", version: "1.0.1" });
});

test("an app that changes at its next start does not look by itself", async () => {
  const { clock, updater } = world("on-start");
  await clock.advance(24 * HOURS);
  expect(updater.check).not.toHaveBeenCalled();
});

test("a postponed version stays quiet, a newer one does not", async () => {
  const { clock, answers, updates } = world();
  await clock.advance(0);
  updates.postpone();
  expect(updates.postponed.get()).toBe("1.0.1");
  answers.check = ok({ version: "1.0.2" });
  await clock.advance(6 * HOURS);
  expect(updates.state.get()).toEqual({ step: "available", version: "1.0.2" });
});
