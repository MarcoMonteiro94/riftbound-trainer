import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, mightOf, namedIn, rejectionOf, resolveAll } from "./helpers";

const grip = free("Deathgrip");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const angel = free("Guardian Angel");
const defs = defsOf(grip, poro, sergeant, gust, angel);

describe("Deathgrip: Kill a friendly unit to give +Might equal to its Might to another friendly unit this turn. Draw 1.", () => {
  it("is registered with the kill, Might transfer and draw", () => {
    expect(CARD_SCRIPTS["Deathgrip"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", bind: "killed" },
        { kind: "choose", bind: "other" },
        { kind: "kill", target: { bound: "killed" } },
        {
          kind: "ifYouDid",
          then: {
            kind: "giveMight",
            amount: { mightOf: { bound: "killed" } },
            duration: "thisTurn",
          },
        },
        { kind: "draw", amount: 1 },
      ],
    });
  });

  it("kills the chosen friendly unit, transfers its Might and draws 1", () => {
    const game = makeGame(
      {
        p1: {
          hand: [grip.id],
          base: [poro.id, sergeant.id],
          mainDeck: [gust.id, gust.id],
        },
      },
      defs,
    );
    const [killed] = namedIn(game, "p1", "base", poro.id);
    const [other] = namedIn(game, "p1", "base", sergeant.id);
    game.edit((draft) => {
      draft.cards[killed!]!.counters = { buff: 1 };
    });
    game.play(grip.id);
    game.decide([killed!]);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(1);
    expect(mightOf(game, other!)).toBe(7);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });

  it("does not give the Might when the kill is replaced (Guardian Angel saves it)", () => {
    const game = makeGame(
      {
        p1: {
          hand: [grip.id],
          base: [poro.id, sergeant.id, angel.id],
          mainDeck: [gust.id, gust.id],
        },
      },
      defs,
    );
    const [gear] = namedIn(game, "p1", "base", angel.id);
    const [equipped] = namedIn(game, "p1", "base", poro.id);
    const [other] = namedIn(game, "p1", "base", sergeant.id);
    game.edit((draft) => {
      draft.runePools.p1.power.calm = 1;
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: gear!,
      abilityId: "kw:equip:0",
    });
    if (game.state.pendingDecision !== null) game.decide([equipped!]);
    resolveAll(game);
    expect(game.state.cards[gear!]!.attachedTo).toBe(equipped);
    const before = mightOf(game, other!);
    game.play(grip.id);
    game.decide([equipped!]);
    resolveAll(game);
    // 359.3.e.14.b: the kill did not happen, so the linked "give" does not either.
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", angel.id)).toHaveLength(1);
    expect(mightOf(game, other!)).toBe(before);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });

  it("rejects without another friendly unit to receive the Might", () => {
    const alone = makeGame({ p1: { hand: [grip.id], base: [poro.id] } }, defs);
    expect(rejectionOf(() => alone.play(grip.id)).code).toBe("no_legal_targets");

    const none = makeGame({ p1: { hand: [grip.id] } }, defs);
    expect(rejectionOf(() => none.play(grip.id)).code).toBe("no_legal_targets");
  });
});
