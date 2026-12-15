import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import { hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  baseOf,
  defsOf,
  free,
  makeGame,
  opponentsTurn,
  optionsOf,
  trashOf,
  rejectionOf,
  resolveAll,
  toBattlefield,
  type Game,
} from "./helpers";

const highlander = free("Highlander");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const killDef: CardDefinition = {
  id: "execute",
  name: "execute",
  type: "spell",
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
};
const KILL_SCRIPT = {
  name: "execute",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      { kind: "kill", target: { bound: "unit" } },
    ],
  },
};

const defs = defsOf(highlander, sergeant, poro, killDef);

function make(extra: Partial<Parameters<typeof makeGame>[0]> = {}) {
  return makeGame(
    {
      p1: { hand: [highlander.id, killDef.id, killDef.id], base: [sergeant.id], ...extra.p1 },
      p2: { base: [poro.id], ...extra.p2 },
    },
    defs,
    [KILL_SCRIPT],
  );
}

function kill(game: Game, target: string) {
  game.play(killDef.id);
  if (game.state.pendingDecision) game.decide([target]);
  resolveAll(game);
}

describe("Highlander: [Reaction]. Choose a friendly unit. The next time it dies this turn, recall it exhausted instead.", () => {
  it("is registered and keeps its printed [Reaction] timing", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Highlander")).toBe(true);
    expect(highlander.keywords).toEqual([{ id: "reaction" }]);
  });

  it("rejects the play with no friendly unit, even with an enemy unit on the board", () => {
    const game = makeGame({ p1: { hand: [highlander.id] }, p2: { base: [sergeant.id] } }, defs, [
      KILL_SCRIPT,
    ]);
    expect(rejectionOf(() => game.play(highlander.id)).code).toBe("no_legal_targets");
  });

  it("offers only friendly units as the target", () => {
    const game = makeGame(
      { p1: { hand: [highlander.id], base: [sergeant.id, poro.id] }, p2: { base: [poro.id] } },
      defs,
      [KILL_SCRIPT],
    );
    const friendly = [...baseOf(game, "p1")];
    game.play(highlander.id);
    expect([...optionsOf(game)].sort()).toEqual([...friendly].sort());
  });

  it("recalls the chosen unit exhausted instead of dying, then ends", () => {
    const game = make({
      p1: { hand: [highlander.id, killDef.id, killDef.id], base: [sergeant.id] },
    });
    const unit = baseOf(game, "p1")[0]!;
    toBattlefield(game, unit);
    game.play(highlander.id);
    resolveAll(game);
    expect(game.state.replacements).toHaveLength(1);

    kill(game, unit);
    expect(game.state.cards[unit]).toBeDefined();
    expect(game.state.cards[unit]).toMatchObject({ exhausted: true });
    const recalled = baseOf(game, "p1").find((id) => game.state.cards[id]!.defId === sergeant.id)!;
    expect(recalled).toBe(unit);
    expect(game.state.battlefields[0]!.units).toEqual([]);
    expect(game.state.replacements).toHaveLength(0);

    kill(game, recalled);
    expect(game.state.cards[recalled]).toBeUndefined();
    expect(trashOf(game, "p1").map((id) => game.state.cards[id]!.defId)).toContain(sergeant.id);
  });

  it("expires at the end of the turn: a later death is a normal death", () => {
    const game = make({
      p1: {
        hand: [highlander.id, killDef.id],
        base: [sergeant.id],
        mainDeck: Array<string>(5).fill(sergeant.id),
      },
      p2: { base: [], mainDeck: Array<string>(5).fill(poro.id) },
    });
    const unit = baseOf(game, "p1")[0]!;
    game.play(highlander.id);
    resolveAll(game);
    game.apply({ type: "endTurn", seat: "p1" });
    game.apply({ type: "endTurn", seat: "p2" });
    kill(game, unit);
    expect(baseOf(game, "p1").map((id) => game.state.cards[id]!.defId)).not.toContain(sergeant.id);
    expect(trashOf(game, "p1").map((id) => game.state.cards[id]!.defId)).toContain(sergeant.id);
  });

  it("is a [Reaction]: it can be played in the opponent's turn", () => {
    const game = make();
    opponentsTurn(game);
    game.play(highlander.id);
    resolveAll(game);
    expect(game.state.replacements).toHaveLength(1);
  });

  it("replays to the same state", () => {
    const run = () => {
      const game = make({
        p1: { hand: [highlander.id, killDef.id], base: [sergeant.id] },
      });
      const unit = baseOf(game, "p1")[0]!;
      game.play(highlander.id);
      resolveAll(game);
      kill(game, unit);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
