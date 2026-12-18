# Start a match

A player opens a practice match against the bot with a chosen deck and seed, keeps the opening hand and reaches the Main phase of their first turn with a hand that is the same every time for that seed.

## Sub-features

- `start-open` opens `/practice` with the seed, the deck and the bot.
- `start-mulligan` shows the opening hand and the `Keep hand` choice.
- `start-main` reaches `Turn 1 · Your turn · Main` with the hand visible.

## How to get to it (user POV)

- Open `/play`, choose a deck and press Play (the link it builds is `/practice?seed=…&vs=bot&p1=<deck>`).
- Open `/practice?seed=1&vs=bot&first=p1&setup=auto&level=facil&p1=local-verify` directly (a local deck draft must exist in `localStorage`).

## Driving it with Playwright (`scripts/play/driver.ts`)

Preconditions:

- The app is healthy at `http://localhost:3110` (doctor exit 0).

- **Start.** Run `E2E_BASE_URL=http://localhost:3110 pnpm play --deck azir --seed 1 --steps "snapshot" --out out/verify/evidence/start`. The log starts with `start deck=azir seed=1`.
- **Hand.** Read `out/verify/evidence/start/snapshot.json`. `final.hand` lists six `Select …` labels starting with `Azir - Ascendant`, and `final.turn` is `1`.
- **Proof.** Open `out/verify/evidence/start/proof.png`: the table shows `Your turn · Main phase` and the hand.

## Gotchas

- A deck named in `?p1=` must be a legal `local-…` draft or a starter (`annie`, `garen`); the driver writes the draft into `localStorage` before navigating.
- The first start of a fresh browser profile may show `Start game` after `Keep hand`; the driver clicks it when present.
- Card art goes through `_next/image`; the driver stubs it with a 1×1 PNG so runs need no network, so screenshots show blank card faces.
