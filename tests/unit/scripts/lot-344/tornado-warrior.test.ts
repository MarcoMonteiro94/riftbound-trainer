import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, hideCard, makeGame, namedIn, placeAt, playOut } from "./helpers";

const tornado = free("Tornado Warrior");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = defsOf(tornado, sergeant, poro);

function stage() {
  const game = makeGame({ p1: { base: [sergeant.id, poro.id], hand: [tornado.id] } }, defs);
  const [guard] = namedIn(game, "p1", "base", sergeant.id);
  const [atBase] = namedIn(game, "p1", "base", poro.id);
  placeAt(game, 0, "p1", [guard!]);
  game.edit((draft) => {
    draft.battlefields[0]!.controller = "p1";
    draft.cards[draft.battlefields[0]!.card]!.controller = "p1";
  });
  const handCard = game.state.players.p1.hand[0]!;
  const facedown = hideCard(game, "p1", handCard);
  const field = game.state.battlefields[0]!.card;
  return { game, guard: guard!, atBase: atBase!, field, facedown };
}

describe("Tornado Warrior: [Hidden]. When played from face down, may empower something here. Disempower it at end of turn.", () => {
  it("is registered with Hidden and the may-empower delayed disempower", () => {
    expect(CARD_SCRIPTS["Tornado Warrior"]!.keywords).toEqual([{ id: "hidden" }]);
    expect(CARD_SCRIPTS["Tornado Warrior"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { self: true },
        condition: { kind: "playOrigin", origin: "facedown" },
      },
      effect: {
        kind: "may",
        step: {
          kind: "sequence",
          steps: [
            { kind: "choose", filter: { type: ["unit", "gear"], location: "here" } },
            { kind: "empower" },
            {
              kind: "createDelayed",
              delayed: {
                window: { duration: "thisTurn" },
                ability: {
                  kind: "triggered",
                  trigger: { event: "stepStarted", step: "ending" },
                  effect: { kind: "disempower" },
                },
              },
            },
          ],
        },
      },
    });
  });

  it("may empower something here and disempowers it at end of turn", () => {
    const { game, guard, atBase, field, facedown } = stage();
    game.apply({
      type: "playCard",
      seat: "p1",
      cardId: facedown,
      location: { kind: "battlefield", id: field },
    });
    playOut(game, {
      yesNo: () => true,
      pick: (options) => {
        expect(options).toContain(guard);
        expect(options).not.toContain(atBase);
        return [guard];
      },
    });
    expect(game.state.cards[guard]!.empowered).toBe(true);
    game.apply({ type: "endTurn", seat: "p1" });
    playOut(game);
    expect(game.state.cards[guard]!.empowered ?? false).toBe(false);
  });

  it("declining leaves the object unempowered", () => {
    const { game, guard, field, facedown } = stage();
    game.apply({
      type: "playCard",
      seat: "p1",
      cardId: facedown,
      location: { kind: "battlefield", id: field },
    });
    playOut(game, { yesNo: () => false });
    expect(game.state.cards[guard]!.empowered ?? false).toBe(false);
  });
});
