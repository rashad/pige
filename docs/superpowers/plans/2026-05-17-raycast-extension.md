# Raycast Extension Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship a Raycast extension, packaged inside the pige repo as an npm workspace, that lets the user view, start, stop, and switch Solidtime timers by pige client without leaving the keyboard.

**Architecture:** Pige becomes an npm workspaces monorepo with a single new workspace at `packages/raycast/`. Pige's Solidtime client (`src/solidtime/client.ts`) grows write methods (POST + PUT, no retry on writes, 404-as-null) and the existing transport refactors to throw a structured `SolidtimeHttpError`. The Raycast extension reads pige's existing config and keychain token via direct relative imports from `src/config/*` and uses the extended client for all reads/writes. Two Raycast commands ship: a list-view `Pige` and a no-UI `Stop Timer`.

**Tech Stack:** TypeScript strict + `noUncheckedIndexedAccess`, ESM only, Node 20+. Vitest for tests, biome for lint/format. Raycast: `@raycast/api` + `ray` CLI (esbuild bundler). No new runtime deps in pige's core.

**Reference spec:** [`docs/superpowers/specs/2026-05-17-raycast-extension-design.md`](../specs/2026-05-17-raycast-extension-design.md)

---

## Pre-flight reading

The implementing agent should skim these files before starting (they're short):

- `CLAUDE.md` — layer rules, biome config, gotchas, release flow
- `src/solidtime/client.ts` — current GET-only transport
- `src/solidtime/types.ts` — existing TimeEntry / SolidtimeMembership shapes
- `tests/solidtime/client.test.ts` — existing fetch-mock test patterns
- `src/config/store.ts` and `src/config/keychain.ts` — what the Raycast extension will reuse
- `src/commands/config.ts` (lines 50-80) — only in-tree caller of `listOrganizations`

---

## Task 1: Endpoint smoke test (manual)

**Files:** none — this is a manual verification before any code lands.

**Why:** the spec was verified against `solidtime-io/solidtime` HEAD source code (PHP routes/validators), but no real HTTP traffic has been exchanged. A 15-minute smoke test catches API drift before we write 15 commits against the wrong contract.

- [ ] **Step 1: Export the existing token to env**

```bash
export PIGE_TOKEN=$(security find-generic-password -s pige -a solidtime-token -w)
export ORG_ID=$(jq -r .solidtime.organizationId ~/.config/pige/config.json)
```

Expected: both vars populated. If `security` fails, run `pige config` first.

- [ ] **Step 2: Fetch memberships, confirm membership id is present**

```bash
curl -s -H "Authorization: Bearer $PIGE_TOKEN" -H "Accept: application/json" \
  "https://app.solidtime.io/api/v1/users/me/memberships" | jq '.data[0]'
```

Expected: an object with `id` (membership uuid), `organization: { id, name, currency }`, `role`. If `id` is missing or named differently, **stop and update the spec/plan before continuing.**

- [ ] **Step 3: Capture your membership id for the remaining steps**

```bash
export MEMBER_ID=$(curl -s -H "Authorization: Bearer $PIGE_TOKEN" \
  "https://app.solidtime.io/api/v1/users/me/memberships" \
  | jq -r ".data[] | select(.organization.id == \"$ORG_ID\") | .id")
echo "MEMBER_ID=$MEMBER_ID"
```

Expected: a non-empty uuid.

- [ ] **Step 4: Confirm "no active timer" returns 404**

Make sure no timer is running in Solidtime, then:

```bash
curl -s -o /dev/null -w "%{http_code}\n" -H "Authorization: Bearer $PIGE_TOKEN" \
  "https://app.solidtime.io/api/v1/users/me/time-entries/active"
```

Expected: `404`. If `200` with empty body, or `204`, **update spec § 3 active-entry handling.**

- [ ] **Step 5: Start a timer via POST, capture the returned id**

Pick any project id from your org and:

```bash
export PROJECT_ID=<paste-a-project-uuid>
export ENTRY_ID=$(curl -s -X POST -H "Authorization: Bearer $PIGE_TOKEN" \
  -H "Content-Type: application/json" -H "Accept: application/json" \
  -d "{\"member_id\":\"$MEMBER_ID\",\"project_id\":\"$PROJECT_ID\",\"start\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\",\"billable\":true,\"description\":\"\"}" \
  "https://app.solidtime.io/api/v1/organizations/$ORG_ID/time-entries" | jq -r .data.id)
echo "ENTRY_ID=$ENTRY_ID"
```

Expected: a non-empty uuid. If validation error (422), capture the body and **update spec § 3 POST body**.

- [ ] **Step 6: Confirm the active endpoint now returns the entry**

```bash
curl -s -H "Authorization: Bearer $PIGE_TOKEN" \
  "https://app.solidtime.io/api/v1/users/me/time-entries/active" | jq .data
```

Expected: an object with `id` matching `$ENTRY_ID`, `end: null`.

- [ ] **Step 7: Stop the timer via PUT**

```bash
curl -s -X PUT -H "Authorization: Bearer $PIGE_TOKEN" \
  -H "Content-Type: application/json" -H "Accept: application/json" \
  -d "{\"end\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\"}" \
  "https://app.solidtime.io/api/v1/organizations/$ORG_ID/time-entries/$ENTRY_ID" | jq .data.end
```

Expected: a UTC timestamp string. If the request fails or the response shape differs from `TimeEntryResource`, **update spec § 3 PUT body**.

- [ ] **Step 8: Confirm active is 404 again**

```bash
curl -s -o /dev/null -w "%{http_code}\n" -H "Authorization: Bearer $PIGE_TOKEN" \
  "https://app.solidtime.io/api/v1/users/me/time-entries/active"
```

Expected: `404`.

- [ ] **Step 9: Record findings**

If everything matched the spec, no commit needed. If anything diverged, append a `## Spike findings (2026-05-17)` section to the spec with the actual contracts and commit:

```bash
git add docs/superpowers/specs/2026-05-17-raycast-extension-design.md
git commit -m "docs(spec): record Solidtime API spike findings"
```

---

## Task 2: Convert pige to npm workspaces

**Files:**
- Modify: `package.json`
- Modify: `.gitignore`
- Modify: `biome.json`

The current `package.json` has no `workspaces` field. Adding it (with an empty `packages/` directory) must not break any existing script.

- [ ] **Step 1: Add `workspaces` and two new scripts to `package.json`**

Edit `package.json` — add the `workspaces` field (top-level, after `keywords` or `files`) and two scripts (preserve all existing fields exactly):

```jsonc
{
  // ... existing fields ...
  "files": ["dist", "LICENSE", "README.md"],
  "workspaces": ["packages/*"],
  "scripts": {
    // ... all existing scripts ...
    "raycast:dev":   "npm run dev   --workspace packages/raycast",
    "raycast:build": "npm run build --workspace packages/raycast"
  },
  // ... rest unchanged
}
```

- [ ] **Step 2: Create the empty packages directory**

```bash
mkdir -p packages
touch packages/.gitkeep
```

- [ ] **Step 3: Exclude Raycast build output from biome and git**

Edit `biome.json` — extend the existing `files.includes` array:

```jsonc
{
  "files": {
    "includes": ["**", "!**/dist", "!**/node_modules", "!**/coverage", "!**/.vitest-cache", "!**/.claude", "!**/.raycast"]
  },
  // ... rest unchanged
}
```

Edit `.gitignore` — append:

```
# Raycast build output
packages/*/.raycast/
packages/*/raycast-env.d.ts
```

- [ ] **Step 4: Run the full CI gate to confirm nothing broke**

```bash
npm install
npm run verify
```

Expected: all checks pass, 96 tests pass, `dist/cli.js` produced.

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json biome.json .gitignore packages/.gitkeep
git commit -m "chore(workspaces): convert pige to npm workspaces (root only)"
```

---

## Task 3: Refactor Solidtime transport to throw structured errors

**Files:**
- Modify: `src/solidtime/client.ts`
- Modify: `tests/solidtime/client.test.ts`

Pige's `req<T>()` currently throws `new Error("Solidtime 500 on /path: …")`. To branch on status (notably 404 for the active-entry endpoint), we replace the plain Error with a `SolidtimeHttpError` subclass and export an `isHttpError` helper.

- [ ] **Step 1: Write a failing test for the new error type**

Add to `tests/solidtime/client.test.ts` (at the bottom, in a new `describe` block):

```ts
import { isHttpError, SolidtimeHttpError } from "../../src/solidtime/client.js";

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
```

- [ ] **Step 2: Run to confirm the test fails**

```bash
npm test -- tests/solidtime/client.test.ts
```

Expected: `SolidtimeHttpError is not exported from src/solidtime/client.ts` or similar.

- [ ] **Step 3: Add the error class and helper to `src/solidtime/client.ts`**

Insert at the top of the file (after the imports):

```ts
export class SolidtimeHttpError extends Error {
  readonly status: number;
  readonly body: string;
  readonly path: string;
  constructor(opts: { status: number; body: string; path: string }) {
    super(`Solidtime ${opts.status} on ${opts.path}: ${opts.body.slice(0, 200)}`);
    this.name = "SolidtimeHttpError";
    this.status = opts.status;
    this.body = opts.body;
    this.path = opts.path;
  }
}

export function isHttpError(e: unknown, status: number): e is SolidtimeHttpError {
  return e instanceof SolidtimeHttpError && e.status === status;
}
```

Then in `createTransport`'s `req<T>` function, replace the `throw new Error(...)` line:

```ts
// before:
throw new Error(`Solidtime ${res.status} on ${path}: ${body.slice(0, 200)}`);
// after:
throw new SolidtimeHttpError({ status: res.status, body, path });
```

- [ ] **Step 4: Run all client tests, confirm pass**

```bash
npm test -- tests/solidtime/client.test.ts
```

Expected: all tests pass, including the two new ones.

- [ ] **Step 5: Run the full test suite to confirm no caller broke**

```bash
npm test
```

Expected: 98 tests pass (96 prior + 2 new).

- [ ] **Step 6: Commit**

```bash
git add src/solidtime/client.ts tests/solidtime/client.test.ts
git commit -m "feat(solidtime): throw SolidtimeHttpError with status/body/path"
```

---

## Task 4: Extend transport to support writes (POST/PUT) without retry

**Files:**
- Modify: `src/solidtime/client.ts`
- Modify: `tests/solidtime/client.test.ts`

The current `req<T>(path)` only does GET. Extend its signature so callers can pass `{ method, body }`. Critically: 5xx retry must remain ONLY for GET (writes are non-idempotent).

- [ ] **Step 1: Write a regression-guard test for GET-retry behaviour**

The write-shaped behaviour (POST body, PUT body, no-retry on writes) is exercised by Task 6's tests, which call the new public methods. Here we only add a regression guard: confirm GETs still retry once on 5xx after the transport refactor.

Add to `tests/solidtime/client.test.ts`:

```ts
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
```

- [ ] **Step 2: Run to confirm the test passes (regression — existing behaviour)**

```bash
npm test -- tests/solidtime/client.test.ts
```

Expected: PASS. (If it fails, the existing retry logic is broken — investigate before continuing.)

- [ ] **Step 3: Extend `req<T>` to accept `{ method, body }` and skip retry on writes**

Replace the entire `req<T>` function inside `createTransport` in `src/solidtime/client.ts`. Note the inner parameter is named `reqOpts` to avoid shadowing `createTransport`'s `opts` (which holds `baseUrl` and `token`):

```ts
async function req<T>(
  path: string,
  reqOpts?: { method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; body?: unknown },
): Promise<T> {
  const method = reqOpts?.method ?? "GET";
  const url = `${opts.baseUrl}${path}`;
  let attempt = 0;
  while (true) {
    attempt++;
    const init: RequestInit = {
      method,
      headers: {
        Authorization: `Bearer ${opts.token}`,
        Accept: "application/json",
        ...(reqOpts?.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      ...(reqOpts?.body !== undefined ? { body: JSON.stringify(reqOpts.body) } : {}),
    };
    const res = await fetch(url, init);
    if (res.ok) {
      const json = (await res.json()) as { data: T };
      return json.data;
    }
    // Retry once on 5xx ONLY for GET — writes are non-idempotent.
    if (method === "GET" && res.status >= 500 && attempt < 2) {
      if (retryDelayMs > 0) await new Promise((r) => setTimeout(r, retryDelayMs));
      continue;
    }
    const body = await res.text().catch(() => "");
    throw new SolidtimeHttpError({ status: res.status, body, path });
  }
}
```

- [ ] **Step 4: Run all tests, confirm pass**

```bash
npm test
```

Expected: 99 tests pass (98 prior + 1 new regression guard).

- [ ] **Step 5: Commit**

```bash
git add src/solidtime/client.ts tests/solidtime/client.test.ts
git commit -m "feat(solidtime): extend transport with method/body; no-retry on writes"
```

---

## Task 5: Rename `listOrganizations` → `listMemberships` and return membership ids

**Files:**
- Modify: `src/solidtime/client.ts`
- Modify: `src/commands/config.ts`
- Modify: `tests/solidtime/client.test.ts`

POST `/time-entries` requires `member_id`. Pige already hits `/v1/users/me/memberships` but only reads `organization.id` and `organization.name`. We rename the method and return the membership `id` alongside, so the Raycast extension can resolve `member_id` without a duplicate API call.

- [ ] **Step 1: Write a failing test for the new return shape**

Edit `tests/solidtime/client.test.ts` — find the existing `listOrganizations` test and replace it (or add alongside if you want to keep both temporarily):

```ts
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
```

- [ ] **Step 2: Run to confirm the test fails**

```bash
npm test -- tests/solidtime/client.test.ts
```

Expected: `c.listMemberships is not a function`.

- [ ] **Step 3: Rename + update return type in `src/solidtime/client.ts`**

Replace the `listOrganizations` method on `AuthClient`:

```ts
// AuthClient type:
export type AuthClient = {
  getMe(): Promise<SolidtimeMe>;
  listMemberships(): Promise<Array<{ id: string; organization: { id: string; name: string } }>>;
};

// implementation inside createAuthClient:
async listMemberships() {
  const raw = await req<
    Array<{ id: string; organization: { id: string; name: string } }>
  >(`/v1/users/me/memberships`);
  return raw.map((m) => ({ id: m.id, organization: { id: m.organization.id, name: m.organization.name } }));
},
```

Delete the old `listOrganizations` method entirely.

- [ ] **Step 4: Update the single in-tree caller — `src/commands/config.ts`**

Find the lines (around 63-74):

```ts
const orgs = await authClient.listOrganizations();
if (orgs.length === 0) {
  throw new Error(t("config.noOrgs"));
}
const orgId =
  orgs.length === 1
    ? orgs[0]!.id
    : await select({
        message: t("config.org"),
        default: existingCfgEarly?.solidtime.organizationId,
        choices: orgs.map((o) => ({ name: o.name, value: o.id })),
      });
```

Replace with:

```ts
const memberships = await authClient.listMemberships();
if (memberships.length === 0) {
  throw new Error(t("config.noOrgs"));
}
const orgId =
  memberships.length === 1
    ? memberships[0]!.organization.id
    : await select({
        message: t("config.org"),
        default: existingCfgEarly?.solidtime.organizationId,
        choices: memberships.map((m) => ({ name: m.organization.name, value: m.organization.id })),
      });
```

- [ ] **Step 5: Run typecheck and full tests**

```bash
npm run typecheck && npm test
```

Expected: all green. If a stale test for `listOrganizations` still exists in `tests/solidtime/client.test.ts`, delete it.

- [ ] **Step 6: Commit**

```bash
git add src/solidtime/client.ts src/commands/config.ts tests/solidtime/client.test.ts
git commit -m "refactor(solidtime): rename listOrganizations to listMemberships, expose membership id"
```

---

## Task 6: Add `getRunningEntry`, `startEntry`, `stopEntry` to the client

**Files:**
- Modify: `src/solidtime/client.ts`
- Modify: `src/solidtime/types.ts` (add `userId` if needed by mapping)
- Modify: `tests/solidtime/client.test.ts`

Three methods, one commit (they share infrastructure and ship together).

- [ ] **Step 1: Write failing tests for all three methods**

Add to `tests/solidtime/client.test.ts`:

```ts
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
```

- [ ] **Step 2: Run, confirm failures**

```bash
npm test -- tests/solidtime/client.test.ts
```

Expected: failures for `c.startEntry / c.stopEntry / c.getRunningEntry is not a function`.

- [ ] **Step 3: Add the three methods to the client**

Edit `src/solidtime/client.ts`:

Update `AuthClient` type:

```ts
export type AuthClient = {
  getMe(): Promise<SolidtimeMe>;
  listMemberships(): Promise<Array<{ id: string; organization: { id: string; name: string } }>>;
  getRunningEntry(): Promise<TimeEntry | null>;
};
```

Update `OrgClient` type:

```ts
export type OrgClient = {
  listProjects(): Promise<SolidtimeProject[]>;
  fetchTimeEntries(fromYmd: string, toYmd: string): Promise<TimeEntry[]>;
  startEntry(input: { memberId: string; projectId: string; startIso: string }): Promise<TimeEntry>;
  stopEntry(input: { id: string; endIso: string }): Promise<TimeEntry>;
};
```

Add a shared mapper at module scope (top of file, after imports):

```ts
type RawTimeEntry = {
  id: string;
  start: string;
  end: string | null;
  duration: number | null;
  project_id: string | null;
  description: string | null;
  billable: boolean;
};

function mapEntry(raw: RawTimeEntry): TimeEntry {
  return {
    id: raw.id,
    start: raw.start,
    end: raw.end,
    duration: raw.duration,
    projectId: raw.project_id ?? "",
    description: raw.description ?? "",
    billable: raw.billable,
  };
}
```

In `createAuthClient`, add the `getRunningEntry` method:

```ts
async getRunningEntry() {
  try {
    const raw = await req<RawTimeEntry>(`/v1/users/me/time-entries/active`);
    return mapEntry(raw);
  } catch (e) {
    if (isHttpError(e, 404)) return null;
    throw e;
  }
},
```

In `createOrgClient`, add the two write methods:

```ts
async startEntry(input) {
  const raw = await req<RawTimeEntry>(`/v1/organizations/${orgId}/time-entries`, {
    method: "POST",
    body: {
      member_id: input.memberId,
      project_id: input.projectId,
      start: input.startIso,
      billable: true,
      description: "",
    },
  });
  return mapEntry(raw);
},
async stopEntry(input) {
  const raw = await req<RawTimeEntry>(`/v1/organizations/${orgId}/time-entries/${input.id}`, {
    method: "PUT",
    body: { end: input.endIso },
  });
  return mapEntry(raw);
},
```

Also refactor the existing `fetchTimeEntries` to use `mapEntry` (DRY):

```ts
async fetchTimeEntries(fromYmd, toYmd) {
  const startIso = `${fromYmd}T00:00:00Z`;
  const endIso = `${toYmd}T23:59:59Z`;
  const qs = new URLSearchParams({ start: startIso, end: endIso, per_page: "1000" }).toString();
  const raw = await req<RawTimeEntry[]>(`/v1/organizations/${orgId}/time-entries?${qs}`);
  return raw.map(mapEntry);
},
```

- [ ] **Step 4: Run all tests**

```bash
npm test
```

Expected: all green, 6 new tests pass.

- [ ] **Step 5: Run typecheck**

```bash
npm run typecheck
```

Expected: clean.

- [ ] **Step 6: Commit**

```bash
git add src/solidtime/client.ts tests/solidtime/client.test.ts
git commit -m "feat(solidtime): add getRunningEntry, startEntry, stopEntry"
```

---

## Task 7: Scaffold `packages/raycast/`

**Files (all created):**
- Create: `packages/raycast/package.json`
- Create: `packages/raycast/tsconfig.json`
- Create: `packages/raycast/.gitignore`
- Create: `packages/raycast/CLAUDE.md`
- Create: `packages/raycast/assets/icon.png` (16x16 transparent PNG placeholder is fine)
- Create: `packages/raycast/src/pige.tsx` (empty stub — real impl in Task 16)
- Create: `packages/raycast/src/stop-timer.ts` (empty stub — real impl in Task 15)

- [ ] **Step 1: Create `packages/raycast/package.json`**

```json
{
  "name": "pige-timer",
  "version": "0.0.1",
  "private": true,
  "title": "Pige Timer",
  "description": "Start, stop, and switch Solidtime timers by pige client.",
  "icon": "icon.png",
  "author": "rashad",
  "license": "MIT",
  "commands": [
    {
      "name": "pige",
      "title": "Pige",
      "description": "List clients and the current running timer.",
      "mode": "view"
    },
    {
      "name": "stop-timer",
      "title": "Stop Timer",
      "description": "Stop the currently running Solidtime timer.",
      "mode": "no-view"
    }
  ],
  "dependencies": {
    "@raycast/api": "^1.80.0",
    "@napi-rs/keyring": "^1.3.0"
  },
  "devDependencies": {
    "@raycast/utils": "^1.17.0",
    "@types/node": "^22.0.0",
    "@types/react": "^18.3.0",
    "typescript": "^5.4.0"
  },
  "scripts": {
    "dev": "ray develop",
    "build": "ray build -e dist",
    "lint": "ray lint"
  }
}
```

- [ ] **Step 2: Create `packages/raycast/tsconfig.json`**

```json
{
  "$schema": "https://json.schemastore.org/tsconfig",
  "include": ["src/**/*", "raycast-env.d.ts", "../../src/**/*"],
  "exclude": ["node_modules"],
  "compilerOptions": {
    "lib": ["ES2022"],
    "module": "ESNext",
    "target": "ES2022",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "isolatedModules": true,
    "esModuleInterop": true,
    "jsx": "react-jsx",
    "resolveJsonModule": true,
    "moduleResolution": "Bundler"
  }
}
```

Note: `../../src/**/*` is included so the Raycast extension can import from pige's `src/` via relative paths and have TypeScript resolve them. Forbidden imports (`commands/*`, `render/*`, etc.) are enforced by code review per the spec, not the compiler.

- [ ] **Step 3: Create `packages/raycast/.gitignore`**

```
node_modules/
.raycast/
raycast-env.d.ts
dist/
```

- [ ] **Step 4: Create `packages/raycast/CLAUDE.md`**

```markdown
# packages/raycast — agent notes

A Raycast extension wrapped around pige's Solidtime client. Lives as an npm
workspace inside the pige repo. Talks directly to Solidtime via the shared
client at `../../src/solidtime/client.ts`.

## Import contract — what we may pull from pige's `src/`

✅ Allowed
- `src/solidtime/types.ts`
- `src/solidtime/client.ts`
- `src/config/schema.ts`
- `src/config/store.ts`
- `src/config/keychain.ts`

❌ Forbidden (enforced by code review, not the compiler)
- `src/commands/*`  (inquirer-based, breaks in Raycast's runtime)
- `src/render/*`    (chalk/ANSI; useless here)
- `src/cli/*`, `src/cli.ts`
- `src/domain/*`    (pige-specific aggregation; extension doesn't need it)

If you find yourself wanting something from `domain/`, that's a signal to
extract `packages/core/` first. Don't do it inline.

## Dev loop

```bash
# from repo root
npm run raycast:dev
# or from this directory
npm run dev
```

`ray develop` prints "Importing extension..." then watches for changes. Open
Raycast — the `Pige` and `Stop Timer` commands appear.

## Manual smoke-test checklist (run before any release)

- [ ] No timer running → `Pige` shows "No timer running", clients listed
- [ ] Start a timer from `Pige` → toast confirms, list refreshes with running entry
- [ ] `Stop Timer` (no-view) → toast `Stopped: [Client] (Nh Nm)`
- [ ] `Stop Timer` with nothing running → toast `No timer running`
- [ ] Switch project (timer running → pick another client) → previous entry stopped, new one started
- [ ] Running timer on an unmapped Solidtime project → displays as `<project name> · (unmapped)`
- [ ] Bad token → toast `Configure pige first — run 'pige config' in a terminal`
- [ ] Network offline → red toast `Can't reach Solidtime. Check your connection.`

## Colour mapping

See `src/lib/colors.ts`. Pige's palette → Raycast `Color` enum. Approximate.
```

- [ ] **Step 5: Create a placeholder icon**

Either copy a 16x16 transparent PNG into `packages/raycast/assets/icon.png`, or generate one:

```bash
mkdir -p packages/raycast/assets
# 16x16 transparent PNG via ImageMagick or any source; ray requires it to exist
# Quick fallback: use the Raycast example icon
curl -sL https://raycast.com/favicon.ico -o packages/raycast/assets/icon.png || true
# If that fails, create any non-empty .png file:
[ -s packages/raycast/assets/icon.png ] || printf '\x89PNG\r\n\x1a\n' > packages/raycast/assets/icon.png
```

(The real icon design is out of scope for v1; we just need a non-empty file so `ray build` doesn't error.)

- [ ] **Step 6: Create empty stub files for the two commands**

```bash
mkdir -p packages/raycast/src/lib packages/raycast/tests/lib
```

`packages/raycast/src/pige.tsx`:

```tsx
// Filled in by Task 16.
export default function PigeCommand() {
  return null;
}
```

`packages/raycast/src/stop-timer.ts`:

```ts
// Filled in by Task 15.
export default async function StopTimer(): Promise<void> {
  return;
}
```

- [ ] **Step 7: Install workspace deps**

```bash
npm install
```

Expected: installs `@raycast/api`, `@raycast/utils`, `@types/react` into `packages/raycast/node_modules` (hoisted to root if dedup allows).

- [ ] **Step 8: Verify the extension builds**

```bash
npm run raycast:build
```

Expected: `ray build` produces output in `packages/raycast/dist/` without errors. If `ray` complains about missing `raycast-env.d.ts`, that's auto-generated on first `ray develop` — run that once to generate it:

```bash
# briefly: Ctrl-C after "Importing extension..." appears
npm run raycast:dev
```

- [ ] **Step 9: Commit**

```bash
git add packages/raycast/package.json packages/raycast/tsconfig.json packages/raycast/.gitignore packages/raycast/CLAUDE.md packages/raycast/assets/icon.png packages/raycast/src/pige.tsx packages/raycast/src/stop-timer.ts package-lock.json
git commit -m "feat(raycast): scaffold packages/raycast workspace"
```

---

## Task 8: `lib/colors.ts` — pige palette → Raycast Color

**Files:**
- Create: `packages/raycast/src/lib/colors.ts`
- Create: `packages/raycast/tests/lib/colors.test.ts`

- [ ] **Step 1: Write the failing test**

`packages/raycast/tests/lib/colors.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { Color } from "@raycast/api";
import { paletteToRaycast } from "../../src/lib/colors.js";
import type { ColorKey } from "../../../../src/config/schema.js";

describe("paletteToRaycast", () => {
  const cases: Array<[ColorKey, Color]> = [
    ["blue", Color.Blue],
    ["green", Color.Green],
    ["amber", Color.Orange],
    ["pink", Color.Magenta],
    ["cyan", Color.Blue],
    ["purple", Color.Purple],
  ];
  for (const [key, expected] of cases) {
    it(`maps ${key} → ${String(expected)}`, () => {
      expect(paletteToRaycast(key)).toBe(expected);
    });
  }
});
```

- [ ] **Step 2: Run, confirm failure**

```bash
npm test -- packages/raycast/tests/lib/colors.test.ts
```

Expected: import error — `paletteToRaycast` not found.

- [ ] **Step 3: Implement**

`packages/raycast/src/lib/colors.ts`:

```ts
import { Color } from "@raycast/api";
import type { ColorKey } from "../../../../src/config/schema.js";

const MAP: Record<ColorKey, Color> = {
  blue: Color.Blue,
  green: Color.Green,
  amber: Color.Orange,
  pink: Color.Magenta,
  cyan: Color.Blue,
  purple: Color.Purple,
};

export function paletteToRaycast(key: ColorKey): Color {
  return MAP[key];
}
```

- [ ] **Step 4: Run, confirm pass**

```bash
npm test -- packages/raycast/tests/lib/colors.test.ts
```

Expected: 6 tests pass.

- [ ] **Step 5: Commit**

```bash
git add packages/raycast/src/lib/colors.ts packages/raycast/tests/lib/colors.test.ts
git commit -m "feat(raycast): map pige palette to Raycast Color"
```

---

## Task 9: `lib/config.ts` — load pige's config + token

**Files:**
- Create: `packages/raycast/src/lib/config.ts`
- Create: `packages/raycast/tests/lib/config.test.ts`

Re-exports `loadConfig` and `getToken` from pige's `src/config/`, plus a single `loadPigeContext()` helper that returns both (or throws).

- [ ] **Step 1: Write the failing test**

`packages/raycast/tests/lib/config.test.ts`:

```ts
import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("../../../../src/config/store.js", () => ({
  loadConfig: vi.fn(),
  configPath: () => "/fake/path",
}));
vi.mock("../../../../src/config/keychain.js", () => ({
  getToken: vi.fn(),
}));

import { loadConfig } from "../../../../src/config/store.js";
import { getToken } from "../../../../src/config/keychain.js";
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
```

- [ ] **Step 2: Run, confirm failure**

```bash
npm test -- packages/raycast/tests/lib/config.test.ts
```

Expected: import error for `loadPigeContext` / `MissingPigeConfigError`.

- [ ] **Step 3: Implement**

`packages/raycast/src/lib/config.ts`:

```ts
import { loadConfig } from "../../../../src/config/store.js";
import { getToken } from "../../../../src/config/keychain.js";
import type { Config } from "../../../../src/config/schema.js";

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
```

- [ ] **Step 4: Run, confirm pass**

```bash
npm test -- packages/raycast/tests/lib/config.test.ts
```

Expected: 3 tests pass.

- [ ] **Step 5: Commit**

```bash
git add packages/raycast/src/lib/config.ts packages/raycast/tests/lib/config.test.ts
git commit -m "feat(raycast): loadPigeContext helper (config + token from pige)"
```

---

## Task 10: `lib/errors.ts` — map API errors to Raycast toasts

**Files:**
- Create: `packages/raycast/src/lib/errors.ts`
- Create: `packages/raycast/tests/lib/errors.test.ts`

- [ ] **Step 1: Write the failing test**

`packages/raycast/tests/lib/errors.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { errorToToastMessage } from "../../src/lib/errors.js";
import { SolidtimeHttpError } from "../../../../src/solidtime/client.js";
import { MissingPigeConfigError } from "../../src/lib/config.js";

describe("errorToToastMessage", () => {
  it("401 → token rejected", () => {
    const e = new SolidtimeHttpError({ status: 401, body: "", path: "/x" });
    expect(errorToToastMessage(e)).toBe("Solidtime rejected the token. Re-run `pige config`.");
  });
  it("403 → token rejected", () => {
    const e = new SolidtimeHttpError({ status: 403, body: "", path: "/x" });
    expect(errorToToastMessage(e)).toBe("Solidtime rejected the token. Re-run `pige config`.");
  });
  it("404 → already stopped/removed", () => {
    const e = new SolidtimeHttpError({ status: 404, body: "", path: "/x" });
    expect(errorToToastMessage(e)).toBe("Timer already stopped or removed.");
  });
  it("422 → uses the body (truncated to 200 chars)", () => {
    const long = "a".repeat(500);
    const e = new SolidtimeHttpError({ status: 422, body: long, path: "/x" });
    const msg = errorToToastMessage(e);
    expect(msg.length).toBeLessThanOrEqual(200);
    expect(msg.startsWith("a")).toBe(true);
  });
  it("5xx → server error", () => {
    const e = new SolidtimeHttpError({ status: 503, body: "", path: "/x" });
    expect(errorToToastMessage(e)).toBe("Solidtime server error — please retry.");
  });
  it("MissingPigeConfigError → setup hint", () => {
    expect(errorToToastMessage(new MissingPigeConfigError())).toContain("Configure pige first");
  });
  it("network-ish Error → connectivity hint", () => {
    expect(errorToToastMessage(new TypeError("fetch failed"))).toBe(
      "Can't reach Solidtime. Check your connection.",
    );
  });
  it("unknown Error → its message", () => {
    expect(errorToToastMessage(new Error("weird"))).toBe("weird");
  });
});
```

- [ ] **Step 2: Run, confirm failure**

```bash
npm test -- packages/raycast/tests/lib/errors.test.ts
```

Expected: `errorToToastMessage` not exported.

- [ ] **Step 3: Implement**

`packages/raycast/src/lib/errors.ts`:

```ts
import { isHttpError, SolidtimeHttpError } from "../../../../src/solidtime/client.js";
import { MissingPigeConfigError } from "./config.js";

export function errorToToastMessage(e: unknown): string {
  if (e instanceof MissingPigeConfigError) return e.message;
  if (e instanceof SolidtimeHttpError) {
    if (isHttpError(e, 401) || isHttpError(e, 403)) {
      return "Solidtime rejected the token. Re-run `pige config`.";
    }
    if (isHttpError(e, 404)) return "Timer already stopped or removed.";
    if (e.status === 422) return e.body.slice(0, 200);
    if (e.status >= 500) return "Solidtime server error — please retry.";
    return e.message;
  }
  // Network failures from undici/Node show up as TypeError("fetch failed")
  // or with an undici cause property.
  if (e instanceof TypeError && /fetch/i.test(e.message)) {
    return "Can't reach Solidtime. Check your connection.";
  }
  return e instanceof Error ? e.message : String(e);
}
```

- [ ] **Step 4: Run, confirm pass**

```bash
npm test -- packages/raycast/tests/lib/errors.test.ts
```

Expected: 8 tests pass.

- [ ] **Step 5: Commit**

```bash
git add packages/raycast/src/lib/errors.ts packages/raycast/tests/lib/errors.test.ts
git commit -m "feat(raycast): map API/config errors to user-facing toast messages"
```

---

## Task 11: `lib/clients.ts` — resolve project ↔ pige client

**Files:**
- Create: `packages/raycast/src/lib/clients.ts`
- Create: `packages/raycast/tests/lib/clients.test.ts`

Two pure helpers: `findClientByProjectId(clients, projectId)` returns the pige client containing that project (or undefined), and `displayProjectsForClients(clients)` filters out clients with empty `solidtimeProjectIds` and sorts alphabetically by label.

- [ ] **Step 1: Write the failing test**

`packages/raycast/tests/lib/clients.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import type { Client } from "../../../../src/config/schema.js";
import { findClientByProjectId, displayClients } from "../../src/lib/clients.js";

const acme: Client = {
  id: "acme", label: "Acme", color: "blue", targetDaysPerWeek: 5,
  solidtimeProjectIds: ["p-a1", "p-a2"],
};
const globex: Client = {
  id: "globex", label: "Globex", color: "green", targetDaysPerWeek: 2,
  solidtimeProjectIds: ["p-g1"],
};
const empty: Client = {
  id: "empty", label: "Empty", color: "pink", targetDaysPerWeek: 1,
  solidtimeProjectIds: [],
};

describe("findClientByProjectId", () => {
  it("returns the client whose array contains the project id", () => {
    expect(findClientByProjectId([acme, globex], "p-a2")).toBe(acme);
    expect(findClientByProjectId([acme, globex], "p-g1")).toBe(globex);
  });
  it("returns undefined when no client owns the project", () => {
    expect(findClientByProjectId([acme, globex], "p-unknown")).toBeUndefined();
  });
});

describe("displayClients", () => {
  it("filters out clients with no mapped projects", () => {
    expect(displayClients([acme, empty, globex])).toEqual([acme, globex]);
  });
  it("sorts alphabetically by label, case-insensitive", () => {
    expect(displayClients([globex, acme]).map((c) => c.label)).toEqual(["Acme", "Globex"]);
  });
});
```

- [ ] **Step 2: Run, confirm failure**

```bash
npm test -- packages/raycast/tests/lib/clients.test.ts
```

Expected: import errors.

- [ ] **Step 3: Implement**

`packages/raycast/src/lib/clients.ts`:

```ts
import type { Client } from "../../../../src/config/schema.js";

export function findClientByProjectId(clients: Client[], projectId: string): Client | undefined {
  return clients.find((c) => c.solidtimeProjectIds.includes(projectId));
}

export function displayClients(clients: Client[]): Client[] {
  return clients
    .filter((c) => c.solidtimeProjectIds.length > 0)
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" }));
}
```

- [ ] **Step 4: Run, confirm pass**

```bash
npm test -- packages/raycast/tests/lib/clients.test.ts
```

Expected: 4 tests pass.

- [ ] **Step 5: Commit**

```bash
git add packages/raycast/src/lib/clients.ts packages/raycast/tests/lib/clients.test.ts
git commit -m "feat(raycast): client/project resolution helpers"
```

---

## Task 12: `lib/solidtime.ts` — extension's client factory + member id resolution

**Files:**
- Create: `packages/raycast/src/lib/solidtime.ts`
- Create: `packages/raycast/tests/lib/solidtime.test.ts`

Wraps `createAuthClient` and `createOrgClient` from pige into a single `getPigeClients(ctx)` that also resolves `memberId` (cached for the module lifetime — Raycast spawns a fresh Node process per command invocation, so module-scope caching is effectively per-invocation).

- [ ] **Step 1: Write the failing test**

`packages/raycast/tests/lib/solidtime.test.ts`:

```ts
import { describe, expect, it, vi, beforeEach } from "vitest";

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
      listMemberships: vi.fn().mockResolvedValue([
        { id: "mem-A", organization: { id: "org-A", name: "RK" } },
      ]),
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
```

- [ ] **Step 2: Run, confirm failure**

```bash
npm test -- packages/raycast/tests/lib/solidtime.test.ts
```

Expected: import error for `getPigeClients`.

- [ ] **Step 3: Implement**

`packages/raycast/src/lib/solidtime.ts`:

```ts
import {
  createAuthClient,
  createOrgClient,
  type AuthClient,
  type OrgClient,
} from "../../../../src/solidtime/client.js";
import type { PigeContext } from "./config.js";

export type PigeClients = {
  auth: AuthClient;
  org: OrgClient;
  memberId: string;
};

export async function getPigeClients(ctx: PigeContext): Promise<PigeClients> {
  const auth = createAuthClient({ baseUrl: ctx.config.solidtime.baseUrl, token: ctx.token });
  const org = createOrgClient({
    baseUrl: ctx.config.solidtime.baseUrl,
    token: ctx.token,
    organizationId: ctx.config.solidtime.organizationId,
  });
  const memberships = await auth.listMemberships();
  const match = memberships.find((m) => m.organization.id === ctx.config.solidtime.organizationId);
  if (!match) {
    throw new Error(
      `No Solidtime membership for org "${ctx.config.solidtime.organizationId}". Re-run \`pige config\`.`,
    );
  }
  return { auth, org, memberId: match.id };
}
```

- [ ] **Step 4: Run, confirm pass**

```bash
npm test -- packages/raycast/tests/lib/solidtime.test.ts
```

Expected: 2 tests pass.

- [ ] **Step 5: Commit**

```bash
git add packages/raycast/src/lib/solidtime.ts packages/raycast/tests/lib/solidtime.test.ts
git commit -m "feat(raycast): client factory with member-id resolution"
```

---

## Task 13: `stop-timer` command (no-view)

**Files:**
- Modify: `packages/raycast/src/stop-timer.ts`

Pure imperative command — load context, get running entry, stop it (or toast "no timer running"), toast success/error. No tests; smoke-tested manually.

- [ ] **Step 1: Replace the stub with the real implementation**

`packages/raycast/src/stop-timer.ts`:

```ts
import { showToast, Toast } from "@raycast/api";
import { loadPigeContext } from "./lib/config.js";
import { getPigeClients } from "./lib/solidtime.js";
import { findClientByProjectId } from "./lib/clients.js";
import { errorToToastMessage } from "./lib/errors.js";

function formatElapsed(startIso: string, endIso: string): string {
  const ms = new Date(endIso).getTime() - new Date(startIso).getTime();
  const totalMin = Math.max(0, Math.floor(ms / 60_000));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export default async function StopTimer(): Promise<void> {
  try {
    const ctx = await loadPigeContext();
    const { auth, org } = await getPigeClients(ctx);

    const running = await auth.getRunningEntry();
    if (!running) {
      await showToast({ style: Toast.Style.Success, title: "No timer running" });
      return;
    }

    const nowIso = new Date().toISOString().replace(/\.\d+Z$/, "Z");
    const stopped = await org.stopEntry({ id: running.id, endIso: nowIso });

    const client = findClientByProjectId(ctx.config.clients, stopped.projectId);
    const label = client?.label ?? "(unmapped project)";
    const elapsed = formatElapsed(stopped.start, stopped.end ?? nowIso);
    await showToast({
      style: Toast.Style.Success,
      title: `Stopped: ${label} (${elapsed})`,
    });
  } catch (e) {
    await showToast({
      style: Toast.Style.Failure,
      title: "Pige",
      message: errorToToastMessage(e),
    });
  }
}
```

- [ ] **Step 2: Build to confirm it compiles**

```bash
npm run raycast:build
```

Expected: clean build.

- [ ] **Step 3: Manual smoke test**

Start a timer in Solidtime's web UI on any project. From repo root:

```bash
npm run raycast:dev
```

In Raycast, run "Stop Timer". Expected: toast `Stopped: [Client/(unmapped project)] (Nm)`. Repeat with no timer running — expected: `No timer running`.

- [ ] **Step 4: Commit**

```bash
git add packages/raycast/src/stop-timer.ts
git commit -m "feat(raycast): stop-timer command (no-view, hotkey-friendly)"
```

---

## Task 14: `pige` list command (view)

**Files:**
- Modify: `packages/raycast/src/pige.tsx`

A React list view with a "Current timer" section and a "Clients" section. Uses `useEffect` to fetch on mount and refetch after every action.

- [ ] **Step 1: Replace the stub with the real implementation**

`packages/raycast/src/pige.tsx`:

```tsx
import { Action, ActionPanel, Color, Icon, List, showToast, Toast } from "@raycast/api";
import { useEffect, useState } from "react";
import type { Client } from "../../../src/config/schema.js";
import type { TimeEntry } from "../../../src/solidtime/types.js";
import { paletteToRaycast } from "./lib/colors.js";
import { displayClients, findClientByProjectId } from "./lib/clients.js";
import { loadPigeContext, type PigeContext } from "./lib/config.js";
import { errorToToastMessage } from "./lib/errors.js";
import { getPigeClients, type PigeClients } from "./lib/solidtime.js";

type LoadedState = {
  ctx: PigeContext;
  clients: PigeClients;
  running: TimeEntry | null;
};

function formatElapsed(startIso: string, nowMs: number): string {
  const ms = Math.max(0, nowMs - new Date(startIso).getTime());
  const totalMin = Math.floor(ms / 60_000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function nowIso(): string {
  return new Date().toISOString().replace(/\.\d+Z$/, "Z");
}

export default function PigeCommand(): JSX.Element {
  const [loading, setLoading] = useState(true);
  const [state, setState] = useState<LoadedState | null>(null);
  // Re-render every minute so the elapsed-time string ticks visually
  // without re-fetching from the API.
  const [, setTick] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 60_000);
    return () => clearInterval(id);
  }, []);

  async function refresh(): Promise<void> {
    setLoading(true);
    try {
      const ctx = await loadPigeContext();
      const clients = await getPigeClients(ctx);
      const running = await clients.auth.getRunningEntry();
      setState({ ctx, clients, running });
    } catch (e) {
      await showToast({ style: Toast.Style.Failure, title: "Pige", message: errorToToastMessage(e) });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function startFor(client: Client): Promise<void> {
    if (!state) return;
    const firstProjectId = client.solidtimeProjectIds[0];
    if (!firstProjectId) {
      await showToast({ style: Toast.Style.Failure, title: `${client.label} has no project mapped` });
      return;
    }
    try {
      if (state.running) {
        await state.clients.org.stopEntry({ id: state.running.id, endIso: nowIso() });
      }
      await state.clients.org.startEntry({
        memberId: state.clients.memberId,
        projectId: firstProjectId,
        startIso: nowIso(),
      });
      await showToast({ style: Toast.Style.Success, title: `Started: ${client.label}` });
      await refresh();
    } catch (e) {
      await showToast({ style: Toast.Style.Failure, title: "Pige", message: errorToToastMessage(e) });
    }
  }

  async function stopCurrent(): Promise<void> {
    if (!state?.running) return;
    try {
      await state.clients.org.stopEntry({ id: state.running.id, endIso: nowIso() });
      await showToast({ style: Toast.Style.Success, title: "Stopped" });
      await refresh();
    } catch (e) {
      await showToast({ style: Toast.Style.Failure, title: "Pige", message: errorToToastMessage(e) });
    }
  }

  const visibleClients = state ? displayClients(state.ctx.config.clients) : [];
  const runningClient = state?.running
    ? findClientByProjectId(state.ctx.config.clients, state.running.projectId)
    : undefined;
  const runningTitle = state?.running
    ? `${runningClient?.label ?? "(unmapped project)"} · ${formatElapsed(state.running.start, Date.now())}`
    : "No timer running";

  return (
    <List isLoading={loading} searchBarPlaceholder="Search clients…">
      <List.Section title="Current timer">
        <List.Item
          icon={state?.running ? { source: Icon.Play, tintColor: Color.Green } : Icon.Pause}
          title={runningTitle}
          actions={
            state?.running ? (
              <ActionPanel>
                <Action title="Stop" icon={Icon.Stop} onAction={stopCurrent} />
                <Action title="Refresh" icon={Icon.ArrowClockwise} onAction={refresh} />
              </ActionPanel>
            ) : (
              <ActionPanel>
                <Action title="Refresh" icon={Icon.ArrowClockwise} onAction={refresh} />
              </ActionPanel>
            )
          }
        />
      </List.Section>
      <List.Section title="Clients">
        {visibleClients.map((c) => {
          const isCurrent = runningClient?.id === c.id;
          const actionTitle = state?.running
            ? isCurrent
              ? "Already running"
              : `Switch to ${c.label}`
            : `Start ${c.label}`;
          return (
            <List.Item
              key={c.id}
              icon={{ source: Icon.Circle, tintColor: paletteToRaycast(c.color) }}
              title={c.label}
              accessories={[{ text: `${c.targetDaysPerWeek} d/week` }]}
              actions={
                <ActionPanel>
                  <Action
                    title={actionTitle}
                    icon={state?.running ? Icon.Switch : Icon.Play}
                    onAction={isCurrent ? undefined : () => startFor(c)}
                  />
                  <Action.CopyToClipboard
                    title="Copy First Project ID"
                    content={c.solidtimeProjectIds[0] ?? ""}
                  />
                  <Action title="Refresh" icon={Icon.ArrowClockwise} onAction={refresh} />
                </ActionPanel>
              }
            />
          );
        })}
      </List.Section>
    </List>
  );
}
```

- [ ] **Step 2: Build to confirm it compiles**

```bash
npm run raycast:build
```

Expected: clean build. If TypeScript complains about JSX, check that `packages/raycast/tsconfig.json` has `"jsx": "react-jsx"`.

- [ ] **Step 3: Manual smoke test from the checklist**

```bash
npm run raycast:dev
```

In Raycast, run "Pige". Walk through every item in `packages/raycast/CLAUDE.md`'s smoke-test checklist. Stop on the first failure and fix before continuing.

- [ ] **Step 4: Commit**

```bash
git add packages/raycast/src/pige.tsx
git commit -m "feat(raycast): pige list command with start/stop/switch actions"
```

---

## Task 15: Wire CI to build the extension

**Files:**
- Modify: `.github/workflows/ci.yml`

- [ ] **Step 1: Add the build-extension step**

Edit `.github/workflows/ci.yml`. After the existing `- run: npm run build` step, append:

```yaml
      - run: npm run raycast:build
```

The full job section after editing:

```yaml
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - uses: actions/setup-node@v6
        with:
          node-version: 20
          cache: npm
      - run: npm ci
      - run: npm run check
      - run: npm run typecheck
      - run: npm test
      - run: npm run build
      - run: npm run raycast:build
```

- [ ] **Step 2: Run the same locally to confirm**

```bash
npm run verify && npm run raycast:build
```

Expected: all green.

- [ ] **Step 3: Commit**

```bash
git add .github/workflows/ci.yml
git commit -m "ci: build Raycast extension on every push"
```

---

## Task 16: README + CHANGELOG

**Files:**
- Modify: `README.md`
- Modify: `CHANGELOG.md`

- [ ] **Step 1: Add a "Raycast extension" section to README**

Insert after the "Shell completion" section in `README.md`:

```markdown
## Raycast extension (macOS)

A bundled Raycast extension lets you view the current timer, start/stop, and switch projects (by pige client) from anywhere. Requires [Raycast](https://raycast.com) installed.

```bash
npm run raycast:dev          # runs `ray develop`; opens the extension in Raycast
```

For a permanent install: in Raycast, open Extensions → "Import Extension" → pick the `packages/raycast/` directory. Bind a hotkey to `Stop Timer` for one-key timer stop.

Two commands ship:
- **Pige** — list view: shows the running timer and lets you start or switch by client.
- **Stop Timer** — no-UI command, designed for a global hotkey.

The extension reads pige's existing config (`~/.config/pige/config.json`) and Solidtime token (macOS Keychain). Run `pige config` first if you haven't already.
```

- [ ] **Step 2: Add a CHANGELOG entry**

Edit `CHANGELOG.md` — under `## [Unreleased]`, add:

```markdown
### Added

- **Raycast extension** (`packages/raycast/`): start, stop, and switch Solidtime timers by pige client without leaving the keyboard. Two commands: `Pige` (list view) and `Stop Timer` (no-view, hotkey-friendly). Requires Raycast (macOS only).
- **Solidtime write API**: pige's client now supports `getRunningEntry`, `startEntry`, and `stopEntry`. Reads still retry once on 5xx; writes never retry (avoid duplicate entries).

### Changed

- Pige is now an npm workspaces monorepo (root + `packages/raycast/`). Existing CLI usage and install flow are unchanged; `npm install` continues to install everything.
- `AuthClient.listOrganizations` renamed to `listMemberships` and now returns the membership id alongside the org. Internal refactor; no user-visible change.
- Solidtime transport now throws `SolidtimeHttpError { status, body, path }` instead of a plain `Error`. Existing callers that just rethrow are unaffected.
```

- [ ] **Step 3: Commit**

```bash
git add README.md CHANGELOG.md
git commit -m "docs: document Raycast extension install + Unreleased entry"
```

---

## Final task: pre-release manual checklist

After all tasks land, run through this once before tagging a release:

- [ ] `npm run verify` → all green
- [ ] `npm run raycast:build` → clean build
- [ ] `pige today` still works (sanity check on the refactored client)
- [ ] Open Raycast, run "Pige" → list renders, running timer shows or "No timer running"
- [ ] Start a timer from Raycast → toast confirms, list refreshes, Solidtime web UI shows the entry
- [ ] "Stop Timer" → toast confirms, web UI shows entry closed
- [ ] Switch projects (timer running → pick a different client) → web UI shows two entries, the second still running
- [ ] Wrong token: temporarily set `PIGE_SOLIDTIME_TOKEN=bad` and re-run "Pige" → red toast `Solidtime rejected the token. Re-run \`pige config\`.`
- [ ] Network off (turn off Wi-Fi): run "Stop Timer" → red toast `Can't reach Solidtime. Check your connection.`

If all green: ready to release. Bump `package.json` version (minor: this adds a feature), update `CHANGELOG.md`'s `[Unreleased]` to `[X.Y.0] — date`, tag, push, push tag.
