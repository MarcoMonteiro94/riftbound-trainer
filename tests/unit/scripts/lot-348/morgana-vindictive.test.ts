import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, hasKeyword, legalIntents } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  setPool,
} from "./helpers";

const providers = DEFAULT_RULES.effectProviders;
const morgana = free("Morgana - Vindictive");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(morgana, poro, sergeant);

describe("Morgana - Vindictive: [Ambush]. When you play me, deal damage to a unit equal to the damage marked on it.", () => {
  it("is registered with Ambush and the play trigger dealing marked damage", () => {
    expect(CARD_SCRIPTS["Morgana - Vindictive"]!.keywords).toEqual([{ id: "ambush" }]);
    expect(CARD_SCRIPTS["Morgana - Vindictive"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", bind: "unit" },
          { kind: "deal", amount: { damageOn: { bound: "unit" } } },
        ],
      },
    });
  });

  it("deals damage to a chosen unit equal to the damage already marked on it", () => {
    const game = makeGame(
      {
        p1: { hand: [morgana.id], base: [poro.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    const [ally] = namedIn(game, "p1", "base", poro.id);
    game.edit((draft) => {
      draft.cards[enemy!]!.damage = 1;
    });
    game.play(morgana.id);
    driveWith(game, (decision) => {
      if (decision.kind !== "chooseObjects") throw new Error(`Unexpected ${decision.kind}`);
      const options = decision.options as readonly string[];
      expect(options).toContain(enemy!);
      return [enemy!];
    });
    expect(game.state.cards[enemy!]!.damage).toBe(2);
    expect(game.state.cards[ally!]!.damage).toBe(0);
  });

  it("can choose Morgana herself when no other unit is on the board, marking 0 damage", () => {
    const game = makeGame({ p1: { hand: [morgana.id] } }, defs);
    game.play(morgana.id);
    resolveAll(game);
    const [played] = namedIn(game, "p1", "base", morgana.id);
    expect(game.state.cards[played!]!.damage).toBe(0);
  });

  it("has Ambush and may be played as a Reaction to a battlefield where its controller has units", () => {
    const game = makeGame(
      { p1: { hand: [morgana.id], base: [poro.id] }, p2: { base: [sergeant.id, poro.id] } },
      defs,
    );
    const [ally] = namedIn(game, "p1", "base", poro.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    const [other] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p2", [ally!, enemy!]);
    placeAt(game, 1, "p2", [other!]);
    const [card] = namedIn(game, "p1", "hand", morgana.id);
    expect(hasKeyword(game.state, game.defs, card!, "ambush", providers)).toBe(true);
    setPool(game, 0);
    const locations = legalIntents(game.state, "p1", game.defs)
      .filter(
        (intent): intent is Extract<typeof intent, { type: "playCard" }> =>
          intent.type === "playCard" && intent.cardId === card,
      )
      .map((intent) => intent.location);
    expect(locations).toContainEqual({ kind: "battlefield", id: game.state.battlefields[0]!.card });
    expect(locations).not.toContainEqual({
      kind: "battlefield",
      id: game.state.battlefields[1]!.card,
    });
  });
});
