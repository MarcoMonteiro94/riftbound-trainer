import { describe, expect, it } from "vitest";
import { HIDDEN_DEF_ID, projectState, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, type Game } from "./helpers";

const guards = free("Guards!");
const defs = defsOf(guards);

function drive(game: Game, pay: boolean) {
  for (let guard = 0; guard < 40; guard++) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "yesNo") game.decide(pay);
      else if (decision.kind === "chooseObjects") {
        game.decide((decision.options as readonly CardInstanceId[]).slice(0, 1));
      } else throw new Error(`Unexpected decision ${decision.kind}`);
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    return;
  }
  throw new Error("The chain did not settle");
}

describe("Guards!: [Hidden]. Play a 2 Might Sand Soldier token. You may pay [order] to ready it.", () => {
  it("is registered with Hidden and the token play followed by the optional pay-to-ready", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Guards!")).toBe(true);
    expect(CARD_SCRIPTS["Guards!"]!.keywords).toEqual([{ id: "hidden" }]);
    expect(CARD_SCRIPTS["Guards!"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "playToken", token: "Sand Soldier", count: 1, bind: "token" },
        { kind: "payToDo", cost: { power: ["order"] }, step: { kind: "ready" } },
      ],
    });
  });

  it("resolves the token play and the optional pay-to-ready in one chain item (388.1)", () => {
    const game = makeGame({ p1: { hand: [guards.id] } }, defs);
    game.edit((draft) => {
      draft.runePools.p1.power.order = 1;
    });
    game.play(guards.id);
    // The whole effect resolves in the spell's own resolution: the optional pay is asked now,
    // not from an extra reflexive item (388.1: "you may pay" has no "Do this").
    game.passBoth();
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    game.decide(true);
    expect(game.state.chain.items).toHaveLength(0);
    expect(namedIn(game, "p1", "trash", guards.id)).toHaveLength(1);
    const [token] = namedIn(game, "p1", "base", "token:Sand Soldier");
    expect(token).toBeDefined();
    expect(game.state.cards[token!]).toMatchObject({ exhausted: false });
  });

  it("with Order power, plays the Sand Soldier and readies it", () => {
    const game = makeGame({ p1: { hand: [guards.id] } }, defs);
    game.edit((draft) => {
      draft.runePools.p1.power.order = 1;
    });
    game.play(guards.id);
    drive(game, true);
    const [token] = namedIn(game, "p1", "base", "token:Sand Soldier");
    expect(token).toBeDefined();
    expect(game.state.cards[token!]).toMatchObject({ token: true, exhausted: false });
    expect(game.defs[game.state.cards[token!]!.defId]).toMatchObject({
      name: "Sand Soldier",
      might: 2,
    });
    expect(game.state.runePools.p1.power.order ?? 0).toBe(0);
  });

  it("declining leaves the token exhausted, and without Order power it never asks", () => {
    const declined = makeGame({ p1: { hand: [guards.id] } }, defs);
    declined.edit((draft) => {
      draft.runePools.p1.power.order = 1;
    });
    declined.play(guards.id);
    drive(declined, false);
    const [spent] = namedIn(declined, "p1", "base", "token:Sand Soldier");
    expect(declined.state.cards[spent!]!.exhausted).toBe(true);
    expect(declined.state.runePools.p1.power.order).toBe(1);

    const noPower = makeGame({ p1: { hand: [guards.id] } }, defs);
    noPower.play(guards.id);
    expect(noPower.state.pendingDecision).toBeNull();
    drive(noPower, true);
    const [tired] = namedIn(noPower, "p1", "base", "token:Sand Soldier");
    expect(noPower.state.cards[tired!]!.exhausted).toBe(true);
  });

  it("can be hidden and stays hidden from the opponent", () => {
    const game = makeGame(
      { p1: { hand: [guards.id], base: [free("Vanguard Sergeant").id] } },
      defsOf(guards, free("Vanguard Sergeant")),
    );
    const card = game.state.players.p1.hand[0]!;
    const battlefield = game.state.battlefields[0]!.card;
    game.edit((draft) => {
      draft.battlefields[0]!.controller = "p1";
      draft.runePools.p1.universal = 1;
    });
    game.apply({ type: "hide", seat: "p1", cardId: card, battlefieldId: battlefield });
    const facedown = game.state.battlefields[0]!.facedown!;
    expect(game.state.cards[facedown]!.defId).toBe(guards.id);
    const opponent = projectState(game.state, "p2");
    expect(opponent.cards[opponent.battlefields[0]!.facedown!]!.defId).toBe(HIDDEN_DEF_ID);
  });
});
