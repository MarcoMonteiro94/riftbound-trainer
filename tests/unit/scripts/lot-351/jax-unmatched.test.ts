import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  opponentsTurn,
  rejectionOf,
  resolveAll,
  settle,
} from "./helpers";

const jax = free("Jax - Unmatched");
const bfSword = free("B.F. Sword");
const longSword = free("Long Sword");
const altar = free("Altar of Memories");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(jax, bfSword, longSword, altar, sergeant);

describe("Jax - Unmatched: [Deflect]. Your Equipment everywhere have [Quick-Draw].", () => {
  it("is registered with Deflect and the Equipment passives", () => {
    expect(CARD_SCRIPTS["Jax - Unmatched"]!.keywords).toEqual([{ id: "deflect" }]);
    expect(CARD_SCRIPTS["Jax - Unmatched"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [
        {
          affects: { type: "gear", tags: ["Equipment"], controller: "friendly", zone: "hand" },
          op: { kind: "grantKeyword", keyword: { id: "quickDraw" } },
        },
        {
          affects: { type: "gear", tags: ["Equipment"], controller: "friendly" },
          op: { kind: "grantKeyword", keyword: { id: "quickDraw" } },
        },
      ],
    });
  });

  it("lets an Equipment in hand be played on the opponent's turn and attach when played", () => {
    const game = makeGame({ p1: { hand: [bfSword.id], base: [jax.id] } }, defs);
    const [jaxId] = namedIn(game, "p1", "base", jax.id);
    opponentsTurn(game);
    game.play(bfSword.id, { seat: "p1" });
    settle(game);
    if (game.state.pendingDecision !== null) game.decide([jaxId!]);
    resolveAll(game);
    const [gear] = namedIn(game, "p1", "base", bfSword.id);
    expect(game.state.cards[gear!]!.attachedTo).toBe(jaxId);
    expect(game.state.cards[jaxId!]!.attachments).toEqual([gear]);
  });

  it("does not grant Quick-Draw to Equipment without Jax, nor to non-Equipment gear", () => {
    const withoutJax = makeGame({ p1: { hand: [bfSword.id], base: [sergeant.id] } }, defs);
    opponentsTurn(withoutJax);
    expect(rejectionOf(() => withoutJax.play(bfSword.id, { seat: "p1" })).code).toBe(
      "invalid_timing",
    );

    const nonEquipment = makeGame({ p1: { hand: [altar.id], base: [jax.id] } }, defs);
    opponentsTurn(nonEquipment);
    expect(rejectionOf(() => nonEquipment.play(altar.id, { seat: "p1" })).code).toBe(
      "invalid_timing",
    );
  });

  it("attaches a printed Quick-Draw Equipment only once", () => {
    const game = makeGame({ p1: { hand: [longSword.id], base: [jax.id, sergeant.id] } }, defs);
    const [jaxId] = namedIn(game, "p1", "base", jax.id);
    const [other] = namedIn(game, "p1", "base", sergeant.id);
    game.play(longSword.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    game.decide([other!]);
    resolveAll(game);
    expect(game.state.pendingDecision).toBeNull();
    const [gear] = namedIn(game, "p1", "base", longSword.id);
    expect(game.state.cards[gear!]!.attachedTo).toBe(other);
    expect(game.state.cards[other!]!.attachments).toEqual([gear]);
    expect(game.state.cards[jaxId!]!.attachments ?? []).toEqual([]);
  });
});
