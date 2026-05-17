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
