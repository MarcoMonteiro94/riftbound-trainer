import { describe, expect, it } from "vitest";
import type { CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, driveWith, dummy, free, makeGame, namedIn, resolveAll, spellDef } from "./helpers";

const helm = free("Vanguard Helm");
const unit = dummy("vanguard-unit", 2);
const ally = dummy("vanguard-ally", 2);
const enemy = dummy("vanguard-enemy", 2);
const killSpell = spellDef("kill-one", "Kill One");
const killScript = {
  name: "Kill One",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" },
      { kind: "kill", target: { bound: "target" } },
    ],
  },
};
const defs = defsOf(helm, unit, ally, enemy, killSpell);

const kill = (game: ReturnType<typeof makeGame>, target: CardInstanceId) => {
  game.play(killSpell.id);
  expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
  game.decide([target]);
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") {
      const options = decision.options as readonly CardInstanceId[];
      if (options.includes(target)) return [target];
      return [options[0]!];
    }
    if (decision.kind === "yesNo") return true;
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
};

describe("Vanguard Helm: When a buffed friendly unit dies, buff another friendly unit.", () => {
  it("is registered with the unitKilled trigger filtered to buffed friendly units", () => {
    expect(CARD_SCRIPTS["Vanguard Helm"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "unitKilled",
        filter: { type: "unit", controller: "friendly", buffed: true },
      },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "buff", target: { bound: "unit" } },
        ],
      },
    });
  });

  it("buffs another friendly unit when a buffed friendly unit dies", () => {
    const game = makeGame(
      {
        p1: { hand: [killSpell.id], base: [helm.id, unit.id, ally.id] },
      },
      defs,
      [killScript],
    );
    const [buffed] = namedIn(game, "p1", "base", unit.id);
    const [survivor] = namedIn(game, "p1", "base", ally.id);
    game.edit((draft) => {
      draft.cards[buffed!]!.counters = { buff: 1 };
    });

    kill(game, buffed!);
    expect(namedIn(game, "p1", "trash", unit.id)).toHaveLength(1);
    expect(game.state.cards[survivor!]!.counters?.buff).toBe(1);
  });

  it("does nothing when the dying friendly unit was not buffed", () => {
    const game = makeGame(
      {
        p1: { hand: [killSpell.id], base: [helm.id, unit.id, ally.id] },
      },
      defs,
      [killScript],
    );
    const [plain] = namedIn(game, "p1", "base", unit.id);
    const [survivor] = namedIn(game, "p1", "base", ally.id);
    kill(game, plain!);
    expect(namedIn(game, "p1", "trash", unit.id)).toHaveLength(1);
    expect(game.state.cards[survivor!]!.counters?.buff).toBeUndefined();
  });

  it("ignores a buffed enemy unit and handles no other friendly unit", () => {
    const enemyGame = makeGame(
      {
        p1: { hand: [killSpell.id], base: [helm.id, ally.id] },
        p2: { base: [enemy.id] },
      },
      defs,
      [killScript],
    );
    const [enemyId] = namedIn(enemyGame, "p2", "base", enemy.id);
    const [allyId] = namedIn(enemyGame, "p1", "base", ally.id);
    enemyGame.edit((draft) => {
      draft.cards[enemyId!]!.counters = { buff: 1 };
    });
    kill(enemyGame, enemyId!);
    expect(enemyGame.state.cards[allyId!]!.counters?.buff).toBeUndefined();

    const lonely = makeGame(
      {
        p1: { hand: [killSpell.id], base: [helm.id, unit.id] },
      },
      defs,
      [killScript],
    );
    const [only] = namedIn(lonely, "p1", "base", unit.id);
    lonely.edit((draft) => {
      draft.cards[only!]!.counters = { buff: 1 };
    });
    lonely.play(killSpell.id);
    if (lonely.state.pendingDecision !== null) lonely.decide([only!]);
    resolveAll(lonely);
    expect(namedIn(lonely, "p1", "trash", unit.id)).toHaveLength(1);
    expect(namedIn(lonely, "p1", "base", helm.id)).toHaveLength(1);
  });
});
