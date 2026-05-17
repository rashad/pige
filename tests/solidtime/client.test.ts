import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createAuthClient,
  createOrgClient,
  isHttpError,
  SolidtimeHttpError,
} from "../../src/solidtime/client.js";

const ORG = "org-uuid";
const BASE = "https://app.solidtime.io/api";

afterEach(() => vi.unstubAllGlobals());

function stubFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      return await handler(url, init);
    }),
  );
}

describe("AuthClient", () => {
  it("getMe sends bearer token and parses payload", async () => {
    stubFetch((url, init) => {
      expect(url).toContain("/users/me");
      expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer tok");
      return new Response(JSON.stringify({ data: { id: "u1", name: "Rashad", email: "x@y.z" } }), {
        status: 200,
      });
    });
    const c = createAuthClient({ baseUrl: BASE, token: "tok" });
    const me = await c.getMe();
    expect(me.id).toBe("u1");
  });

  it("listMemberships returns membership id + nested organization", async () => {
    stubFetch((url) => {
      expect(url).toContain("/users/me/memberships");
      return new Response(
        JSON.stringify({
          data: [
            { id: "mem-1", organization: { id: "org-A", name: "RK" }, role: "owner" },
            { id: "mem-2", organization: { id: "org-B", name: "Other" }, role: "member" },
          ],
        }),
        { status: 200 },
      );
    });
    const c = createAuthClient({ baseUrl: BASE, token: "tok" });
    const m = await c.listMemberships();
    expect(m).toEqual([
      { id: "mem-1", organization: { id: "org-A", name: "RK" } },
      { id: "mem-2", organization: { id: "org-B", name: "Other" } },
    ]);
  });

  it("throws on 401 without retrying", async () => {
    let calls = 0;
    stubFetch(() => {
      calls++;
      return new Response(JSON.stringify({ message: "unauthenticated" }), { status: 401 });
    });
    const c = createAuthClient({ baseUrl: BASE, token: "bad", retryDelayMs: 0 });
    await expect(c.getMe()).rejects.toThrow(/401|unauth/i);
    expect(calls).toBe(1);
  });
});

describe("OrgClient", () => {
  it("listProjects hits the org-scoped endpoint", async () => {
    stubFetch((url) => {
      expect(url).toContain(`/organizations/${ORG}/projects`);
      return new Response(
        JSON.stringify({
          data: [
            { id: "p1", name: "Acme website" },
            { id: "p2", name: "Globex CRM" },
          ],
        }),
        { status: 200 },
      );
    });
    const c = createOrgClient({ baseUrl: BASE, token: "tok", organizationId: ORG });
    const projects = await c.listProjects();
    expect(projects).toHaveLength(2);
    expect(projects[0]!.id).toBe("p1");
  });

  it("fetchTimeEntries normalises to camelCase and uses ISO-Z datetimes", async () => {
    stubFetch((url) => {
      expect(url).toContain(`/organizations/${ORG}/time-entries`);
      expect(url).toContain("start=2026-05-01T00%3A00%3A00Z");
      expect(url).toContain("end=2026-05-31T23%3A59%3A59Z");
      return new Response(
        JSON.stringify({
          data: [
            {
              id: "e1",
              start: "2026-05-13T08:00:00Z",
              end: "2026-05-13T15:00:00Z",
              duration: 25200,
              project_id: "p1",
              description: "dev",
              billable: true,
            },
          ],
        }),
        { status: 200 },
      );
    });
    const c = createOrgClient({ baseUrl: BASE, token: "tok", organizationId: ORG });
    const entries = await c.fetchTimeEntries("2026-05-01", "2026-05-31");
    expect(entries[0]!.projectId).toBe("p1");
    expect(entries[0]!.duration).toBe(25200);
  });
});

describe("SolidtimeHttpError", () => {
  it("throws SolidtimeHttpError with status, body, and path on 4xx", async () => {
    stubFetch(() => new Response("validation failed", { status: 422 }));
    const c = createAuthClient({ baseUrl: BASE, token: "tok" });
    try {
      await c.getMe();
      throw new Error("expected throw");
    } catch (e) {
      expect(e).toBeInstanceOf(SolidtimeHttpError);
      const err = e as SolidtimeHttpError;
      expect(err.status).toBe(422);
      expect(err.body).toBe("validation failed");
      expect(err.path).toBe("/v1/users/me");
      expect(err.message).toContain("422");
      // Token must never appear in error fields
      expect(err.message).not.toContain("tok");
      expect(err.body).not.toContain("tok");
    }
  });

  it("isHttpError narrows by status", () => {
    const e = new SolidtimeHttpError({ status: 404, body: "", path: "/x" });
    expect(isHttpError(e, 404)).toBe(true);
    expect(isHttpError(e, 500)).toBe(false);
    expect(isHttpError(new Error("plain"), 404)).toBe(false);
  });
});

describe("transport retry behaviour", () => {
  it("retries once on 503 then succeeds", async () => {
    let calls = 0;
    stubFetch(() => {
      calls++;
      if (calls === 1) return new Response("upstream", { status: 503 });
      return new Response(JSON.stringify({ data: { id: "u1", name: "x", email: "x@y.z" } }), { status: 200 });
    });
    const c = createAuthClient({ baseUrl: BASE, token: "tok", retryDelayMs: 0 });
    const me = await c.getMe();
    expect(calls).toBe(2);
    expect(me.id).toBe("u1");
  });

  it("does NOT retry on 4xx", async () => {
    let calls = 0;
    stubFetch(() => {
      calls++;
      return new Response(JSON.stringify({ message: "bad request" }), { status: 400 });
    });
    const c = createOrgClient({ baseUrl: BASE, token: "tok", organizationId: ORG, retryDelayMs: 0 });
    await expect(c.listProjects()).rejects.toThrow(/400/);
    expect(calls).toBe(1);
  });

  it("gives up after one retry on persistent 5xx", async () => {
    let calls = 0;
    stubFetch(() => {
      calls++;
      return new Response("still bad", { status: 503 });
    });
    const c = createAuthClient({ baseUrl: BASE, token: "tok", retryDelayMs: 0 });
    await expect(c.getMe()).rejects.toThrow(/503/);
    expect(calls).toBe(2);
  });
});

describe("transport writes (regression guard)", () => {
  it("GETs still retry once on 5xx (existing behaviour preserved)", async () => {
    let calls = 0;
    stubFetch(() => {
      calls++;
      if (calls === 1) return new Response("", { status: 503 });
      return new Response(JSON.stringify({ data: { id: "u1", name: "x", email: "y@z" } }), { status: 200 });
    });
    const c = createAuthClient({ baseUrl: BASE, token: "tok", retryDelayMs: 0 });
    const me = await c.getMe();
    expect(me.id).toBe("u1");
    expect(calls).toBe(2);
  });
});

describe("OrgClient writes", () => {
  it("startEntry POSTs with required fields and parses response", async () => {
    let captured: { method?: string; body?: unknown } = {};
    stubFetch((url, init) => {
      expect(url).toBe(`${BASE}/v1/organizations/${ORG}/time-entries`);
      captured = { method: init?.method, body: JSON.parse(init?.body as string) };
      return new Response(
        JSON.stringify({
          data: {
            id: "te-1",
            start: "2026-05-17T10:00:00Z",
            end: null,
            duration: 0,
            project_id: "proj-1",
            description: "",
            billable: true,
          },
        }),
        { status: 201 },
      );
    });
    const c = createOrgClient({ baseUrl: BASE, token: "tok", organizationId: ORG });
    const e = await c.startEntry({
      memberId: "mem-1",
      projectId: "proj-1",
      startIso: "2026-05-17T10:00:00Z",
    });
    expect(captured.method).toBe("POST");
    expect(captured.body).toEqual({
      member_id: "mem-1",
      project_id: "proj-1",
      start: "2026-05-17T10:00:00Z",
      billable: true,
      description: "",
    });
    expect(e.id).toBe("te-1");
    expect(e.projectId).toBe("proj-1");
    expect(e.end).toBeNull();
  });

  it("startEntry does not retry on 5xx", async () => {
    let calls = 0;
    stubFetch(() => {
      calls++;
      return new Response("", { status: 503 });
    });
    const c = createOrgClient({ baseUrl: BASE, token: "tok", organizationId: ORG, retryDelayMs: 0 });
    await expect(
      c.startEntry({ memberId: "m", projectId: "p", startIso: "2026-05-17T10:00:00Z" }),
    ).rejects.toBeInstanceOf(SolidtimeHttpError);
    expect(calls).toBe(1);
  });

  it("stopEntry PUTs with end-only body", async () => {
    let captured: { method?: string; body?: unknown; url?: string } = {};
    stubFetch((url, init) => {
      captured = { method: init?.method, body: JSON.parse(init?.body as string), url };
      return new Response(
        JSON.stringify({
          data: {
            id: "te-1",
            start: "2026-05-17T10:00:00Z",
            end: "2026-05-17T11:00:00Z",
            duration: 3600,
            project_id: "proj-1",
            description: "",
            billable: true,
          },
        }),
        { status: 200 },
      );
    });
    const c = createOrgClient({ baseUrl: BASE, token: "tok", organizationId: ORG });
    const e = await c.stopEntry({ id: "te-1", endIso: "2026-05-17T11:00:00Z" });
    expect(captured.url).toBe(`${BASE}/v1/organizations/${ORG}/time-entries/te-1`);
    expect(captured.method).toBe("PUT");
    expect(captured.body).toEqual({ end: "2026-05-17T11:00:00Z" });
    expect(e.end).toBe("2026-05-17T11:00:00Z");
  });

  it("getRunningEntry returns the active entry", async () => {
    stubFetch((url) => {
      expect(url).toContain("/users/me/time-entries/active");
      return new Response(
        JSON.stringify({
          data: {
            id: "te-active",
            start: "2026-05-17T10:00:00Z",
            end: null,
            duration: 0,
            project_id: "proj-1",
            description: "",
            billable: true,
          },
        }),
        { status: 200 },
      );
    });
    const c = createAuthClient({ baseUrl: BASE, token: "tok" });
    const e = await c.getRunningEntry();
    expect(e?.id).toBe("te-active");
    expect(e?.end).toBeNull();
  });

  it("getRunningEntry returns null on 404 (no active entry)", async () => {
    stubFetch(() => new Response("no active entry", { status: 404 }));
    const c = createAuthClient({ baseUrl: BASE, token: "tok" });
    const e = await c.getRunningEntry();
    expect(e).toBeNull();
  });

  it("getRunningEntry rethrows non-404 errors", async () => {
    stubFetch(() => new Response("boom", { status: 500 }));
    const c = createAuthClient({ baseUrl: BASE, token: "tok", retryDelayMs: 0 });
    await expect(c.getRunningEntry()).rejects.toBeInstanceOf(SolidtimeHttpError);
  });
});
