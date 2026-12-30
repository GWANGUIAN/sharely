import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Environment } from "./cloudflare.ts";

/**
 * The secret that registration keys are hashed with. The relay has it as REGISTRATION_KEY_PEPPER,
 * and this computer keeps a copy, because Cloudflare never shows a secret again.
 */
const folder = join(homedir(), ".sharely");
const fileOf = (environment: Environment) => join(folder, `relay-${environment}.pepper`);

export function readPepper(environment: Environment): string | null {
  try {
    return readFileSync(fileOf(environment), "utf8").trim() || null;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** Keeps an existing one: a new pepper would make every registration key invalid. */
export function ensurePepper(environment: Environment): { pepper: string; isNew: boolean } {
  const known = readPepper(environment);
  if (known) return { pepper: known, isNew: false };
  const pepper = randomBytes(32).toString("base64url");
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  writeFileSync(fileOf(environment), pepper, { mode: 0o600, flag: "wx" });
  return { pepper, isNew: true };
}
