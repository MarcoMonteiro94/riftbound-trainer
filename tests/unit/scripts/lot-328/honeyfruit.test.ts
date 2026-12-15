import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll, type Game } from "./helpers";

const honey = free("Honeyfruit");
const defs = defsOf(honey);

function activate(game: Game, gear: string, abilityId: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: gear as never,
    abilityId,
  });
}

describe("Honeyfruit: This enters exhausted. [Reaction] Exhaust: Add [rainbow]. [Level 6] Exhaust: Add [1][rainbow].", () => {
  it("is registered with the enter-exhausted replacement and both Reaction Add abilities", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Honeyfruit")).toBe(true);
    expect(CARD_SCRIPTS["Honeyfruit"]!.abilities).toMatchObject([
      {
        id: "enterExhausted",
        kind: "replacement",
        event: "enterBoard",
        filter: { self: true },
        mode: "as",
        replaceWith: [{ kind: "modifyEntry", exhausted: true }],
      },
      {
        id: "addRainbow",
        kind: "activated",
        keywords: [{ id: "reaction" }],
        cost: { exhaustSelf: true },
        effect: { kind: "add", power: ["A"] },
      },
      {
        id: "level6Add",
        kind: "activated",
        keywords: [{ id: "reaction" }],
        condition: { kind: "xp", whose: "you", compare: { op: "gte", value: 6 } },
        cost: { exhaustSelf: true },
        effect: { kind: "add", energy: 1, universal: 1 },
      },
    ]);
  });

  it("enters exhausted when played", () => {
    const game = makeGame({ p1: { hand: [honey.id] } }, defs);
    game.play(honey.id);
    resolveAll(game);
    const [gear] = namedIn(game, "p1", "base", honey.id);
    expect(game.state.cards[gear!]!.exhausted).toBe(true);
  });

  it("exhausts to add 1 universal Power", () => {
    const game = makeGame({ p1: { base: [honey.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", honey.id);
    activate(game, gear!, "addRainbow");
    expect(game.state.runePools.p1.universal).toBe(1);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.cards[gear!]!.exhausted).toBe(true);
  });

  it("the Level 6 ability adds 1 Energy and 1 universal Power only with 6+ XP", () => {
    const locked = makeGame({ p1: { base: [honey.id] } }, defs);
    const [lowered] = namedIn(locked, "p1", "base", honey.id);
    locked.edit((draft) => {
      draft.players.p1.xp = 5;
    });
    expect(rejectionOf(() => activate(locked, lowered!, "level6Add")).code).toBe(
      "condition_not_met",
    );

    const unlocked = makeGame({ p1: { base: [honey.id] } }, defs);
    const [ready] = namedIn(unlocked, "p1", "base", honey.id);
    unlocked.edit((draft) => {
      draft.players.p1.xp = 6;
    });
    activate(unlocked, ready!, "level6Add");
    expect(unlocked.state.runePools.p1.energy).toBe(1);
    expect(unlocked.state.runePools.p1.universal).toBe(1);
    expect(unlocked.state.cards[ready!]!.exhausted).toBe(true);
  });
});
