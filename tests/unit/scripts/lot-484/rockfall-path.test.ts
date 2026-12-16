import { describe, expect, it } from "vitest";
import { legalIntents } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { becomeField, defsOf, free, makeGame, namedIn, rejectionOf } from "./helpers";

const rockfall = free("Rockfall Path");
const soldier = free("Vanguard Sergeant");
const defs = defsOf(rockfall, soldier);

describe("Rockfall Path: Units can't be played here.", () => {
  it("is registered with the local playUnitToBattlefield restriction for both players", () => {
    expect(CARD_SCRIPTS["Rockfall Path"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: { kind: "restriction", action: "playUnitToBattlefield", at: "here" },
        },
        {
          affects: { player: "opponent" },
          op: { kind: "restriction", action: "playUnitToBattlefield", at: "here" },
        },
      ],
    });
  });

  it("rejects playing a unit here for its controller and omits it from legalIntents", () => {
    const game = makeGame({ p1: { hand: [soldier.id] }, p2: { hand: [soldier.id] } }, defs);
    becomeField(game, 0, "Rockfall Path", "p1");
    game.edit((draft) => {
      const other = draft.battlefields[1]!.card;
      draft.battlefields[1]!.controller = "p1";
      draft.cards[other]!.controller = "p1";
    });
    const [unit] = namedIn(game, "p1", "hand", soldier.id);
    const blocked = game.state.battlefields[0]!.card;
    const allowed = game.state.battlefields[1]!.card;
    expect(
      rejectionOf(() =>
        game.apply({
          type: "playCard",
          seat: "p1",
          cardId: unit!,
          location: { kind: "battlefield", id: blocked },
        }),
      ).code,
    ).toBe("restricted");
    const offers = legalIntents(game.state, "p1", game.defs).filter(
      (intent) => intent.type === "playCard" && intent.cardId === unit,
    );
    expect(
      offers.some(
        (intent) =>
          intent.type === "playCard" &&
          intent.location?.kind === "battlefield" &&
          intent.location.id === blocked,
      ),
    ).toBe(false);
    expect(
      offers.some(
        (intent) =>
          intent.type === "playCard" &&
          intent.location?.kind === "battlefield" &&
          intent.location.id === allowed,
      ),
    ).toBe(true);
    expect(() =>
      game.apply({
        type: "playCard",
        seat: "p1",
        cardId: unit!,
        location: { kind: "base", seat: "p1" },
      }),
    ).not.toThrow();
  });

  it("also blocks the opponent when they control this battlefield", () => {
    const game = makeGame({ p1: { hand: [soldier.id] }, p2: { hand: [soldier.id] } }, defs);
    becomeField(game, 0, "Rockfall Path", "p2");
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    const [unit] = namedIn(game, "p2", "hand", soldier.id);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "playCard",
          seat: "p2",
          cardId: unit!,
          location: { kind: "battlefield", id: game.state.battlefields[0]!.card },
        }),
      ).code,
    ).toBe("restricted");
    expect(() =>
      game.apply({
        type: "playCard",
        seat: "p2",
        cardId: unit!,
        location: { kind: "base", seat: "p2" },
      }),
    ).not.toThrow();
  });
});
