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
prints) and **has no official token art or print for the engine tokens below**. The official
Riftbound card gallery (`https://playriftbound.com/en-us/card-gallery/`) also lists no public
Sand Soldier print (SFD-T02) in its card data. No third-party or fan-made art is used, so the
table draws a `TokenPlaceholder` instead of a blank card; the preview keeps the name and type:

- Sand Soldier
- Tentacle
- Shadow Clone
- Ionian

## Token fallback art (#865)

For those printless tokens the table draws a token frame: the name, "Unit token" / "Gear
token", tags and Might (from the card itself) stay legible over the official art of the card
that creates the token, cropped as a backdrop with a game-frame border. The mapping lives in
`TOKEN_CREATOR_CARDS` (`src/lib/sim/cards/tokens.ts`):

- Sand Soldier -> `Azir - Emperor of the Sands`
- Tentacle -> `Illaoi - Prophet of the Great Kraken`
- Shadow Clone -> `Zed - From the Shadows`
- Ionian -> `Conflicted Conscript`

To re-check the source: run `pnpm cards:import` or query `GET /bulk/cards` and look for a
`Token` entry whose front-face name matches one of these tokens. If RiftHunt adds one,
`findTokenPrint` picks it up with no UI change; remove the name from `TOKENS_WITHOUT_PRINT` in
`src/lib/sim/cards/tokens.ts` (kept in sync by `tests/unit/cards/token-art.test.ts`).
