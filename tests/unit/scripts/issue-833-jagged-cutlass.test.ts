import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { DEFAULT_RULES, hasRestriction, type CardInstanceId } from "@/lib/sim/engine";
import { defsOf, free, makeGame, namedIn, resolveAll, type Game } from "./lot-336/helpers";

const bearer = free("Vanguard Sergeant");
const foe = free("Pouty Poro");
const gust = free("Gust");
const cutlass = free("Jagged Cutlass");
const skyward = free("Skyward Strike");
const ride = free("Ride The Wind");
const defs = () => defsOf(bearer, foe, gust, cutlass, skyward, ride);

function attach(game: Game, gearId: CardInstanceId, unitId: CardInstanceId) {
  game.edit((draft) => {
    draft.cards[gearId]!.attachedTo = unitId;
    (draft.cards[unitId]!.attachments ??= []).push(gearId);
  });
}

/** p2 owns the equipped unit in its Base, with `other` optionally beside it. */
function enemyEquipped(setup: { other?: boolean } = {}) {
  const game = makeGame(
    {
      p1: {
        hand: [skyward.id],
        mainDeck: Array<string>(6).fill(gust.id),
      },
      p2: {
        base: setup.other ? [bearer.id, bearer.id, cutlass.id] : [bearer.id, cutlass.id],
        mainDeck: Array<string>(6).fill(gust.id),
      },
    },
    defs(),
  );
  const [unit, other] = namedIn(game, "p2", "base", bearer.id);
  const [gear] = namedIn(game, "p2", "base", cutlass.id);
  attach(game, gear!, unit!);
  return { game, unit: unit!, other: other ?? null, gear: gear! };
}

function playSkyward(game: Game, target: CardInstanceId, field: CardInstanceId) {
  game.play(skyward.id);
  for (let guard = 0; guard < 30; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision?.kind === "chooseObjects") game.decide([target]);
    else if (decision?.kind === "chooseLocation") game.decide(String(field));
    else if (game.state.chain.items.length > 0) game.passBoth();
    else return;
  }
  throw new Error("Skyward Strike did not settle");
}

describe("#833: Jagged Cutlass — I can't be moved by enemy spells and abilities", () => {
  it("prints the restriction as Effect Text of the equipped unit", () => {
    expect(CARD_SCRIPTS["Jagged Cutlass"]!.effectText).toEqual([
      {
        id: "enemyCantMoveMe",
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: { kind: "restriction", action: "move", by: "enemy", sourceType: "spellOrAbility" },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    ]);
  });

  it("an enemy spell cannot move the equipped unit, even when it chooses it", () => {
    const { game, unit } = enemyEquipped({ other: true });
    const field = game.state.battlefields[0]!.card;
    playSkyward(game, unit, field);
    expect(namedIn(game, "p2", "base", bearer.id)).toContain(unit);
    expect(game.state.battlefields[0]!.units).not.toContain(unit);
  });

  it("an enemy spell can still move another enemy unit beside the equipped one", () => {
    const { game, unit, other } = enemyEquipped({ other: true });
    const field = game.state.battlefields[0]!.card;
    playSkyward(game, other!, field);
    expect(game.state.battlefields[0]!.units).toContain(other);
    expect(namedIn(game, "p2", "base", bearer.id)).toContain(unit);
  });

  it("an enemy ability cannot move the equipped unit", () => {
    const { game, unit } = enemyEquipped();
    const provider = DEFAULT_RULES.effectProviders;
    expect(hasRestriction(game.state, game.defs, unit, "move", provider, {})).toBe(false);
    expect(
      hasRestriction(game.state, game.defs, unit, "move", provider, {
        sourceType: "spell",
        sourceSeat: "p1",
      } as never),
    ).toBe(true);
    expect(
      hasRestriction(game.state, game.defs, unit, "move", provider, {
        sourceType: "ability",
        sourceSeat: "p1",
      } as never),
    ).toBe(true);
  });

  it("the owner's own spell can still move the equipped unit", () => {
    const game = makeGame(
      {
        p1: {
          base: [bearer.id, cutlass.id],
          hand: [ride.id],
          mainDeck: Array<string>(6).fill(gust.id),
        },
        p2: { mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs(),
    );
    const [unit] = namedIn(game, "p1", "base", bearer.id);
    const [gear] = namedIn(game, "p1", "base", cutlass.id);
    attach(game, gear!, unit!);
    const field = game.state.battlefields[0]!.card;
    game.play(ride.id);
    let moved = false;
    for (let guard = 0; guard < 20 && !moved; guard += 1) {
      const decision = game.state.pendingDecision;
      if (decision?.kind === "chooseObjects") {
        expect(decision.options as readonly string[]).toContain(unit);
        game.decide([unit!]);
      } else if (decision?.kind === "chooseLocation") {
        game.decide(String(field));
      } else if (game.state.chain.items.length > 0) {
        game.passBoth();
      } else {
        moved = true;
      }
    }
    resolveAll(game);
    expect(game.state.battlefields[0]!.units).toContain(unit);
  });

  it("the equipped unit can still move on its owner's Standard Move", () => {
    const game = makeGame(
      {
        p1: { base: [bearer.id, cutlass.id], mainDeck: Array<string>(6).fill(gust.id) },
        p2: { mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs(),
    );
    const [unit] = namedIn(game, "p1", "base", bearer.id);
    const [gear] = namedIn(game, "p1", "base", cutlass.id);
    attach(game, gear!, unit!);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit!],
      destination: { kind: "battlefield", id: game.state.battlefields[1]!.card },
    });
    expect(game.state.battlefields[1]!.units).toContain(unit);
  });

  it("the restriction goes away when the Equipment is unattached", () => {
    const { game, unit, gear } = enemyEquipped();
    const provider = DEFAULT_RULES.effectProviders;
    expect(
      hasRestriction(game.state, game.defs, unit, "move", provider, {
        sourceType: "spell",
        sourceSeat: "p1",
      } as never),
    ).toBe(true);
    game.edit((draft) => {
      delete draft.cards[gear]!.attachedTo;
      draft.cards[unit]!.attachments = [];
    });
    expect(
      hasRestriction(game.state, game.defs, unit, "move", provider, {
        sourceType: "spell",
        sourceSeat: "p1",
      } as never),
    ).toBe(false);
  });
});
