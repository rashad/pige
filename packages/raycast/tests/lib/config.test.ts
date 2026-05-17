import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../../src/config/store.js", () => ({
  loadConfig: vi.fn(),
  configPath: () => "/fake/path",
}));
vi.mock("../../../../src/config/keychain.js", () => ({
  getToken: vi.fn(),
}));

import { getToken } from "../../../../src/config/keychain.js";
import { loadConfig } from "../../../../src/config/store.js";
import { loadPigeContext, MissingPigeConfigError } from "../../src/lib/config.js";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("loadPigeContext", () => {
  it("returns config + token when both present", async () => {
    (loadConfig as ReturnType<typeof vi.fn>).mockResolvedValue({
      version: 1,
      solidtime: { baseUrl: "https://app.solidtime.io/api", organizationId: "org-1" },
      conversion: { hoursPerDay: 7 },
      clients: [],
      locale: "en",
      holidaysRegion: "FR",
    });
    (getToken as ReturnType<typeof vi.fn>).mockResolvedValue("tok");
    const ctx = await loadPigeContext();
    expect(ctx.token).toBe("tok");
    expect(ctx.config.solidtime.organizationId).toBe("org-1");
  });

  it("throws MissingPigeConfigError when config absent", async () => {
    (loadConfig as ReturnType<typeof vi.fn>).mockResolvedValue(null);
    (getToken as ReturnType<typeof vi.fn>).mockResolvedValue("tok");
    await expect(loadPigeContext()).rejects.toBeInstanceOf(MissingPigeConfigError);
  });

  it("throws MissingPigeConfigError when token absent", async () => {
    (loadConfig as ReturnType<typeof vi.fn>).mockResolvedValue({
      version: 1,
      solidtime: { baseUrl: "x", organizationId: "y" },
      conversion: { hoursPerDay: 7 },
      clients: [],
      locale: "en",
      holidaysRegion: "FR",
    });
    (getToken as ReturnType<typeof vi.fn>).mockResolvedValue(null);
    await expect(loadPigeContext()).rejects.toBeInstanceOf(MissingPigeConfigError);
  });
});
