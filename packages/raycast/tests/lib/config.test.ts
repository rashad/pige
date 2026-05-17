import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadPigeContext, MissingPigeConfigError } from "../../src/lib/config.js";

vi.mock("../../../../src/config/store.js", () => ({
  loadConfig: vi.fn(),
  configPath: () => "/fake/pige/config.json",
  defaultConfigDir: () => "/fake/pige",
}));
vi.mock("node:child_process", () => ({
  execFileSync: vi.fn(),
}));
vi.mock("node:fs/promises", () => ({
  readFile: vi.fn(),
}));

import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { loadConfig } from "../../../../src/config/store.js";

const validConfig = {
  version: 1,
  solidtime: { baseUrl: "https://app.solidtime.io/api", organizationId: "org-1" },
  conversion: { hoursPerDay: 7 },
  clients: [],
  locale: "en",
  holidaysRegion: "FR",
};

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.PIGE_SOLIDTIME_TOKEN;
});
afterEach(() => {
  delete process.env.PIGE_SOLIDTIME_TOKEN;
});

describe("loadPigeContext — token sources", () => {
  it("returns config + token from PIGE_SOLIDTIME_TOKEN env when set", async () => {
    process.env.PIGE_SOLIDTIME_TOKEN = "env-tok";
    (loadConfig as ReturnType<typeof vi.fn>).mockResolvedValue(validConfig);
    const ctx = await loadPigeContext();
    expect(ctx.token).toBe("env-tok");
    expect(execFileSync).not.toHaveBeenCalled();
    expect(readFile).not.toHaveBeenCalled();
  });

  it("falls back to macOS keychain via `security` CLI", async () => {
    (loadConfig as ReturnType<typeof vi.fn>).mockResolvedValue(validConfig);
    (execFileSync as ReturnType<typeof vi.fn>).mockReturnValue("keychain-tok\n");
    const ctx = await loadPigeContext();
    expect(ctx.token).toBe("keychain-tok");
    expect(execFileSync).toHaveBeenCalledWith(
      "security",
      ["find-generic-password", "-s", "pige", "-a", "solidtime-token", "-w"],
      expect.objectContaining({ encoding: "utf8" }),
    );
  });

  it("falls back to ~/.config/pige/token file when env and keychain miss", async () => {
    (loadConfig as ReturnType<typeof vi.fn>).mockResolvedValue(validConfig);
    (execFileSync as ReturnType<typeof vi.fn>).mockImplementation(() => {
      throw new Error("SecKeychainSearchCopyNext: The specified item could not be found");
    });
    (readFile as ReturnType<typeof vi.fn>).mockResolvedValue("file-tok\n");
    const ctx = await loadPigeContext();
    expect(ctx.token).toBe("file-tok");
  });

  it("throws MissingPigeConfigError when config absent", async () => {
    (loadConfig as ReturnType<typeof vi.fn>).mockResolvedValue(null);
    process.env.PIGE_SOLIDTIME_TOKEN = "tok";
    await expect(loadPigeContext()).rejects.toBeInstanceOf(MissingPigeConfigError);
  });

  it("throws MissingPigeConfigError when no token source has a value", async () => {
    (loadConfig as ReturnType<typeof vi.fn>).mockResolvedValue(validConfig);
    (execFileSync as ReturnType<typeof vi.fn>).mockImplementation(() => {
      throw new Error("not found");
    });
    (readFile as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("ENOENT"));
    await expect(loadPigeContext()).rejects.toBeInstanceOf(MissingPigeConfigError);
  });
});
