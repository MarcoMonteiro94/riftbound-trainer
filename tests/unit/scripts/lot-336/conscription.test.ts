import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
  setPool,
} from "./helpers";

const conscription = def("Conscription");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(conscription, poro, sergeant);

function stage(enemy: "battlefield" | "base" = "battlefield") {
  const game = makeGame(
    { p1: { hand: [conscription.id] }, p2: { base: [poro.id, sergeant.id] } },
    defs,
  );
  const [weak] = namedIn(game, "p2", "base", poro.id);
  const [strong] = namedIn(game, "p2", "base", sergeant.id);
  if (enemy === "battlefield") placeAt(game, 0, "p2", [weak!, strong!]);
  setPool(game, 5, { chaos: 2 });
  game.edit((draft) => {
    draft.players.p1.xp = 5;
  });
  return { game, weak: weak!, strong: strong! };
}

describe("Conscription: may spend 5 XP to widen the target; take control, exhaust and recall an enemy unit at a battlefield.", () => {
  it("is registered with the optional XP cost and the two target filters", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Conscription")).toBe(true);
    expect(CARD_SCRIPTS["Conscription"]!.additionalCosts).toMatchObject([
      { id: "xp", optional: true, cost: { spendXp: 5 } },
    ]);
  });

  it("without paying, only an enemy unit with 3 or less Might at a battlefield can be chosen", () => {
    const { game, weak, strong } = stage();
    game.play(conscription.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    answer(game, false);
    // Only the Might 2 unit is a legal target, so it is chosen without a decision.
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(game.state.cards[weak]!.controller).toBe("p1");
    expect(game.state.cards[weak]!.exhausted).toBe(true);
    expect(game.state.players.p1.base).toContain(weak);
    expect(game.state.cards[strong]!.controller).toBe("p2");
    expect(game.state.players.p1.xp).toBe(5);
  });

  it("spending 5 XP lets the controller choose any enemy unit at a battlefield", () => {
    const { game, strong } = stage();
    game.play(conscription.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    answer(game, true);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    expect(game.state.pendingDecision!.options).toContain(strong);
    answer(game, [strong]);
    resolveAll(game);
    expect(game.state.cards[strong]!.controller).toBe("p1");
    expect(game.state.cards[strong]!.exhausted).toBe(true);
    expect(game.state.players.p1.base).toContain(strong);
    expect(game.state.players.p1.xp).toBe(0);
  });

  it("does not offer the XP cost with fewer than 5 XP", () => {
    const { game, weak } = stage();
    game.edit((draft) => {
      draft.players.p1.xp = 4;
    });
    game.play(conscription.id);
    expect(game.state.pendingDecision?.kind).not.toBe("yesNo");
    resolveAll(game);
    expect(game.state.players.p1.xp).toBe(4);
    expect(game.state.cards[weak]!.controller).toBe("p1");
  });

  it("rejects when there is no legal enemy unit at a battlefield", () => {
    const { game } = stage("base");
    expect(rejectionOf(() => game.play(conscription.id)).code).toBe("no_legal_targets");
    expect(namedIn(game, "p1", "hand", conscription.id)).toHaveLength(1);
  });
});
