import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  opponentsTurn,
  rejectionOf,
  resolveAll,
} from "./helpers";

const malzahar = free("Malzahar - Fanatic");
const sergeant = free("Vanguard Sergeant");
const ballista = free("Iron Ballista");
const defs = defsOf(malzahar, sergeant, ballista);

function gameWith(cards: { base: string[] }) {
  return makeGame({ p1: { base: cards.base } }, defs);
}

describe("Malzahar - Fanatic: Kill a friendly unit or gear, [E]: [Action] — Add [A][A].", () => {
  it("is registered", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Malzahar - Fanatic")).toBe(true);
  });

  it("asks which friendly unit or gear to kill, pays [E] and adds two universal Power at once", () => {
    const game = gameWith({ base: [malzahar.id, sergeant.id, ballista.id] });
    const [malzaharId] = namedIn(game, "p1", "base", malzahar.id);
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    const [gear] = namedIn(game, "p1", "base", ballista.id);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: malzaharId!,
      abilityId: "killExhaustAddTwo",
    });
    expect([...optionsOf(game)].sort()).toEqual([malzaharId!, unit!, gear!].sort());
    answer(game, [gear!]);
    resolveAll(game);
    expect(game.state.cards[malzaharId!]!.exhausted).toBe(true);
    expect(namedIn(game, "p1", "base", ballista.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "trash", ballista.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", sergeant.id)).toEqual([unit]);
    expect(game.state.runePools.p1.universal).toBe(2);
    expect(game.state.chain.items).toEqual([]);
  });

  it("rejects choosing an object that is not friendly or not offered", () => {
    const game = makeGame(
      { p1: { base: [malzahar.id, sergeant.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const source = namedIn(game, "p1", "base", malzahar.id)[0]!;
    const enemy = namedIn(game, "p2", "base", sergeant.id)[0]!;
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: source,
      abilityId: "killExhaustAddTwo",
    });
    expect(rejectionOf(() => game.decide([enemy])).code).toBe("invalid_intent");
    expect(game.state.cards[source]!.exhausted).toBe(false);
    expect(game.state.runePools.p1.universal).toBe(0);
  });

  it("is an [Action] ability and cannot be activated on the opponent's turn", () => {
    const game = gameWith({ base: [malzahar.id, sergeant.id] });
    const source = namedIn(game, "p1", "base", malzahar.id)[0]!;
    opponentsTurn(game);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: source,
          abilityId: "killExhaustAddTwo",
        }),
      ).code,
    ).toBe("invalid_timing");
  });
});
