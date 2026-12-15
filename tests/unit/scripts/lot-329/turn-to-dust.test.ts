import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  rejectionOf,
  settle,
  type Game,
} from "./helpers";

const dust = free("Turn to Dust");
const gear = free("Seal of Focus");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(dust, gear, sergeant, gust);
const providers = DEFAULT_RULES.effectProviders;

function cast(game: Game, target: string) {
  game.play(dust.id);
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") return [target];
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}

describe("Turn to Dust: Give a gear [Temporary].", () => {
  it("is registered with the gear choice and Temporary grant", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Turn to Dust")).toBe(true);
    expect(CARD_SCRIPTS["Turn to Dust"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "gear" }, count: { exact: 1 }, bind: "gear" },
        { kind: "grantKeyword", target: { bound: "gear" }, keyword: "temporary" },
      ],
    });
  });

  it("gives a chosen gear Temporary, which kills it at the controller's next Beginning Phase", () => {
    const game = makeGame(
      {
        p1: {
          hand: [dust.id],
          base: [gear.id, gear.id, sergeant.id],
          mainDeck: Array<string>(4).fill(gust.id),
        },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    const [gearA, gearB] = namedIn(game, "p1", "base", gear.id);
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    let offered: readonly string[] = [];
    game.play(dust.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        offered = decision.options as readonly string[];
        return [gearA!];
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect([...offered].sort()).toEqual([gearA!, gearB!].sort());
    expect(offered).not.toContain(unit);
    expect(keywordsOf(game.state, game.defs, gearA!, providers)).toContainEqual({
      id: "temporary",
    });
    expect(keywordsOf(game.state, game.defs, gearB!, providers)).not.toContainEqual({
      id: "temporary",
    });
    expect(keywordsOf(game.state, game.defs, unit!, providers)).not.toContainEqual({
      id: "temporary",
    });
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    expect(game.state.players.p1.base).toContain(gearA);
    game.apply({ type: "endTurn", seat: "p2" });
    driveWith(game, (decision) => {
      if (decision.kind === "orderItems") return decision.options as string[];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "trash", gear.id)).toHaveLength(1);
    expect(game.state.players.p1.base).toContain(gearB);
    expect(game.state.players.p1.base).toContain(unit);
  });

  it("can give an enemy gear Temporary", () => {
    const game = makeGame({ p1: { hand: [dust.id] }, p2: { base: [gear.id] } }, defs);
    const [enemyGear] = namedIn(game, "p2", "base", gear.id);
    cast(game, enemyGear!);
    expect(keywordsOf(game.state, game.defs, enemyGear!, providers)).toContainEqual({
      id: "temporary",
    });
  });

  it("cannot be played without a gear", () => {
    const noGear = makeGame({ p1: { hand: [dust.id], base: [sergeant.id] } }, defs);
    expect(rejectionOf(() => noGear.play(dust.id)).code).toBe("no_legal_targets");

    const onlyEnemyUnit = makeGame({ p1: { hand: [dust.id] }, p2: { base: [sergeant.id] } }, defs);
    expect(rejectionOf(() => onlyEnemyUnit.play(dust.id)).code).toBe("no_legal_targets");
  });
});
