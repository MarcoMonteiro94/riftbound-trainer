import { describe, expect, it } from "vitest";
import type { CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  setPool,
  withBuff,
  type Game,
} from "./helpers";

const hook = free("Baited Hook");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(hook, poro, sergeant);

function stage(buff = 2, deck = [poro.id, sergeant.id, poro.id, poro.id, poro.id]) {
  const game = makeGame(
    {
      p1: { hand: [hook.id], base: [poro.id], mainDeck: deck },
      p2: { base: [poro.id] },
    },
    defs,
  );
  const [killed] = namedIn(game, "p1", "base", poro.id);
  setPool(game, 1, { order: 1 });
  game.play(hook.id);
  driveWith(game, () => true);
  const hookId = namedIn(game, "p1", "base", hook.id)[0]!;
  withBuff(game, killed!, buff);
  return { game, hookId, killed: killed! };
}

function activate(
  game: Game,
  hookId: CardInstanceId,
  pick: (options: readonly CardInstanceId[]) => readonly CardInstanceId[],
) {
  game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: hookId,
    abilityId: "killLookPlay",
  });
  let offered: readonly CardInstanceId[] = [];
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") {
      offered = decision.options as readonly CardInstanceId[];
      return [...pick(offered)];
    }
    if (decision.kind === "orderItems") return decision.options as string[];
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  return offered;
}

describe("Baited Hook: [1][order], [exhaust]: kill a friendly unit, look at top 5, play a unit up to 1 Might more, ignore its cost, recycle the rest.", () => {
  it("is registered with its cost, kill target and look/choose/play/recycle steps", () => {
    expect(CARD_SCRIPTS["Baited Hook"]!.abilities[0]).toMatchObject({
      id: "killLookPlay",
      kind: "activated",
      cost: { energy: 1, power: ["order"], exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit", controller: "friendly" }, bind: "killed" },
          { kind: "kill", target: { bound: "killed" } },
          { kind: "look", amount: 5, bind: "looked" },
          {
            kind: "chooseFromLooked",
            filter: {
              type: "unit",
              mightVsBound: { op: "lte", bound: { bound: "killed" }, offset: 1 },
            },
          },
          { kind: "banish" },
          { kind: "playCardFrom", from: "banishment", cost: { ignore: { all: true } } },
          { kind: "recycle", target: { bound: "looked" } },
        ],
      },
    });
  });

  it("remembers the killed unit's buffed Might (4), offers units up to 5, and plays one ignoring its cost", () => {
    const { game, hookId, killed } = stage(2, [poro.id, sergeant.id, poro.id, poro.id, poro.id]);
    const [poroInDeck] = namedIn(game, "p1", "mainDeck", poro.id);
    const [sergeantInDeck] = namedIn(game, "p1", "mainDeck", sergeant.id);
    const offered = activate(game, hookId, (options) => [
      options.find((id) => game.state.cards[id]?.defId === poro.id)!,
    ]);
    expect(offered).toContain(poroInDeck);
    expect(offered).toContain(sergeantInDeck);
    expect(game.state.cards[killed]).toBeUndefined();
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(1);
    expect(game.state.players.p1.base.some((id) => game.state.cards[id]?.defId === poro.id)).toBe(
      true,
    );
    expect(game.state.runePools.p1).toMatchObject({ energy: 0, power: { order: 0 } });
  });

  it("rejects a unit whose Might is more than 1 above the killed unit", () => {
    const { game, hookId } = stage(-1, [sergeant.id, poro.id, poro.id, poro.id, poro.id]);
    // Poro Might 2 - 1 = 1: allowed up to 2, so the Sergeant (5) is not offered.
    const [sergeantInDeck] = namedIn(game, "p1", "mainDeck", sergeant.id);
    const offered = activate(game, hookId, (options) => [
      options.find((id) => game.state.cards[id]?.defId === poro.id)!,
    ]);
    expect(offered).not.toContain(sergeantInDeck);
    expect(offered.length).toBeGreaterThan(0);
  });

  it("may banish nothing and then recycles all five looked cards", () => {
    const { game, hookId } = stage(2, [poro.id, sergeant.id, poro.id, poro.id, poro.id]);
    const offered = activate(game, hookId, () => []);
    expect(offered.length).toBeGreaterThan(0);
    expect(game.state.players.p1.mainDeck).toHaveLength(5);
    expect(game.state.players.p1.banishment).toHaveLength(0);
    expect(namedIn(game, "p1", "base", sergeant.id)).toHaveLength(0);
  });

  it("cannot be activated without a friendly unit to kill", () => {
    const game = makeGame({ p1: { hand: [hook.id] }, p2: { base: [poro.id] } }, defs);
    setPool(game, 1, { order: 1 });
    game.play(hook.id);
    driveWith(game, () => true);
    const hookId = namedIn(game, "p1", "base", hook.id)[0]!;
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: hookId,
          abilityId: "killLookPlay",
        }),
      ).code,
    ).toBe("no_legal_targets");
  });

  it("targets only friendly units", () => {
    const game = makeGame(
      { p1: { hand: [hook.id], base: [poro.id, poro.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const enemy = namedIn(game, "p2", "base", sergeant.id)[0]!;
    placeAt(game, 0, "p2", [enemy]);
    const friendly = namedIn(game, "p1", "base", poro.id);
    setPool(game, 1, { order: 1 });
    game.play(hook.id);
    driveWith(game, () => true);
    const hookId = namedIn(game, "p1", "base", hook.id)[0]!;
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: hookId,
      abilityId: "killLookPlay",
    });
    const decision = game.state.pendingDecision!;
    expect(decision).toMatchObject({ kind: "chooseObjects" });
    expect([...(decision.options as readonly string[])].sort()).toEqual([...friendly].sort());
    expect(decision.options).not.toContain(enemy);
  });
});
