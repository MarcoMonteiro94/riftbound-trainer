import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, hasKeyword } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  makeGame,
  mightOf,
  namedIn,
  probeSpell,
  resolveAll,
  type Game,
} from "./helpers";

const newt = free("Wily Newtfish");
const poro = free("Daring Poro");
const gainXp = probeSpell("gain-xp", "Gain XP", { kind: "gainXp", amount: 1 });
const defs = defsOf(newt, poro, gainXp.def);
const providers = DEFAULT_RULES.effectProviders;
const hasGanking = (game: Game, id: string) =>
  hasKeyword(game.state, game.defs, id as never, "ganking", providers);

describe("Wily Newtfish: If you've gained XP this turn, I have +1 Might and [Ganking].", () => {
  it("is registered with the XP-gained turn-counter condition", () => {
    expect(CARD_SCRIPTS["Wily Newtfish"]!.abilities[0]).toMatchObject({
      kind: "passive",
      condition: {
        kind: "turnCounter",
        event: "xpGained",
        whose: "you",
        compare: { op: "gte", value: 1 },
      },
    });
  });

  it("has no bonus before gaining XP and gains both after gaining 1 XP", () => {
    const game = makeGame({ p1: { base: [newt.id], hand: [gainXp.def.id] } }, defs, [
      gainXp.script,
    ]);
    const [id] = namedIn(game, "p1", "base", newt.id);
    expect(mightOf(game, id!)).toBe(4);
    expect(hasGanking(game, id!)).toBe(false);
    game.play(gainXp.def.id);
    resolveAll(game);
    expect(mightOf(game, id!)).toBe(5);
    expect(hasGanking(game, id!)).toBe(true);
  });
});
