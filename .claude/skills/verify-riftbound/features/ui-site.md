# UI site and route matrix

Covers the site shell outside the table: `/`, `/play`, `/cards`, `/decks`, `/decks/new`, `/decks/import`, `/cosmetics`, `/online`, `/login`, `/practice`, `/tutorial` and `/offline`, in guest state (and documents the logged-in recipe), at 1440×900, 390×844, 360×740 and 844×390 in dark and light. Measurements are deterministic DOM checks (`scrollWidth`/`clientWidth`, heading, accessible names, preview dialog geometry), not PNG reading.

## Sub-features

- **E2E matrix**: `tests/e2e/overlay-matrix-routes.spec.ts` — every route × viewport × theme with zero horizontal overflow, a visible main heading (phone hides the board H1 by design for `/practice`/`/tutorial`), accessible names on visible controls, and a `/cards` preview dialog audit.
- **Overlay helper**: the same `assertOverlay`/`auditOverlay`/online shapes (#1188) from `tests/e2e/support/overlay-matrix.ts` (`ONLINE_OVERLAY_SHAPES` includes 360×740 and dark/light); `/cards` preview checks topmost dialog, Close 44px, focus trap and Escape returning focus.
- **Online UI matrix (#1188)**: `tests/e2e/online/response-modal-992.spec.ts` (1440/390/360/844 × dark/light, `assertOverlay`), `decision-modal-1031.spec.ts` (4 viewports × dark/light, saved deck needs Postgres), `lobby-picker-1173.spec.ts` (inline `[data-testid="deck-picker"]`, 4 viewports × dark/light, #1173 regression) and `watch-matrix-1188.spec.ts` (`/online/watch/<code>`, 4 viewports × dark/light, no horizontal overflow). Recipes and gotchas are in `features/ui-overlays.md` and `verify-online`.
- **States and recipes** below cover loading/empty/error/disabled/hover/focus/aberto-fechado; the ones that need a database, auth session or production-like data remain manual/existing-spec coverage.

## How to get to it (user POV)

| Route           | States to visit                                                                                      | How                                                                                |
| --------------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `/`             | guest dark/light, 4 viewports; hero, CTAs, starter decks, featured cards, footer                     | open `/`; toggle theme; check no horizontal scroll                                 |
| `/play`         | guest; mode cards, deck setup, tutorial card                                                         | open `/play`; guest deck warnings/empty states                                     |
| `/cards`        | catalog, search/filters, `Show more`, no results, preview modal, `/cards/<slug>` detail and 404      | open `/cards`; search `Incinerate`; open **Preview Incinerate**; `/cards?q=zzzzqq` |
| `/decks`        | guest empty state, starter rows, saved deck unavailable notice, Play action                          | open `/decks`; with DB off expect the persistence notice (no-db project)           |
| `/decks/new`    | empty draft, disabled Save/Play until Legend, catalog filters, Art panel                             | open `/decks/new`; pick a Legend                                                   |
| `/decks/import` | empty preview, pasted list preview, unrecognized lines, disabled Save                                | open `/decks/import`; paste a list                                                 |
| `/cosmetics`    | guest notice, Free/Sign in, locked previews; logged-in Free/Premium recipe                           | open `/cosmetics`; for logged states see below                                     |
| `/online`       | hub guest, private room form, join/watch errors, lobby (ephemeral room + Leave)                      | open `/online`; open Private room; close/leave                                     |
| `/login`        | Sign in / Create account tabs, validation errors, disabled submit, password show/hide, Google button | open `/login`; submit invalid email/short password                                 |
| `/practice`     | pre-match mulligan, interactive/auto setup, board, overlays (see ui-overlays)                        | open `/practice?seed=1&vs=bot&setup=auto&first=p1`                                 |
| `/tutorial`     | mulligan, coach steps, Help; own h1/landmark `Tutorial` (#1069)                                      | open `/tutorial`                                                                   |
| `/offline`      | offline page copy and link                                                                           | open `/offline`                                                                    |

### Logged-in state recipe (guest vs account)

The E2E webServer starts the local mock Supabase (`tests/e2e/support/mock-supabase.ts`). In CI the `e2e` job also has Postgres migrated, so a real UI login works without touching production:

```bash
E2E_BASE_URL=http://localhost:3100 pnpm exec playwright test tests/e2e/login.spec.ts
# seed (mock GoTrue): player@riftbound.gg / correcthorse, premium@riftbound.gg / correcthorse
```

Drive the UI: `/login` → fill `[data-testid="login-email"]` and `[data-testid="login-password"]` → **Sign in to the archive** → shell shows `shell-account` (desktop) or `/login` shows `account-screen` (phone). Sign out with `shell-sign-out` (desktop) or `account-sign-out` (phone). Never use production credentials or create/save decks in production; use the mock server/local Postgres. `cosmetics-1019.spec.ts` covers logged Free/Premium states with the seeded profile. What remains hard/manual: OAuth Google consent (mocked in E2E) and production SSR timing issues tracked in #1062.

## Driving it with Playwright

```bash
E2E_BASE_URL=http://localhost:3110 pnpm exec playwright test tests/e2e/overlay-matrix-routes.spec.ts \
  --project=desktop
```

The spec sets all four viewports itself on the desktop project (one test per viewport, dark and light). For an ad-hoc manual pass use `.claude/skills/verify-riftbound/scripts/launch.sh` then open each route with a fresh context; theme is `html[data-theme="light"]` / `window.localStorage.setItem("riftbound.theme", "light")`. Evidence: Playwright JSON attachment `ui-site-<viewport>.json`, `cards-preview-<viewport>-<theme>.json`, plus optional screenshots attached by the spec.

Manual/visual checklist that stays outside the deterministic matrix: contrast (e.g. light CTA was P1-01 in audit #1039), loading CLS (#1035), visual hierarchy and spacing, hover/focus look (tokens check `design-tokens.test.ts` covers tokens), full `/tutorial` 18 steps, and live `/online/watch` (covered by `verify-online`).

## Gotchas

- **Local deck drift**: the practice recipe used to show `p1=local-verify` without seeding the draft; in a clean browser that returns `Unknown deck "local-verify"`. `startMatch` seeds `localStorage.riftbound.localDecks` with the `local-verify` deck before navigation. For manual runs omit `p1` (starter) or seed the draft; `pnpm play` does it for you.
- **Mock vs production**: never point the matrix at `https://riftbound.prizecard.app`; all data is local, the online fixture uses memory or local Postgres, and no deck/room data is created in production.
- **Online saved deck needs `DATABASE_URL`**: the Next server used by the online job needs `DATABASE_URL` (migrated Postgres) so the lobby lists the seeded saved deck; without it the lobby shows only starters and the saved-deck online tests (decision-modal-1031 saved deck, lobby-picker-1173 saved option) skip or stall. The CI online job provides Postgres + `pnpm db:migrate`; local runs can use a scratch database on the local Postgres (e.g. `postgresql://postgres:postgres@127.0.0.1:5433/<scratch>`).
- **Phone H1**: `/practice` and `/tutorial` hide the board title on phone by design; the matrix asserts the heading is attached and visible on desktop instead of treating hidden as a failure. `/tutorial` carries its own `Tutorial` heading and landmark label (#1069); `/practice` stays `Practice`.
- **No open matrix findings / `test.fixme`**: `/cards` preview scroll lock/inert (#1068), desktop 44px board targets and result dialog ARIA (#1036), light CTA contrast (#1067) and loading CLS (#1035) are fixed and covered; keep the matrix assertions active and do not weaken them. What stays manual/visual is listed in the paragraph above.
- **What is automated vs manual**: automated = horizontal overflow, heading presence, accessible names, preview dialog/topmost/close/focus; manual/visual = contrast, CLS, screenshots of every state, native phone safe areas and production auth latency.
