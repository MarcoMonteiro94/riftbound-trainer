import { expect, it } from "vitest";
import { findCatalogCard } from "@/lib/sim/cards/catalog";
import { TOKEN_DEFINITIONS } from "@/lib/sim/cards/tokens";
import { CARD_OVERRIDES, toCardDefinition } from "@/lib/sim/cards/to-card-definition";
import { hashState, legalIntents } from "@/lib/sim/engine";
import { BASIC_RUNE_SCRIPTS } from "@/lib/sim/scripts/cards";
import { DESERTS_CALL } from "@/lib/sim/scripts/cards/desert-s-call";
import { scenario } from "./harness";

/** Desert's Call (catalog): "[Repeat] [2]. Play a 2 Might Sand Soldier unit token." (820, #61) */
const call = toCardDefinition(findCatalogCard("Desert's Call")!, CARD_OVERRIDES, {});
const rune = toCardDefinition(findCatalogCard("Fury Rune")!, CARD_OVERRIDES, {});
const defs = { ...TOKEN_DEFINITIONS, [call.id]: call, [rune.id]: rune };
const scripts = [...BASIC_RUNE_SCRIPTS, DESERTS_CALL];

function play(pay: boolean) {
  const game = scenario({ p1: { hand: [call.id], runes: Array(4).fill(rune.id) } }, defs, scripts);
  // The spell's own cost: 2 Energy.
  const payWith = game.state.players.p1.base.slice(0, 2).map((runeId) => ({
    runeId,
    ability: "exhaust" as const,
  }));
  game.play(call.id, { payWith });
  const question = game.state.pendingDecision!;
  expect(question).toMatchObject({ kind: "yesNo", seat: "p1" });
  const offer = legalIntents(game.state, "p1", game.defs).find(
    (intent) => intent.type === "decide" && intent.answer === pay,
  );
  game.apply(offer!);
  game.passBoth();
  return game;
}

const sandSoldiers = (game: ReturnType<typeof play>) =>
  game.state.players.p1.base
    .map((id) => game.state.cards[id]!)
    .filter((card) => card.token === true && game.defs[card.defId]?.name === "Sand Soldier");

it("paid, plays two Sand Soldier tokens; unpaid, one", () => {
  expect(sandSoldiers(play(false))).toHaveLength(1);
  const paid = play(true);
  expect(sandSoldiers(paid)).toHaveLength(2);
  for (const token of sandSoldiers(paid))
    expect(paid.defs[token.defId]).toMatchObject({ might: 2 });
  // The Repeat costs [2] on top of the spell's [2]: four runes exhausted.
  const spent = paid.state.players.p1.base.filter(
    (id) => paid.state.cards[id]!.defId === rune.id && paid.state.cards[id]!.exhausted,
  );
  expect(spent).toHaveLength(4);
});

it("replays to the same state", () => {
  expect(hashState(play(true).state)).toBe(hashState(play(true).state));
});
