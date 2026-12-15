import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  handToTrash,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const spell = free("Onslaught");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(spell, sergeant);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

describe("Onslaught: Give a unit +6 Might this turn. [Flow] [4].", () => {
  it("is registered with Flow and the +6 Might effect", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Onslaught")).toBe(true);
    expect(CARD_SCRIPTS["Onslaught"]!.keywords).toEqual([{ id: "flow", value: { energy: 4 } }]);
    expect(CARD_SCRIPTS["Onslaught"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
        { kind: "giveMight", target: { bound: "unit" }, amount: 6, duration: "thisTurn" },
      ],
    });
  });

  it("gives a chosen unit (any side) +6 Might this turn", () => {
    const game = makeGame(
      { p1: { hand: [spell.id], base: [sergeant.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const [ally] = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    game.play(spell.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const options = game.state.pendingDecision!.options as readonly string[];
    expect([...options].sort()).toEqual([ally!, enemy!].sort());
    game.decide([enemy!]);
    resolveAll(game);
    expect(mightOf(game, enemy!)).toBe(10);
    expect(mightOf(game, ally!)).toBe(4);
  });

  it("cannot be played without a unit on the board", () => {
    const game = makeGame({ p1: { hand: [spell.id] } }, defs);
    expect(rejectionOf(() => game.play(spell.id)).code).toBe("no_legal_targets");
  });

  it("plays from the trash for its Flow cost and is banished as it leaves the chain", () => {
    const game = makeGame({ p1: { hand: [spell.id], base: [sergeant.id] } }, defs);
    const [card] = namedIn(game, "p1", "hand", spell.id);
    const [ally] = namedIn(game, "p1", "base", sergeant.id);
    const inTrash = handToTrash(game, card!, "p1");
    game.edit((draft) => {
      draft.runePools.p1.energy = 4;
    });
    game.apply({ type: "playCard", seat: "p1", cardId: inTrash });
    settle(game);
    if (game.state.pendingDecision !== null) game.decide([ally!]);
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(mightOf(game, ally!)).toBe(10);
    expect(namedIn(game, "p1", "banishment", spell.id)).toHaveLength(1);
  });
});
