# Raycast extension — design

Date: 2026-05-17
Backlog item: #9

## Problem

`pige` is read-only. Time entries are tracked via Solidtime's web UI or other clients, and `pige` only ingests and visualises them. The user wants to start, stop, and switch timers from Raycast without leaving the keyboard — which means adding the first write surface to `pige`'s Solidtime client, and packaging that surface as a Raycast extension.

## Goal

A Raycast extension, shipped from the `pige` repository, that lets the user:
- See the currently running Solidtime timer (project name resolved to its pige client label, elapsed time).
- Stop the running timer from a global hotkey, without opening any UI.
- Pick a pige client from a list and start a new timer on it (stopping any current one in the same gesture).

The work touches three layers: extending `src/solidtime/client.ts` with write methods, restructuring `pige` as an npm workspaces monorepo with `packages/raycast/`, and building the Raycast extension itself.

## Non-goals (v1)

- Publishing to the Raycast Store.
- Multi-org support inside the extension (single org, matches pige's model).
- A picker for Solidtime *tasks* under projects (projects only; pige already ignores tasks).
- Description prompts when starting a timer (always sends empty string).
- A "today's totals" widget in the list (would require lifting `domain/aggregate.ts` into a shared package).
- Recency- or favourite-based client ordering (alphabetical, mapped clients first).
- Editing or deleting historical entries.
- Notifications when daily/weekly targets are hit.
- Caching `member_id` into `config.json` (looked up on each launch).
- A `pige timer start|stop` CLI surface (the shared client supports it, but no command wiring is added in this spec).
- Cross-org switching, tags, billable toggles.
- Linux/Windows support (Raycast is macOS-only).

## Design

### 1. Repo layout & code sharing

The pige repo becomes an npm workspaces monorepo with a single workspace today (`packages/raycast/`). Pige's existing `src/` stays in place — the workspace root *is* the pige CLI. No `packages/core/` extraction in v1.

```
pige/
├── package.json              ← workspace root: declares "workspaces": ["packages/*"]
├── src/                      ← pige CLI (unchanged structure)
│   ├── solidtime/            ← imported by raycast via relative path
│   ├── config/               ← imported by raycast (keychain, schema, store)
│   └── …
├── packages/
│   └── raycast/
│       ├── package.json      ← Raycast extension manifest
│       ├── tsconfig.json     ← Raycast/React-flavoured
│       ├── CLAUDE.md         ← extension-specific notes + import contract
│       ├── src/
│       │   ├── pige.tsx      ← list-view command
│       │   ├── stop-timer.ts ← no-UI command
│       │   └── lib/
│       │       ├── solidtime.ts  ← wraps shared client + new write methods
│       │       ├── config.ts     ← loads pige's config.json + token from keychain
│       │       ├── colors.ts     ← pige palette → Raycast Color enum
│       │       └── errors.ts     ← API error → Raycast toast
│       └── assets/           ← Raycast icons (required by `ray`)
```

**Import contract — what `packages/raycast/` may pull from pige's `src/`:**

- ✅ `src/solidtime/types.ts`, `src/solidtime/client.ts`
- ✅ `src/config/schema.ts`, `src/config/store.ts`, `src/config/keychain.ts`
- ❌ Not allowed: `src/commands/*` (inquirer-based, incompatible with React), `src/render/*` (chalk/ANSI), `src/cli/*`, `src/cli.ts`, `src/domain/*` (pige-specific aggregation the extension doesn't need)

Enforced by code review, documented in `packages/raycast/CLAUDE.md`. If this ever becomes painful (e.g. we publish the Raycast extension separately), extract a `packages/core/` then — not now.

**Build:**
- Pige CLI: still `tsup` → `dist/cli.js`, unchanged.
- Raycast extension: `ray build` (esbuild under the hood; resolves pige's `.js`-suffixed TS imports cleanly).
- Root `package.json` scripts: `raycast:dev`, `raycast:build` delegate to the workspace.
- CI extends with `npm run build --workspace packages/raycast` so the extension stays compilable.

### 2. Commands & UX

Two Raycast commands:

**Command A: `Pige` (`mode: "view"`)** — list view, the main entry point.

```
┌─ Raycast list ─────────────────────────────────────┐
│  > Search clients…                                 │
├────────────────────────────────────────────────────┤
│  Current timer                                     │
│    ▶ Acme · 1h 23m            ⏎ Stop · ⌘R Refresh │   ← if running
│    ─ No timer running                              │   ← if idle
├────────────────────────────────────────────────────┤
│  Clients                                           │
│    ▣ Acme         (5 d/week)        ⏎ Switch       │   ← if a timer is running
│    ▒ Globex       (2 d/week)        ⏎ Switch       │
│    ◌ Happypal     (2.5 d/week)      ⏎ Start        │   ← if idle
└────────────────────────────────────────────────────┘
```

Sections:
1. `Current timer` — one item: either the running entry (project resolved to pige client label, elapsed time computed client-side from `start`), or an empty-state line.
2. `Clients` — one item per *pige client* (not raw Solidtime project). Alphabetical. Pige's palette colour shown as Raycast accessory.

**Resolution rules (clients-only worldview):**

- The running entry has a `project_id`. Resolve it back to a pige client by finding the client whose `solidtimeProjectIds[]` includes that id. Display as the client label.
- If no client matches (timer started from the Solidtime web UI on an unmapped project), display as `<Solidtime project name> · (unmapped)`.
- Starting a timer on a client uses the **first project in `client.solidtimeProjectIds[]`** as the `project_id`. The wizard's array order becomes the "default project for this client." Multi-project clients can't pick a non-default project from Raycast in v1 (out of scope).
- Solidtime projects not part of any pige client are hidden from the picker entirely.
- Clients with zero mapped projects (defensive — shouldn't happen via the wizard) are hidden.

**Action panel — primary action depends on state:**

- Timer running + user selects a client → `Switch to [Client]` (stops current, starts new; one user gesture, two API calls).
- No timer running + user selects a client → `Start Timer`.
- Current-timer item, when one is running → `Stop`.

Secondary actions on each client item: `Copy Project ID` (debug niceness).

**Refresh model:**

- Fetch on mount.
- Refetch after every successful action.
- ⌘R triggers manual refetch (Raycast convention).
- **No periodic polling.** The elapsed-time figure ticks client-side from the cached `start` without API calls.

**Error & empty states:**

- Missing/invalid token → toast: `Configure pige first — run \`pige config\` in a terminal.` Abort.
- API error → red toast with the message; list keeps the last-known state.
- No clients configured → empty-state item with the same `pige config` hint.

**Command B: `Stop Timer` (`mode: "no-view"`)** — designed for a global hotkey.

Flow:
1. Load token + org id + member id.
2. `GET /v1/users/me/time-entries/active`.
3. If running → `PUT` to set `end=now`. Toast: `Stopped: [Client] (1h 23m)`.
4. If 404 → toast: `No timer running.`
5. Errors → red toast with the message.

Worst-case latency: two API round trips (~200-500ms).

**Colour mapping** — `packages/raycast/src/lib/colors.ts`:

| pige | Raycast `Color` |
|---|---|
| `blue`   | `Blue`     |
| `green`  | `Green`    |
| `amber`  | `Orange`   |
| `pink`   | `Magenta`  |
| `cyan`   | `Blue` (or `PrimaryText` if a distinct cyan isn't available) |
| `purple` | `Purple`   |

Approximate but stable; gives visual continuity with pige's terminal output without trying to render truecolor in Raycast.

### 3. Solidtime write surface

The current `req<T>(path)` in `src/solidtime/client.ts` is GET-only. Extended to support writes:

```ts
type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

async function req<T>(path: string, opts?: { method?: Method; body?: unknown }): Promise<T> {
  // headers gain Content-Type: application/json when body is present
  // 5xx retry: ONLY for method === "GET". Writes never retry — a 5xx
  // could mean the request succeeded server-side, and a retry would
  // create a duplicate entry.
}
```

All existing call sites (`getMe`, `listOrganizations`, `listProjects`, `fetchTimeEntries`) keep working — `opts` is optional.

#### Confirmed endpoints (verified against `solidtime-io/solidtime` source)

| Method | Path | Notes |
|---|---|---|
| `GET` | `/v1/users/me/time-entries/active` | **Org-independent.** Returns 404 (`ModelNotFoundException`) when no timer is running. Our client catches 404 and returns `null`. |
| `POST` | `/v1/organizations/{orgId}/time-entries` | Starts a timer. Body shape below. |
| `PUT`  | `/v1/organizations/{orgId}/time-entries/{id}` | Updates an entry (stop = update with `end`). **PUT, not PATCH.** |

#### POST body (start)

```jsonc
{
  "member_id":  "<uuid>",                  // required — user's org-membership UUID
  "project_id": "<uuid>",                  // optional in schema; we always send it
  "start":      "2026-05-17T10:00:00Z",    // required, exact format Y-m-d\TH:i:s\Z (UTC)
  "billable":   true,                      // required
  "description": ""                        // optional, max 5000; always empty in v1
}
```
Omit `end`, `task_id`, `tags`.

#### PUT body (stop)

```jsonc
{ "end": "2026-05-17T11:23:45Z" }
```
All update fields are optional. We only send `end`. The id in the path is the time-entry id returned by `getRunningEntry`.

#### `member_id` lookup

POST requires `member_id` — the user's *org-membership* id, distinct from their global user id. Solidtime exposes it on `GET /v1/users/me/memberships` (which pige already calls); each membership row has its own `id`.

**Resolution:** extend pige's existing `AuthClient.listOrganizations` so it returns `{ id, organization: { id, name } }` per row instead of just `{ id, name }`. The config wizard already only reads `organization.{id,name}` — adding `id` (membership id) is additive, no wizard logic change. The Raycast extension reads memberships on launch, finds the one matching `config.solidtime.organizationId`, holds the resulting `memberId` in a module-level variable for the session.

No config migration. No persisted state change. If the call ever feels slow, cache `memberId` into `config.json` in a later iteration.

#### Active-entry 404 handling

```ts
async getRunningEntry(): Promise<TimeEntry | null> {
  try {
    return await req<TimeEntry>(`/v1/users/me/time-entries/active`);
  } catch (e) {
    if (isHttpError(e, 404)) return null;
    throw e;
  }
}
```

Pige's current transport throws `Error` with the status baked into the message. To support clean status-based branching, the transport is refactored to throw a structured `SolidtimeHttpError { status: number; body: string; path: string }`. Existing call sites that just rethrow are unaffected (subclass of `Error`). The single new helper `isHttpError(e, status)` is exported from `src/solidtime/client.ts`.

#### Retry table

| Method | 5xx retry? | Rationale |
|---|---|---|
| GET | yes (once, 500ms) | Idempotent; existing behaviour |
| POST | **no** | Non-idempotent; retry could create duplicates |
| PUT | **no** | Conservative; stop-twice is harmless but error surfacing is clearer |
| PATCH | no | Not used in v1 |
| DELETE | no | Not used in v1 |

#### Error → Raycast toast mapping (`packages/raycast/src/lib/errors.ts`)

| HTTP status | Toast |
|---|---|
| 401 / 403 | `Solidtime rejected the token. Re-run \`pige config\`.` |
| 404 (on stop) | `Timer already stopped or removed.` |
| 422 | The response body's validation message, truncated to 200 chars |
| 5xx | `Solidtime server error — please retry.` |
| network/timeout | `Can't reach Solidtime. Check your connection.` |

#### Token sanitisation

Pige's transport already strips the `Authorization` header from error messages (covered by an existing test on GETs). The structured `SolidtimeHttpError` preserves this — its `.body` and `.message` never contain the token. One new POST-shaped test in `tests/solidtime/client.test.ts` asserts this for write paths.

### 4. Workspace setup, runtime loading, testing, install

#### Root `package.json` additions

```jsonc
{
  "workspaces": ["packages/*"],
  "scripts": {
    "raycast:dev":   "npm run dev   --workspace packages/raycast",
    "raycast:build": "npm run build --workspace packages/raycast"
    // existing scripts unchanged
  }
}
```

#### `packages/raycast/package.json`

```jsonc
{
  "name": "pige-timer",
  "title": "Pige Timer",
  "description": "Start, stop, and switch Solidtime timers by pige client.",
  "icon": "icon.png",
  "commands": [
    { "name": "pige",       "title": "Pige",       "mode": "view"    },
    { "name": "stop-timer", "title": "Stop Timer", "mode": "no-view" }
  ],
  "dependencies": { "@raycast/api": "^1.x" },
  "scripts": { "dev": "ray develop", "build": "ray build", "lint": "ray lint" }
}
```

#### `biome.json`

`files.includes` gains `"!packages/raycast/.raycast"` (Raycast's build-output dir).

#### Runtime loading

`packages/raycast/src/lib/config.ts` exports two functions:

1. `loadPigeConfig()` — delegates to pige's `loadConfig()` from `src/config/store.js`. Reads `~/.config/pige/config.json` (or `$PIGE_DIR/config.json`).
2. `loadPigeToken()` — delegates to pige's `getToken()` from `src/config/keychain.js`. Walks env-var → keychain → 0600-file chain.

If either returns nothing, the extension shows a toast: `Configure pige first — run \`pige config\` in a terminal.` and aborts.

`memberId` is resolved on first use per extension launch via `listMemberships()`, matched against `config.solidtime.organizationId`, cached in a module-level variable.

#### Testing strategy

| Layer | Tested how |
|---|---|
| New write methods on `src/solidtime/client.ts` (POST/PUT, 5xx-no-retry, 404-as-null, token sanitisation) | Unit tests in `tests/solidtime/client.test.ts` against `fetch` mocks. Same pattern as existing read tests. |
| `packages/raycast/src/lib/*` (colour map, error→toast mapping, member-id resolution, client lookup from project_id) | Unit tests in `packages/raycast/tests/`. Vitest at the workspace root picks them up. |
| Raycast React command components (`pige.tsx`, `stop-timer.ts`) | **Not unit-tested.** Manual smoke-test via `npm run raycast:dev` + Raycast Import Extension. Components stay thin; all logic lives in `lib/`. |
| Real Solidtime account end-to-end | Manual smoke-test checklist in `packages/raycast/CLAUDE.md`: start/stop/switch flows, no-active-timer state, token error, network error, unmapped-project running entry. |

CI extends with one new step: `npm run build --workspace packages/raycast`.

#### Install flow (README update)

```bash
git clone …
cd pige
npm install                  # installs both workspaces
npm run setup                # builds CLI, links it, installs zsh completion (unchanged)
npm run raycast:dev          # runs `ray develop` against packages/raycast/
```

The last command prints "Importing extension..." in the terminal. The user opens Raycast and the `Pige` and `Stop Timer` commands appear. Quitting `ray develop` removes them.

For a "permanent" personal install: Raycast → Extensions → Import Extension → pick `packages/raycast/`. One-time GUI step Raycast requires; can't be scripted. Documented in README.

## Implementation order (sketch — full plan in the writing-plans output)

1. **Spike: verify endpoints** against the user's real Solidtime account using `curl` or `httpie`. Confirm request/response shapes match this spec; note any drift.
2. **Refactor pige transport** to throw `SolidtimeHttpError` and expose `isHttpError`. Tests for the new error class.
3. **Extend `listOrganizations`** to return membership ids. Wizard fixture mocks gain the new field.
4. **Add write methods** to `OrgClient` (`startEntry`, `stopEntry`) and `AuthClient` (`getRunningEntry`). Unit tests for each.
5. **Convert pige to workspaces.** Root `package.json` gains `workspaces: ["packages/*"]`. Verify all existing scripts and CI still pass.
6. **Scaffold `packages/raycast/`** — manifest, tsconfig, icon, CLAUDE.md.
7. **Build the lib layer** — `lib/config.ts`, `lib/colors.ts`, `lib/errors.ts`, `lib/solidtime.ts` (wraps pige's client with extension-specific niceties). Unit tests.
8. **Build the `stop-timer` command** (simpler, no UI). Manual smoke test.
9. **Build the `pige` list command.** Manual smoke test.
10. **Wire CI** to build the extension.
11. **README + CHANGELOG.**

## Risks

- **Endpoint drift.** The spec was verified against `solidtime-io/solidtime`'s HEAD on 2026-05-17. If Solidtime ships a breaking change to the time-entries POST/PUT contracts, the extension breaks. Mitigation: the spike (step 1) is repeatable, and the contract is encapsulated in `src/solidtime/client.ts` — any change is one PR.
- **Multiple active timers.** The active-entry endpoint logs a server-side warning but returns only the most recent. If the user somehow has two running, our "stop" stops the most recent one. Acceptable: this is Solidtime's own behaviour.
- **`ray` toolchain coupling.** Raycast's `ray` CLI is required to build the extension. Anyone cloning the repo who doesn't have Raycast installed sees a build failure for the workspace. Mitigation: document the prerequisite in README; CI installs `@raycast/api` via npm — `ray build` runs as a workspace dep, no global install required.
- **Implicit coupling** between Raycast extension and pige internals (the relative-path imports). Documented in `packages/raycast/CLAUDE.md`; if it bites, extract `packages/core/`.

## Out of scope (revisit later)

(See "Non-goals" above. Listed again here for searchability.)

- Raycast Store publication.
- `packages/core/` extraction for explicit import boundaries.
- Task-level picker.
- Description prompts.
- Recency-based ordering.
- "Today's totals" widget.
- Multi-org support.
- `pige timer start|stop` CLI surface.
- Bash/fish (Raycast is macOS-only).
- Caching `memberId` in config.json.
