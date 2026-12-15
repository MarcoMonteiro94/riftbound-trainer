import { describe, expect, it } from "vitest";
import {
  evaluateCondition,
  getMight,
  hashState,
  legalIntents,
  objectsMatching,
  DEFAULT_RULES,
  type CardDefinition,
} from "@/lib/sim/engine";
import { cardScriptSchema } from "@/lib/sim/scripts/schema";
import { validateScript } from "@/lib/sim/scripts/validate";
import { defsOf, makeGame, namedIn, rejectionOf, resolveAll } from "./helpers";

const disempowerSource: CardDefinition = {
  id: "disempower-source",
  name: "Disempower Source",
  type: "unit",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  might: 2,
  tags: ["Probe"],
  abilities: [
    {
      id: "act",
      kind: "activated",
      cost: { disempowerSelf: true },
      effect: {
        kind: "giveMight",
        target: "self",
        amount: 1,
        duration: "thisTurn",
      },
    },
  ],
};

const named = {
  ...disempowerSource,
  id: "clone-probe",
  name: "Shadow Clone",
  might: 0,
  tags: [],
  abilities: [],
} satisfies CardDefinition;

const defs = defsOf(disempowerSource, named, {
  ...disempowerSource,
  id: "other-probe",
  name: "Other Probe",
  tags: ["Other"],
  abilities: [],
});

function activateSource(game: ReturnType<typeof makeGame>, sourceId: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: sourceId as never,
    abilityId: "act",
  });
}

describe("engine gaps of #427", () => {
  it("pays disempowerSelf only while Empowered, removes Empowered and resolves", () => {
    const game = makeGame({ p1: { base: [disempowerSource.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", disempowerSource.id);
    const offeredBefore = legalIntents(game.state, "p1", game.defs).some(
      (intent) => intent.type === "activateAbility" && intent.abilityId === "act",
    );
    expect(offeredBefore).toBe(false);
    expect(rejectionOf(() => activateSource(game, unit!)).code).toBe("cannot_pay_cost");

    game.edit((draft) => {
      draft.cards[unit!]!.empowered = true;
    });
    const offeredAfter = legalIntents(game.state, "p1", game.defs).some(
      (intent) => intent.type === "activateAbility" && intent.abilityId === "act",
    );
    expect(offeredAfter).toBe(true);
    activateSource(game, unit!);
    resolveAll(game);
    expect(game.state.cards[unit!]!.empowered).toBeFalsy();
    expect(getMight(game.state, game.defs, unit!, DEFAULT_RULES.effectProviders)).toBe(3);
  });

  it("replays a disempowerSelf activation deterministically", () => {
    const run = () => {
      const game = makeGame({ p1: { base: [disempowerSource.id] } }, defs);
      const [unit] = namedIn(game, "p1", "base", disempowerSource.id);
      game.edit((draft) => {
        draft.cards[unit!]!.empowered = true;
      });
      activateSource(game, unit!);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });

  it("filters objects by exact name, defId and Empowered state", () => {
    const game = makeGame({ p1: { base: [named.id, "other-probe"] } }, defs);
    const [clone] = namedIn(game, "p1", "base", named.id);
    const [other] = namedIn(game, "p1", "base", "other-probe");
    game.edit((draft) => {
      draft.cards[clone!]!.empowered = true;
    });
    const ctx = {
      defs: game.defs,
      rules: DEFAULT_RULES,
      source: null,
      controller: "p1" as const,
      bindings: { target: [clone!] },
    };
    expect(objectsMatching(game.state, { name: "Shadow Clone" }, ctx)).toEqual([clone]);
    expect(objectsMatching(game.state, { defId: "clone-probe" }, ctx)).toEqual([clone]);
    expect(objectsMatching(game.state, { type: "unit", empowered: true }, ctx)).toEqual([clone]);
    expect(objectsMatching(game.state, { type: "unit", empowered: false }, ctx)).toEqual([other]);
    expect(objectsMatching(game.state, { type: "unit", tags: ["Other"] }, ctx)).toEqual([other]);
    expect(evaluateCondition(game.state, { kind: "boundEmpowered", bound: "target" }, ctx)).toBe(
      true,
    );
    game.edit((draft) => {
      draft.cards[clone!]!.empowered = false;
    });
    expect(evaluateCondition(game.state, { kind: "boundEmpowered", bound: "target" }, ctx)).toBe(
      false,
    );
  });

  it("parses and validates the new DSL fields", () => {
    const script = {
      name: "DSL probe",
      abilities: [
        {
          id: "probe",
          kind: "activated",
          cost: { disempowerSelf: true },
          effect: {
            kind: "sequence",
            steps: [
              {
                kind: "choose",
                filter: { type: "unit" },
                count: { exact: 1 },
                bind: "target",
              },
              {
                kind: "if",
                condition: { kind: "boundEmpowered", bound: "target" },
                then: { kind: "empower", target: "self" },
              },
            ],
          },
        },
      ],
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: {
              type: ["spell", "unit"],
              name: "Shadow Clone",
              defId: "clone-probe",
              empowered: true,
              playedFrom: "trash",
            },
            count: { exact: 1 },
            bind: "target",
          },
        ],
      },
    };
    const parsed = cardScriptSchema.parse(script);
    expect(validateScript(parsed)).toEqual([]);
    const op = cardScriptSchema.parse({
      name: "Cost probe",
      abilities: [
        {
          id: "discount",
          kind: "passive",
          effects: [
            {
              affects: { player: "you" },
              op: {
                kind: "modifyCost",
                onlyCards: {
                  type: "spell",
                  zone: "chain",
                  keyword: "flow",
                  playedFrom: "trash",
                },
                discount: { amount: 2, min: 1 },
              },
              duration: "whileSourceOnBoard",
            },
          ],
        },
      ],
    });
    expect(op.abilities[0]).toMatchObject({ kind: "passive" });
  });
});
