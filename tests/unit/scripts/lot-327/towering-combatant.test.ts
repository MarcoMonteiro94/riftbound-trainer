import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, field, free, makeGame, namedIn, placeAt, type Game } from "./helpers";

const towering = free("Towering Combatant");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(towering, sergeant);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

describe("Towering Combatant: [Shield 2]. [Tank].", () => {
  it("is registered with Shield 2 and Tank", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Towering Combatant")).toBe(true);
    expect(CARD_SCRIPTS["Towering Combatant"]!.keywords).toEqual([
      { id: "shield", value: 2 },
      { id: "tank" },
    ]);
  });

  it("carries Shield 2 and Tank on the board, and has +2 Might while defending in Combat", () => {
    const game = makeGame({ p1: { base: [sergeant.id] }, p2: { base: [towering.id] } }, defs);
    const [attacker] = namedIn(game, "p1", "base", sergeant.id);
    const [defender] = namedIn(game, "p2", "base", towering.id);
    expect(keywordsOf(game.state, game.defs, defender!, providers)).toEqual([
      { id: "shield", value: 2 },
      { id: "tank" },
    ]);
    expect(mightOf(game, defender!)).toBe(3);
    placeAt(game, 0, "p2", [defender!]);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [attacker!],
      destination: { kind: "battlefield", id: field(game, 0).card },
    });
    expect(game.state.showdown).not.toBeNull();
    expect(mightOf(game, defender!)).toBe(5);
  });
});
