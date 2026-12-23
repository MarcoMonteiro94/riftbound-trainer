import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  hideCard,
  makeGame,
  namedIn,
  placeAt,
  playOut,
  rejectionOf,
  resolveAll,
} from "./helpers";

const edge = free("Edge of Night");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = defsOf(edge, sergeant, poro);

describe("Edge of Night: [Hidden]. When played from face down, attach it to a unit you control here. [Equip] chaos.", () => {
  it("is registered with Hidden and Equip chaos", () => {
    expect(CARD_SCRIPTS["Edge of Night"]!.keywords).toEqual([
      { id: "hidden" },
      { id: "equip", value: { power: ["chaos"] } },
    ]);
  });

  it("attaches itself to a friendly unit here (the battlefield) when played from face down", () => {
    const game = makeGame({ p1: { base: [sergeant.id], hand: [edge.id] } }, defs);
    const [guard] = namedIn(game, "p1", "base", sergeant.id);
    placeAt(game, 0, "p1", [guard!]);
    const handCard = game.state.players.p1.hand[0]!;
    const facedown = hideCard(game, "p1", handCard);
    game.apply({ type: "playCard", seat: "p1", cardId: facedown });
    playOut(game);
    const gear = game.state.battlefields[0]!.gear[0]!;
    expect(game.state.cards[gear]!.attachedTo).toBe(guard);
    expect(game.state.cards[guard!]!.attachments).toContain(gear);
  });

  it("with no friendly unit there, it is recalled to the Base unattached", () => {
    const game = makeGame({ p1: { hand: [edge.id] }, p2: { base: [sergeant.id] } }, defs);
    const handCard = game.state.players.p1.hand[0]!;
    const facedown = hideCard(game, "p1", handCard);
    game.apply({ type: "playCard", seat: "p1", cardId: facedown });
    playOut(game);
    const gear = namedIn(game, "p1", "base", edge.id)[0]!;
    expect(game.state.cards[gear]!.attachedTo).toBeUndefined();
  });

  it("equips to a friendly unit for chaos power", () => {
    const game = makeGame({ p1: { base: [edge.id, sergeant.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", edge.id);
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    game.edit((draft) => {
      draft.runePools.p1.power.chaos = 1;
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: gear!,
      abilityId: "kw:equip:0",
    });
    if (game.state.pendingDecision !== null) game.decide([unit!]);
    resolveAll(game);
    expect(game.state.cards[gear!]!.attachedTo).toBe(unit);
    expect(game.state.runePools.p1.power.chaos ?? 0).toBe(0);
  });

  it("rejects Equip without chaos power", () => {
    const game = makeGame({ p1: { base: [edge.id, sergeant.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", edge.id);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: gear!,
          abilityId: "kw:equip:0",
        }),
      ).code,
    ).toBe("cannot_pay_cost");
  });
});
