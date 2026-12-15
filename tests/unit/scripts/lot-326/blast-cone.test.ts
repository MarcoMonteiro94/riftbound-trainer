import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, drive, free, makeGame, namedIn } from "./helpers";

const cone = free("Blast Cone");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(cone, poro, sergeant);

function playCone(answerMay: boolean, answerStun: boolean) {
  const game = makeGame({ p1: { hand: [cone.id] }, p2: { base: [poro.id, sergeant.id] } }, defs);
  const [enemyPoro, enemySergeant] = namedIn(game, "p2", "base", poro.id).concat(
    namedIn(game, "p2", "base", sergeant.id),
  );
  const field = game.state.battlefields[1]!.card;
  const seen: string[] = [];
  game.play(cone.id);
  drive(game, (decision) => {
    seen.push(decision.kind);
    if (decision.kind === "chooseObjects") return [enemyPoro!];
    if (decision.kind === "chooseLocation") return field;
    if (decision.kind === "yesNo") {
      const asked = seen.filter((kind) => kind === "yesNo").length;
      return asked === 1 ? answerMay : answerStun;
    }
    if (decision.kind === "orderItems") return decision.options as string[];
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  const listed = seen;
  return { game, enemyPoro: enemyPoro!, enemySergeant: enemySergeant!, field, listed };
}

describe("Blast Cone: When you play this, you may move an enemy unit. When you move an enemy unit, you may exhaust this to Stun it.", () => {
  it("is registered with the two triggers", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Blast Cone")).toBe(true);
    expect(CARD_SCRIPTS["Blast Cone"]!.abilities).toHaveLength(2);
    expect(CARD_SCRIPTS["Blast Cone"]!.abilities[1]).toMatchObject({
      kind: "triggered",
      optional: true,
      cost: { exhaustSelf: true },
      trigger: { event: "unitMoved", filter: { type: "unit", controller: "enemy" } },
      effect: { kind: "stun", target: { bound: "it" } },
    });
  });

  it("moves the chosen enemy unit to the chosen battlefield and may exhaust itself to stun it", () => {
    const { game, enemyPoro, enemySergeant, field } = playCone(true, true);
    expect(game.state.battlefields[1]!.units).toContain(enemyPoro);
    expect(game.state.battlefields[1]!.units).not.toContain(enemySergeant);
    expect(game.state.players.p2.base).toContain(enemySergeant);
    expect(game.state.cards[enemyPoro]!.stunned).toBe(true);
    const [coneId] = namedIn(game, "p1", "base", cone.id);
    expect(game.state.cards[coneId!]!.exhausted).toBe(true);
    expect(game.state.battlefields[1]!.card).toBe(field);
  });

  it("declining the move leaves the enemy and a ready Blast Cone", () => {
    const { game, enemyPoro } = playCone(false, false);
    expect(game.state.players.p2.base).toContain(enemyPoro);
    expect(game.state.cards[enemyPoro]!.stunned).toBeUndefined();
    const [coneId] = namedIn(game, "p1", "base", cone.id);
    expect(game.state.cards[coneId!]!.exhausted).toBe(false);
  });

  it("moving the enemy and declining the stun keeps Blast Cone ready and the unit unstunned", () => {
    const { game, enemyPoro } = playCone(true, false);
    expect(game.state.battlefields[1]!.units).toContain(enemyPoro);
    expect(game.state.cards[enemyPoro]!.stunned).toBeUndefined();
    const [coneId] = namedIn(game, "p1", "base", cone.id);
    expect(game.state.cards[coneId!]!.exhausted).toBe(false);
  });

  it("does nothing without an enemy unit to move", () => {
    const game = makeGame({ p1: { hand: [cone.id] } }, defs);
    game.play(cone.id);
    drive(game, () => {
      throw new Error("Unexpected decision");
    });
    const [coneId] = namedIn(game, "p1", "base", cone.id);
    expect(game.state.cards[coneId!]!.exhausted).toBe(false);
  });
});
