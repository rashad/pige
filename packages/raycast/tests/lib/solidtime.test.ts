import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../../src/solidtime/client.js", () => ({
  createAuthClient: vi.fn(),
  createOrgClient: vi.fn(),
  SolidtimeHttpError: class extends Error {},
  isHttpError: () => false,
}));

import { createAuthClient, createOrgClient } from "../../../../src/solidtime/client.js";
import { getPigeClients } from "../../src/lib/solidtime.js";

beforeEach(() => vi.clearAllMocks());

describe("getPigeClients", () => {
  it("resolves memberId by matching configured org", async () => {
    (createAuthClient as ReturnType<typeof vi.fn>).mockReturnValue({
      listMemberships: vi.fn().mockResolvedValue([
        { id: "mem-A", organization: { id: "org-A", name: "RK" } },
        { id: "mem-B", organization: { id: "org-B", name: "Other" } },
      ]),
    });
    (createOrgClient as ReturnType<typeof vi.fn>).mockReturnValue({});
    const r = await getPigeClients({
      token: "tok",
      config: {
        solidtime: { baseUrl: "https://x", organizationId: "org-B" },
      } as never,
    });
    expect(r.memberId).toBe("mem-B");
    expect(createAuthClient).toHaveBeenCalledWith({ baseUrl: "https://x", token: "tok" });
    expect(createOrgClient).toHaveBeenCalledWith({
      baseUrl: "https://x",
      token: "tok",
      organizationId: "org-B",
    });
  });

  it("throws when configured org id has no matching membership", async () => {
    (createAuthClient as ReturnType<typeof vi.fn>).mockReturnValue({
      listMemberships: vi
        .fn()
        .mockResolvedValue([{ id: "mem-A", organization: { id: "org-A", name: "RK" } }]),
    });
    (createOrgClient as ReturnType<typeof vi.fn>).mockReturnValue({});
    await expect(
      getPigeClients({
        token: "tok",
        config: { solidtime: { baseUrl: "x", organizationId: "missing" } } as never,
      }),
    ).rejects.toThrow(/membership/);
  });
});
