import { describe, expect, it } from "vitest";
import type { CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, field, free, makeGame, namedIn, resolveAll, type Game } from "./helpers";

const armory = free("Vanguard Armory");
const defs = defsOf(armory);

const recruits = (game: Game) =>
  Object.values(game.state.cards).filter(
    (card) => card.defId === "token:Recruit" && card.token === true,
  );

describe("Vanguard Armory: [E]: Play three 1 Might Recruit unit tokens.", () => {
  it("is registered with the activated exhaust ability playing three Recruits", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Vanguard Armory")).toBe(true);
    expect(CARD_SCRIPTS["Vanguard Armory"]!.abilities[0]).toMatchObject({
      kind: "activated",
      cost: { exhaustSelf: true },
      effect: { kind: "playToken", token: "Recruit", count: 3, location: "chosen" },
    });
  });

  it("exhausts and plays three exhausted Recruit tokens in your base", () => {
    const game = makeGame({ p1: { hand: [armory.id] } }, defs);
    game.play(armory.id);
    resolveAll(game);
    const [gear] = namedIn(game, "p1", "base", armory.id);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: gear!,
      abilityId: "exhaustRecruit",
    });
    resolveAll(game);
    expect(game.state.cards[gear!]!.exhausted).toBe(true);
    const made = recruits(game);
    expect(made).toHaveLength(3);
    for (const token of made) {
      expect(token).toMatchObject({ controller: "p1", exhausted: true });
      expect(game.state.players.p1.base).toContain(token.id);
      expect(game.defs[token.defId]).toMatchObject({ name: "Recruit", might: 1 });
    }
  });

  it("lets the player choose a controlled battlefield or the Base for each token", () => {
    const game = makeGame({ p1: { hand: [armory.id] } }, defs);
    game.play(armory.id);
    resolveAll(game);
    const [gear] = namedIn(game, "p1", "base", armory.id);
    const battlefield = field(game, 0).card;
    game.edit((draft) => {
      draft.battlefields[0]!.controller = "p1";
      draft.cards[battlefield]!.controller = "p1";
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: gear!,
      abilityId: "exhaustRecruit",
    });
    let picks = 0;
    for (let guard = 0; guard < 40; guard++) {
      const decision = game.state.pendingDecision;
      if (decision !== null) {
        expect(decision).toMatchObject({ kind: "chooseObjects" });
        expect(decision.options as readonly CardInstanceId[]).toEqual([battlefield]);
        game.decide(picks === 0 ? [battlefield] : []);
        picks += 1;
        continue;
      }
      if (game.state.chain.items.length > 0) {
        game.passBoth();
        continue;
      }
      break;
    }
    expect(picks).toBe(3);
    expect(
      field(game, 0).units.filter((id) => game.state.cards[id]!.defId === "token:Recruit"),
    ).toHaveLength(1);
    expect(namedIn(game, "p1", "base", "token:Recruit")).toHaveLength(2);
  });
});
