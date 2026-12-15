import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, hashState, keywordsOf } from "@/lib/sim/engine";
import { findCatalogCard } from "@/lib/sim/cards/catalog";
import { CARD_OVERRIDES, toCardDefinition } from "@/lib/sim/cards/to-card-definition";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { LAST_STAND } from "@/lib/sim/scripts/cards/last-stand";
import { scenario } from "../harness";
import { defsOf, free, makeGame, namedIn, resolveAll, settle, type Game } from "./helpers";

const lastStand = free("Last Stand");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(lastStand, sergeant);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

describe("Last Stand: [Action]. Double a friendly unit's Might this turn. Give it [Temporary].", () => {
  it("is registered", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Last Stand")).toBe(true);
  });

  it("doubles its Might this turn and gives it Temporary", () => {
    const game = makeGame({ p1: { hand: [lastStand.id], base: [sergeant.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    game.play(lastStand.id);
    resolveAll(game);
    expect(mightOf(game, unit!)).toBe(8);
    expect(keywordsOf(game.state, game.defs, unit!, providers)).toContainEqual({
      id: "temporary",
    });
  });

  it("Temporary kills it at the start of its controller's next Beginning Phase", () => {
    const game = makeGame(
      {
        p1: {
          hand: [lastStand.id],
          base: [sergeant.id],
          mainDeck: Array<string>(4).fill(sergeant.id),
        },
        p2: { mainDeck: Array<string>(4).fill(sergeant.id) },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    game.play(lastStand.id);
    resolveAll(game);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    // The opponent's turn leaves it alone.
    expect(game.state.players.p1.base).toContain(unit);
    game.apply({ type: "endTurn", seat: "p2" });
    settle(game);
    resolveAll(game);
    expect(game.state.players.p1.base).not.toContain(unit);
    expect(namedIn(game, "p1", "trash", sergeant.id)).toHaveLength(1);
  });

  it("collects the granted Temporary trigger even when no definition has a printed trigger", () => {
    const unitDef = {
      ...toCardDefinition(findCatalogCard("Vanguard Sergeant")!, CARD_OVERRIDES, {}),
      energyCost: 0,
      powerCost: [],
    };
    const limitedDefs = defsOf(
      {
        ...toCardDefinition(findCatalogCard("Last Stand")!, CARD_OVERRIDES, {}),
        energyCost: 0,
        powerCost: [],
      },
      unitDef,
    );
    const game = scenario(
      {
        p1: {
          hand: ["last-stand"],
          base: [unitDef.id],
          mainDeck: Array<string>(4).fill(unitDef.id),
        },
        p2: { mainDeck: Array<string>(4).fill(unitDef.id) },
      },
      limitedDefs,
      [LAST_STAND],
    );
    const unit = game.state.players.p1.base[0]!;
    game.play("last-stand");
    game.passBoth();
    game.apply({ type: "endTurn", seat: "p1" });
    game.apply({ type: "endTurn", seat: "p2" });
    // The Beginning Step puts the Temporary trigger on the chain.
    expect(game.state.chain.items).toHaveLength(1);
    game.apply({ type: "passPriority", seat: "p1" });
    game.apply({ type: "passPriority", seat: "p2" });
    expect(game.state.players.p1.base).not.toContain(unit);
  });

  it("replays to the same state", () => {
    const run = () => {
      const game = makeGame({ p1: { hand: [lastStand.id], base: [sergeant.id] } }, defs);
      game.play(lastStand.id);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
