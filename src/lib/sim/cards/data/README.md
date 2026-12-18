# Card data

`catalog.json` is the versioned snapshot of the card catalog; `overrides.json` holds manual
adjustments. Both are described in [docs/CODEMAP.md](../../../../../docs/CODEMAP.md) and
[CLAUDE.md](../../../../../CLAUDE.md). Refresh `catalog.json` with `pnpm cards:import`
(`tools/import-rifthunt.ts`); tests never touch the network.

## Token art (#813)

RiftHunt (`https://api.rifthunt.com`) is the single source for cards **and** tokens, and the UI
must not mix in art from another source. Token prints are the catalog entries with
`supertype: "Token"` (from `GET /bulk/cards` and `GET /cards/search?q=lang:en&unique=prints`,
joined by `printing_id`); their `images.large` URL on `images.rifthunt.com` feeds the same
`CardImage` path as ordinary cards on the board and in the zoom/preview.

Checked on 2026-12-18: the source lists 29 `Token` printings (Recruit, Sprite, Gold, Mech, Bird,
Bomb, Scrap, Reflection, Baron Pit, Brush, Buff, Empowered, XP Tracker and their double-faced
prints) and **has no official token art or print for the engine tokens below**. No other source
is used for them, so the table keeps the text `TokenPlaceholder` (name, "Unit token" / "Gear
token", tags, Might) and the preview keeps the name and type:

- Sand Soldier
- Tentacle
- Shadow Clone
- Ionian

To re-check the source: run `pnpm cards:import` or query `GET /bulk/cards` and look for a
`Token` entry whose front-face name matches one of these tokens. If RiftHunt adds one,
`findTokenPrint` picks it up with no UI change; remove the name from `TOKENS_WITHOUT_PRINT` in
`src/lib/sim/cards/tokens.ts` (kept in sync by `tests/unit/cards/token-art.test.ts`).
