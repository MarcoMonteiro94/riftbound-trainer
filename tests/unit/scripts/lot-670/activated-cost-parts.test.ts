import { describe, expect, it } from "vitest";
import { legalIntents, type CardDefinition, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  def,
  defsOf,
  dummy,
  free,
  makeGame,
  namedIn,
  placeAt,
} from "../lot-344/helpers";

/**
 * #670: `activateWithAnswers` checks every target-independent part of the
 * Base Cost before `finalizeOrAsk`, so an unpayable cost never asks a target
 * decision (Heisho, Deflect) that no answer can complete.
 */

const HEISHO = "Heisho, Shell of the World";
const ally = dummy("ally", 3);
const deflectUnit: CardDefinition = {
  id: "deflect-unit",
  name: "Deflect Unit",
  type: "unit",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  might: 2,
  tags: [],
  keywords: [{ id: "deflect" }],
};

type CostPart =
  | "energy"
  | "power"
  | "exhaustSelf"
  | "recycleSelf"
  | "banishSelf"
  | "killSelf"
  | "disempowerSelf"
  | "discard"
  | "recycleFromTrash"
  | "kill"
  | "exhaust"
  | "recycle"
  | "returnToHand"
  | "banish"
  | "spendBuff";

const OBJECT_PARTS: readonly CostPart[] = [
  "kill",
  "exhaust",
  "recycle",
  "returnToHand",
  "banish",
  "spendBuff",
];

const OFF_BOARD_PARTS: readonly CostPart[] = ["killSelf", "banishSelf", "recycleSelf"];

const cases = Object.entries(CARD_SCRIPTS).flatMap(([name, script]) =>
  script.abilities.flatMap((ability) => {
    if (ability.kind !== "activated") return [];
    const costs = [ability.cost, ...(ability.alternativeCosts ?? [])];
    return costs.flatMap((cost, costIndex) =>
      (Object.keys(cost) as string[])
        .filter((part): part is CostPart => part !== "spendXp")
        .filter((part) => {
          if (part === "energy") return (cost.energy ?? 0) > 0;
          if (part === "power") return (cost.power?.length ?? 0) > 0;
          return true;
        })
        .map((part) => ({ name, abilityId: ability.id, costIndex, costCount: costs.length, part })),
    );
  }),
);

/** Makes `part` unpayable while keeping the rest of the setup (Heisho, sources) in place. */
function sabotage(game: ReturnType<typeof makeGame>, source: CardInstanceId, part: CostPart) {
  game.edit((draft) => {
    const card = draft.cards[source]!;
    if (part === "energy" || part === "power") {
      draft.runePools.p1.energy = 0;
      draft.runePools.p1.universal = 0;
      for (const domain of ["fury", "chaos", "body", "order", "calm", "mind"] as const) {
        draft.runePools.p1.power[domain] = 0;
      }
    }
    if (part === "exhaustSelf") card.exhausted = true;
    if (part === "disempowerSelf") delete card.empowered;
    if (part === "discard") draft.players.p1.hand = [];
    if (part === "recycleFromTrash") draft.players.p1.trash = [];
    if (OFF_BOARD_PARTS.includes(part)) {
      for (const seat of ["p1", "p2"] as const) {
        draft.players[seat].base = draft.players[seat].base.filter((id) => id !== source);
        draft.players[seat].legendZone = draft.players[seat].legendZone.filter(
          (id) => id !== source,
        );
      }
      if (!draft.players.p1.trash.includes(source)) draft.players.p1.trash.push(source);
    }
    if (OBJECT_PARTS.includes(part)) {
      const stash = (id: CardInstanceId) => {
        draft.players[draft.cards[id]!.owner].mainDeck.push(id);
      };
      const without = (ids: readonly CardInstanceId[], keep: (id: CardInstanceId) => boolean) => {
        const kept: CardInstanceId[] = [];
        for (const id of ids) {
          if (keep(id)) kept.push(id);
          else stash(id);
        }
        return kept;
      };
      for (const seat of ["p1", "p2"] as const) {
        const zones = draft.players[seat];
        zones.base = without(zones.base, (id) => id === source);
        zones.legendZone = without(zones.legendZone, (id) => id === source);
        zones.hand = without(zones.hand, () => false);
        zones.trash = without(zones.trash, () => false);
      }
      for (const bf of draft.battlefields) {
        bf.units = without(bf.units, (id) => id === source);
        bf.gear = without(bf.gear, (id) => id === source);
      }
    }
  });
}

function setup(name: string, part: CostPart, targeted: boolean) {
  const card = free(name);
  const definitions = defsOf(card, ally, deflectUnit, def(HEISHO));
  const game = makeGame(
    card.type === "legend"
      ? { p1: { legend: card.id, base: [ally.id] }, p2: { base: [deflectUnit.id] } }
      : card.type === "battlefield"
        ? { p1: { base: [ally.id] }, p2: { base: [deflectUnit.id] } }
        : { p1: { base: [card.id, ally.id] }, p2: { base: [deflectUnit.id] } },
    definitions,
  );
  let source: CardInstanceId;
  if (card.type === "legend") {
    source = game.state.players.p1.legendZone[0]!;
  } else if (card.type === "battlefield") {
    source = game.state.battlefields[0]!.card;
    game.edit((draft) => {
      draft.cards[source]!.defId = card.id;
      draft.battlefields[0]!.controller = "p1";
      draft.cards[source]!.controller = "p1";
    });
  } else {
    source = namedIn(game, "p1", "base", card.id)[0]!;
  }
  becomeField(game, 1, HEISHO, "p1");
  if (targeted) {
    const [friendly] = namedIn(game, "p1", "base", ally.id);
    const [enemy] = namedIn(game, "p2", "base", deflectUnit.id);
    placeAt(game, 1, "p1", [friendly!]);
    game.edit((draft) => {
      draft.players.p2.base = draft.players.p2.base.filter((id) => id !== enemy);
      draft.battlefields[1]!.units.push(enemy!);
    });
  }
  game.edit((draft) => {
    draft.players.p1.xp = 99;
    draft.runePools.p1.energy = 99;
    draft.runePools.p1.universal = 99;
    for (const domain of ["fury", "chaos", "body", "order", "calm", "mind"] as const) {
      draft.runePools.p1.power[domain] = 99;
    }
    draft.cards[source]!.empowered = true;
  });
  sabotage(game, source, part);
  return { game, source };
}

function offered(
  game: ReturnType<typeof setup>["game"],
  source: CardInstanceId,
  abilityId: string,
  costIndex: number,
  costCount: number,
) {
  return legalIntents(game.state, "p1", game.defs).filter(
    (intent) =>
      intent.type === "activateAbility" &&
      intent.sourceId === source &&
      intent.abilityId === abilityId &&
      (costCount === 1 || intent.costChoice === costIndex),
  );
}

/** Every pending decision the activation generates must have a legal `decide`. */
function assertDecisionsAnswerable(
  game: ReturnType<typeof setup>["game"],
  intent: ReturnType<typeof legalIntents>[number],
) {
  game.apply(intent);
  for (let guard = 0; guard < 40 && game.state.pendingDecision !== null; guard += 1) {
    const decision = game.state.pendingDecision;
    const decides = legalIntents(game.state, decision.seat, game.defs).filter(
      (candidate) => candidate.type === "decide",
    );
    expect(decides.length, `no legal decide for ${decision.kind}`).toBeGreaterThan(0);
    game.apply(decides[0]!);
  }
}

describe("#670: every non-XP cost part unpayable leaves no dead-end decision", () => {
  it("covers the scripts with activated abilities", () => {
    expect(cases.length).toBeGreaterThan(150);
  });

  it.each(cases)(
    "$name — $abilityId (cost $costIndex/$costCount): unpayable $part",
    ({ name, abilityId, costIndex, costCount, part }) => {
      const { game, source } = setup(
        name,
        part,
        part !== "discard" && !OBJECT_PARTS.includes(part),
      );
      const intents = offered(game, source, abilityId, costIndex, costCount);
      if (intents.length === 0) return;
      assertDecisionsAnswerable(game, intents[0]!);
    },
    120_000,
  );
});

describe("#670: unpayable non-target Base Cost parts reject with cannot_pay_cost before any decision", () => {
  it("rejects an exhaust cost with no ready friendly unit (Forgotten Signpost)", () => {
    const signpost = free("Forgotten Signpost");
    const defs = defsOf(signpost, ally, def(HEISHO));
    const game = makeGame({ p1: { base: [signpost.id, ally.id] } }, defs);
    const [source] = namedIn(game, "p1", "base", signpost.id);
    becomeField(game, 1, HEISHO, "p1");
    const [unit] = namedIn(game, "p1", "base", ally.id);
    game.edit((draft) => {
      draft.cards[unit!]!.exhausted = true;
    });
    placeAt(game, 1, "p1", [unit!]);
    expect(
      legalIntents(game.state, "p1", game.defs).some(
        (intent) =>
          intent.type === "activateAbility" &&
          intent.sourceId === source &&
          intent.abilityId === "moveToExhaustedUnitLocation",
      ),
    ).toBe(false);
    expect(() =>
      game.apply({
        type: "activateAbility",
        seat: "p1",
        sourceId: source!,
        abilityId: "moveToExhaustedUnitLocation",
      }),
    ).toThrowError(/cannot pay/);
    expect(game.state.pendingDecision).toBeNull();
  });

  it("rejects a discard cost with an empty hand (Gutter Palace)", () => {
    const palace = free("Gutter Palace");
    const defs = defsOf(palace, ally, def(HEISHO));
    const game = makeGame({ p1: { base: [palace.id, ally.id] } }, defs);
    const [source] = namedIn(game, "p1", "base", palace.id);
    becomeField(game, 1, HEISHO, "p1");
    expect(
      legalIntents(game.state, "p1", game.defs).some(
        (intent) =>
          intent.type === "activateAbility" &&
          intent.sourceId === source &&
          intent.abilityId === "discardPlayBird",
      ),
    ).toBe(false);
    expect(() =>
      game.apply({
        type: "activateAbility",
        seat: "p1",
        sourceId: source!,
        abilityId: "discardPlayBird",
      }),
    ).toThrowError(/cannot pay/);
    expect(game.state.pendingDecision).toBeNull();
  });

  it("rejects a recycle-from-trash cost with an empty trash (Vi - Destructive)", () => {
    const vi = free("Vi - Destructive");
    const defs = defsOf(vi, ally, def(HEISHO));
    const game = makeGame({ p1: { base: [vi.id, ally.id] } }, defs);
    const [source] = namedIn(game, "p1", "base", vi.id);
    becomeField(game, 1, HEISHO, "p1");
    expect(
      legalIntents(game.state, "p1", game.defs).some(
        (intent) =>
          intent.type === "activateAbility" &&
          intent.sourceId === source &&
          intent.abilityId === "recycleForMight",
      ),
    ).toBe(false);
    expect(() =>
      game.apply({
        type: "activateAbility",
        seat: "p1",
        sourceId: source!,
        abilityId: "recycleForMight",
      }),
    ).toThrowError(/cannot pay/);
    expect(game.state.pendingDecision).toBeNull();
  });
});
