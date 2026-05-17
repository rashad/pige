# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **Raycast extension** (`packages/raycast/`): start, stop, and switch Solidtime timers by pige client without leaving the keyboard. Requires Raycast (macOS only).
- **Solidtime write API**: pige's client now supports `getRunningEntry`, `startEntry`, and `stopEntry`. Reads still retry once on 5xx; writes never retry (avoid duplicate entries).
- **Live timer subtitle**: the `Pige` command's subtitle in Raycast's launcher reflects the current state (`Running: [Client] · Nh Nm` or `Idle`), refreshed in the background every minute.
- **Weekly progress per client**: each client row in the Raycast extension now shows current-week days vs. target (`X.X / Y.Y d`).

### Changed

- Pige is now an npm workspaces monorepo (root + `packages/raycast/`). Existing CLI usage and install flow are unchanged; `npm install` continues to install everything.
- `AuthClient.listOrganizations` renamed to `listMemberships` and now returns the membership id alongside the org. Internal refactor; no user-visible change.
- Solidtime transport now throws `SolidtimeHttpError { status, body, path }` instead of a plain `Error`. Existing callers that just rethrow are unaffected.
- **Consolidated to one Raycast command**: the standalone `Toggle Timer` command was removed; stop/start/switch actions live inside the single `Pige` list view alongside weekly progress.

## [0.4.1] — 2026-05-17

### Added

- `npm run setup` — builds, links, and installs zsh completion in one step (for first-time installs).
- `npm run reload` — rebuilds and re-links after local changes.
- `npm run verify` — runs the full CI gate (`check → typecheck → test → build`) in one command.

### Fixed

- Excluded `.claude` directory from Biome checks so `npm run verify` passes cleanly on cloned repos.

## [0.4.0] — 2026-05-17

### Added

- **Shell completion**: `pige completion zsh` emits a zsh completion script covering all subcommands and flags. `pige completion install` writes `~/.zfunc/_pige` and patches `~/.zshrc` automatically — no manual redirect needed.
- **Running timer in `pige today` and `pige week`**: when a Solidtime timer is active, its elapsed time is included in the displayed totals and the day is marked with `…`. Use `--fresh` for an up-to-the-second figure.
- **Per-client target editing in `pige config`**: existing clients now show a days-per-week prompt (pre-populated with the current value) so targets can be updated without re-adding clients.

### Changed

- **Weekday-based targets**: `targetDaysPerWeek` now counts all weekdays in the period — weekends excluded, public holidays included. A 5-day/week client in May 2026 has a target of 21 days, not 17. The calendar HUD reflects the same count.
- **Monthly summary**: removed the `%` column from `pige cal`'s "This month" section.

## [0.3.0] — 2026-05-13

### Added

- `pige help`, `pige --help`, and `pige -h` print a usage block listing commands, flags, and environment variables (English only — help text is not localised).
- `CLAUDE.md` onboarding guide at the repo root, capturing layer rules, conventions, gotchas, and the release flow.

## [0.2.0] — 2026-05-13

### Added

- GitHub Actions CI: typecheck + lint + tests + build on every push to `main` and on PRs.
- Dependabot config: weekly npm updates (grouped by prod/dev) + monthly GitHub Actions updates.
- Biome (lint + format + import organisation), with `lint`, `format`, `check`, `check:fix` npm scripts.
- New `unit.day` i18n key — day suffix is now translated (`j` in French, `d` in English).
- Solidtime client transport now retries once on 5xx (with 500ms backoff); never retries 4xx.
- Tests for `cli/entrySource.ts` covering cache hit, stale refetch, offline fallback, and `--fresh` bypass.
- `package.json` metadata: `repository`, `homepage`, `bugs`, `author`, `keywords`, `files`, plus a `prepare` script so `git clone && npm install` produces a runnable binary.
- `SECURITY.md` with a private vulnerability-reporting channel.

### Changed

- **Breaking (internal API).** `createSolidtimeClient` split into `createAuthClient` (no org id) and `createOrgClient` (org-scoped). Callers updated; the wizard no longer needs a `"PLACEHOLDER"` org id when bootstrapping.
- `pige sync` now fetches the same `[-60d, +30d]` window as the entrySource expects, so a subsequent `pige cal` / `pige today` actually hits the cache instead of refetching.
- Replaced `keytar` (archived since 2022) with `@napi-rs/keyring` (actively maintained, pure-Rust, prebuilt binaries, no `node-gyp`). Same OS-level keychain entry — no token migration needed.
- Config wizard throws typed errors instead of calling `process.exit(1)`; the top-level catch in `cli.ts` handles exit code and the `❌` prefix consistently.
- Consolidated `errors.tokenAbsent` / `errors.tokenAbsentPrefixed` into a single key; the call-site that prints adds the prefix inline.

### Fixed

- Day-unit suffix (`j`) no longer leaks into English output; uses `t("unit.day")` everywhere.

## [0.1.0] — 2026-05-13

### Added

- Initial release. Terminal CLI on top of [Solidtime](https://solidtime.io).
- **Commands**: interactive menu (`pige`), `today`, `week`, `cal`, `sync`, `status`, `config`. Direct subcommands accept `--fresh` to bypass cache, `--month=YYYY-MM` on `cal`, `--week=N --year=YYYY` on `week`.
- **Interactive menu** with single-letter hotkeys (`t`/`w`/`c`/`s`/`g`/`i`/`q`).
- **Monthly heatmap calendar** with truecolor cells (Catppuccin-inspired pastels), French public holidays via `date-holidays`, and weekly/monthly client breakdowns.
- **Bilingual UI** — English (default for new installs) and French. Stored in `config.locale`; auto-detected from `$LANG` at first run; switchable via the wizard.
- **Token storage** in macOS Keychain (service `pige`), with env var and 0600-file fallbacks. Override via `PIGE_SOLIDTIME_TOKEN`.
- **Cache**: 5-minute TTL on a 90-day rolling window at `~/.config/pige/cache.json`. Override the config directory via `PIGE_DIR`.
- **Conversion rule**: hours → days linearly, configurable `hoursPerDay` (default 7).
- **Configuration wizard** that pre-populates from existing config — pressing Enter through every prompt keeps the current setup.
- MIT licensed.

[Unreleased]: https://github.com/rashad/pige/compare/v0.4.1...HEAD
[0.4.1]: https://github.com/rashad/pige/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/rashad/pige/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/rashad/pige/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/rashad/pige/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/rashad/pige/releases/tag/v0.1.0
