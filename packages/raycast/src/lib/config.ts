import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Config } from "../../../../src/config/schema.js";
import { defaultConfigDir, loadConfig } from "../../../../src/config/store.js";

export class MissingPigeConfigError extends Error {
  constructor() {
    super("Configure pige first — run `pige config` in a terminal.");
    this.name = "MissingPigeConfigError";
  }
}

export type PigeContext = {
  config: Config;
  token: string;
};

const SERVICE = "pige";
const ACCOUNT = "solidtime-token";
const ENV_VAR = "PIGE_SOLIDTIME_TOKEN";

function tokenFromEnv(): string | null {
  const v = process.env[ENV_VAR];
  return v && v.length > 0 ? v : null;
}

function tokenFromKeychain(): string | null {
  try {
    const out = execFileSync("security", ["find-generic-password", "-s", SERVICE, "-a", ACCOUNT, "-w"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const trimmed = out.trim();
    return trimmed.length > 0 ? trimmed : null;
  } catch {
    return null;
  }
}

async function tokenFromFile(): Promise<string | null> {
  try {
    const tok = (await readFile(join(defaultConfigDir(), "token"), "utf8")).trim();
    return tok.length > 0 ? tok : null;
  } catch {
    return null;
  }
}

async function loadToken(): Promise<string | null> {
  return tokenFromEnv() ?? tokenFromKeychain() ?? (await tokenFromFile());
}

export async function loadPigeContext(): Promise<PigeContext> {
  const [config, token] = await Promise.all([loadConfig(), loadToken()]);
  if (!config || !token) throw new MissingPigeConfigError();
  return { config, token };
}
