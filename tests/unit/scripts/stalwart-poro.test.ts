import { expect, it } from "vitest";
import { findCatalogCard } from "@/lib/sim/cards/catalog";
import { CARD_OVERRIDES, toCardDefinition } from "@/lib/sim/cards/to-card-definition";
import { keywordsOf } from "@/lib/sim/engine";
import { BASIC_RUNE_SCRIPTS } from "@/lib/sim/scripts/cards";
import { STALWART_PORO } from "@/lib/sim/scripts/cards/stalwart-poro";
import { scenario } from "./harness";

const emptyScripts = {};
const poro = toCardDefinition(findCatalogCard("Stalwart Poro")!, CARD_OVERRIDES, emptyScripts);
const rune = toCardDefinition(findCatalogCard("Fury Rune")!, CARD_OVERRIDES, emptyScripts);
const defs = { [poro.id]: poro, [rune.id]: rune };
const scripts = [...BASIC_RUNE_SCRIPTS, STALWART_PORO];
const exhaust = { ability: "exhaust" } as const;

it("pays 2 Energy to play Stalwart Poro to the Base with Shield", () => {
  const game = scenario({ p1: { hand: [poro.id], runes: [rune.id, rune.id] } }, defs, scripts);
  const payWith = game.state.players.p1.base.map((runeId) => ({ runeId, ...exhaust }));
  game.play(poro.id, { payWith });
  game.passBoth();
  game.expectZone("p1", "base", [rune.id, rune.id, poro.id]);
  const played = game.state.players.p1.base.at(-1)!;
  expect(keywordsOf(game.state, game.defs, played)).toContainEqual({ id: "shield", value: 1 });
});
