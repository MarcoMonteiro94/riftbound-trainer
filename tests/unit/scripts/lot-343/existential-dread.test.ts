import { describe, expect, it } from "vitest";
import type { CardInstanceId, CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  settle,
  type Game,
} from "./helpers";

const dread = free("Existential Dread");
const poro = free("Daring Poro");
const attackerDef: CardDefinition = {
  id: "attacker-unit",
  name: "Attacker Unit",
  type: "unit",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  might: 4,
  tags: [],
};
const defenderDef: CardDefinition = {
  id: "defender-unit",
  name: "Defender Unit",
  type: "unit",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  might: 5,
  tags: [],
};
const defs = defsOf(dread, poro, attackerDef, defenderDef);

/** p2 attacks p1 at battlefield 0 and p2 passes Focus so p1 can answer with a spell. */
function combat() {
  const game = makeGame(
    {
      p1: { hand: [dread.id], base: [defenderDef.id] },
      p2: { base: [attackerDef.id, attackerDef.id] },
    },
    defs,
  );
  const [defender] = namedIn(game, "p1", "base", defenderDef.id);
  const [attacker, otherAttacker] = namedIn(game, "p2", "base", attackerDef.id);
  placeAt(game, 0, "p1", [defender!]);
  // Move both attackers together so the target choice asks among them.
  game.edit((draft) => {
    draft.turn.turnPlayer = "p2";
    draft.chain.priority = "p2";
    draft.turn.phase = "main";
  });
  game.apply({
    type: "standardMove",
    seat: "p2",
    unitIds: [attacker!, otherAttacker!],
    destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
  });
  settle(game);
  return { game, attacker: attacker!, otherAttacker: otherAttacker!, defender: defender! };
}

function playDread(
  game: Game,
  target: CardInstanceId,
  options?: (ids: readonly CardInstanceId[]) => readonly CardInstanceId[],
) {
  game.edit((draft) => {
    draft.turn.turnPlayer = "p1";
    draft.chain.priority = "p1";
  });
  game.play(dread.id, { seat: "p1" });
  const asked: { seat: string; options: readonly CardInstanceId[] }[] = [];
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") {
      const opts = decision.options as readonly CardInstanceId[];
      asked.push({ seat: decision.seat, options: opts });
      return [...(options ? options(opts) : [target])];
    }
    if (decision.kind === "yesNo") return false;
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  return asked;
}

describe("Existential Dread: [Action]. [Repeat] [2]. [Stun] an attacking enemy unit. If it's already stunned, return it to its owner's hand instead.", () => {
  it("is registered with Repeat [2] and the attacking-enemy choice", () => {
    expect(CARD_SCRIPTS["Existential Dread"]!.keywords).toEqual([
      { id: "repeat", value: { energy: 2 } },
    ]);
    expect(CARD_SCRIPTS["Existential Dread"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: { type: "unit", controller: "enemy", attacking: true },
          bind: "unit",
        },
        { kind: "if", then: { kind: "returnToHand" }, else: { kind: "stun" } },
      ],
    });
  });

  it("stuns an attacking enemy unit that is not stunned", () => {
    const { game, attacker, defender } = combat();
    const asked = playDread(game, attacker);
    expect(asked[0]!.options).toContain(attacker);
    expect(asked[0]!.options).not.toContain(defender);
    expect(game.state.cards[attacker]!.stunned).toBe(true);
    expect(game.state.battlefields[0]!.units).toContain(attacker);
  });

  it("returns an already stunned attacking enemy unit to its owner's hand instead", () => {
    const { game, attacker } = combat();
    game.edit((draft) => {
      draft.cards[attacker]!.stunned = true;
    });
    playDread(game, attacker);
    expect(namedIn(game, "p2", "hand", attackerDef.id)).toHaveLength(1);
    expect(game.state.battlefields[0]!.units).not.toContain(attacker);
  });

  it("rejects with no attacking enemy unit", () => {
    const game = makeGame(
      { p1: { hand: [dread.id], base: [defenderDef.id] }, p2: { base: [attackerDef.id] } },
      defs,
    );
    expect(rejectionOf(() => game.play(dread.id)).code).toBe("no_legal_targets");
  });

  it("offers Repeat [2] and declining keeps the Energy and stuns once", () => {
    const { game, attacker } = combat();
    game.edit((draft) => {
      draft.runePools.p1.energy = 2;
    });
    game.edit((draft) => {
      draft.turn.turnPlayer = "p1";
      draft.chain.priority = "p1";
    });
    game.play(dread.id, { seat: "p1" });
    const decisions: string[] = [];
    driveWith(game, (decision) => {
      decisions.push(decision.kind);
      if (decision.kind === "chooseObjects") return [attacker];
      if (decision.kind === "yesNo") return false;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(decisions).toContain("yesNo");
    expect(game.state.runePools.p1.energy).toBe(2);
    expect(game.state.cards[attacker]!.stunned).toBe(true);
  });
});
