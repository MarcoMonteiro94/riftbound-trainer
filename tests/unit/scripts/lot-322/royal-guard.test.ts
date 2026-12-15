import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, field, free, makeGame, namedIn, resolveAll } from "./helpers";

const guard = free("Royal Guard");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(guard, sergeant);

describe("Royal Guard: When you play me, play a 2 Might Sand Soldier token here.", () => {
  it("is registered with the play trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Royal Guard")).toBe(true);
    expect(CARD_SCRIPTS["Royal Guard"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "playToken", token: "Sand Soldier", count: 1, location: "here" },
    });
  });

  it("plays one exhausted 2 Might Sand Soldier token in its location", () => {
    const game = makeGame({ p1: { hand: [guard.id] } }, defs);
    game.play(guard.id);
    resolveAll(game);
    const [unit] = namedIn(game, "p1", "base", guard.id);
    expect(unit).toBeDefined();
    const token = namedIn(game, "p1", "base", "token:Sand Soldier")[0];
    expect(token).toBeDefined();
    expect(game.state.cards[token!]).toMatchObject({ token: true, exhausted: true });
    expect(game.defs[game.state.cards[token!]!.defId]).toMatchObject({
      name: "Sand Soldier",
      might: 2,
    });

    const elsewhere = makeGame(
      {
        p1: { hand: [guard.id, sergeant.id] },
      },
      defs,
    );
    const fieldCard = field(elsewhere, 0).card;
    elsewhere.edit((draft) => {
      draft.battlefields[0]!.controller = "p1";
      draft.cards[fieldCard]!.controller = "p1";
    });
    elsewhere.play(guard.id, { location: { kind: "battlefield", id: fieldCard } });
    resolveAll(elsewhere);
    expect(
      field(elsewhere, 0).units.some((id) => elsewhere.state.cards[id]!.defId === guard.id),
    ).toBe(true);
    expect(
      field(elsewhere, 0).units.filter(
        (id) => elsewhere.state.cards[id]!.defId === "token:Sand Soldier",
      ),
    ).toHaveLength(1);
  });
});
