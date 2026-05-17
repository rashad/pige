import { getToken } from "../../../../src/config/keychain.js";
import type { Config } from "../../../../src/config/schema.js";
import { loadConfig } from "../../../../src/config/store.js";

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

export async function loadPigeContext(): Promise<PigeContext> {
  const [config, token] = await Promise.all([loadConfig(), getToken()]);
  if (!config || !token) throw new MissingPigeConfigError();
  return { config, token };
}
