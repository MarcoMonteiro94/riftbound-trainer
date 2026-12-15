import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, hasKeyword, keywordValue } from "@/lib/sim/engine";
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
} from "./helpers";

const execution = free("Perfect Execution");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(execution, sergeant);
const providers = DEFAULT_RULES.effectProviders;

describe("Perfect Execution: Ready a unit and give it [Assault 3] this turn. [Flow] [3][fury].", () => {
  it("is registered with Flow and the ready plus Assault effect", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Perfect Execution")).toBe(true);
    expect(CARD_SCRIPTS["Perfect Execution"]!.keywords).toEqual([
      { id: "flow", value: { energy: 3, power: ["fury"] } },
    ]);
    expect(CARD_SCRIPTS["Perfect Execution"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
        { kind: "ready", target: { bound: "unit" } },
        { kind: "grantKeyword", keyword: "assault", value: 3, duration: "thisTurn" },
      ],
    });
  });

  it("readies a chosen unit (any side) and gives it Assault 3 this turn", () => {
    const game = makeGame(
      { p1: { hand: [execution.id], base: [sergeant.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const [ally] = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    game.edit((draft) => {
      draft.cards[enemy!]!.exhausted = true;
    });
    game.play(execution.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const options = game.state.pendingDecision!.options as readonly string[];
    expect([...options].sort()).toEqual([ally!, enemy!].sort());
    game.decide([enemy!]);
    resolveAll(game);
    expect(game.state.cards[enemy!]!.exhausted).toBe(false);
    expect(hasKeyword(game.state, game.defs, enemy!, "assault", providers)).toBe(true);
    expect(keywordValue(game.state, game.defs, enemy!, "assault", providers)).toBe(3);
  });

  it("cannot be played without a unit on the board", () => {
    const game = makeGame({ p1: { hand: [execution.id] } }, defs);
    expect(rejectionOf(() => game.play(execution.id)).code).toBe("no_legal_targets");
  });

  it("plays from the trash for its Flow cost, readies and is banished", () => {
    const game = makeGame({ p1: { hand: [execution.id], base: [sergeant.id] } }, defs);
    const [card] = namedIn(game, "p1", "hand", execution.id);
    const [ally] = namedIn(game, "p1", "base", sergeant.id);
    game.edit((draft) => {
      draft.cards[ally!]!.exhausted = true;
    });
    const inTrash = handToTrash(game, card!, "p1");
    game.edit((draft) => {
      draft.runePools.p1.energy = 3;
      draft.runePools.p1.power.fury = 1;
    });
    game.apply({ type: "playCard", seat: "p1", cardId: inTrash });
    settle(game);
    if (game.state.pendingDecision !== null) game.decide([ally!]);
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.fury ?? 0).toBe(0);
    expect(game.state.cards[ally!]!.exhausted).toBe(false);
    expect(namedIn(game, "p1", "banishment", execution.id)).toHaveLength(1);
  });
});
