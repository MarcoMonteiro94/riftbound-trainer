import { produce } from "immer";
import { describe, expect, it } from "vitest";
import {
  getCardCatalog,
  starterConfig,
  starterDefinitionMap,
  withTokenDefinitions,
} from "@/lib/sim/cards";
import { TOKEN_DEFINITIONS } from "@/lib/sim/cards/tokens";
import {
  DEFAULT_RULES,
  assertConservation,
  createGame,
  runSteps,
  type ExecutorFrame,
  type Step,
} from "@/lib/sim/engine";
import { PLAYABLE_TOKEN_NAMES, tokenDefinitionId } from "@/lib/sim/engine/dsl/token";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";

it("defines every named token referenced in the catalog except Reflection, which requires copying", () => {
  const references = new Map<string, string>();
  for (const { rulesText } of getCardCatalog()) {
    for (const line of rulesText) {
      const mentions = line.matchAll(
        /\b([A-Z][a-z]+(?: [A-Z][a-z]+)*) (unit|gear|battlefield) tokens?\b/g,
      );
      for (const [, name, type] of mentions) references.set(name!, type!);
    }
  }
  expect([...references.keys()].sort()).toEqual([
    "Baron Pit",
    "Bird",
    "Brush",
    "Gold",
    "Mech",
    "Recruit",
    "Reflection",
    "Sand Soldier",
    "Shadow Clone",
    "Sprite",
    "Tentacle",
  ]);
  const byName = new Map(Object.values(TOKEN_DEFINITIONS).map((def) => [def.name, def]));
  for (const [name, type] of references) {
    if (name === "Reflection") continue;
    expect(byName.get(name), `Missing or incorrect definition for ${name}`).toMatchObject({ type });
  }
});

describe("tokens in the definition map of a real match (#199)", () => {
  it("starterDefinitionMap has a definition for every playable token and the token battlefields", () => {
    const defs = starterDefinitionMap();
    for (const name of [...PLAYABLE_TOKEN_NAMES, "Brush", "Baron Pit"]) {
      expect(defs[tokenDefinitionId(name)], name).toMatchObject({ name });
    }
  });

  it("withTokenDefinitions adds the tokens to any map and never replaces an entry of it", () => {
    const own = { ...TOKEN_DEFINITIONS["token:Recruit"]!, might: 9 };
    const defs = withTokenDefinitions({ "token:Recruit": own });
    expect(defs["token:Recruit"]).toBe(own);
    expect(defs["token:Mech"]).toBe(TOKEN_DEFINITIONS["token:Mech"]);
  });

  it("every token a card script plays or creates has a definition in the starter map", () => {
    const defs = starterDefinitionMap();
    const named = new Set<string>();
    const walk = (node: unknown): void => {
      if (Array.isArray(node)) return node.forEach(walk);
      if (node === null || typeof node !== "object") return;
      const record = node as Record<string, unknown>;
      if (
        (record.kind === "playToken" || record.kind === "createToken") &&
        typeof record.token === "string"
      ) {
        named.add(record.token);
      }
      Object.values(record).forEach(walk);
    };
    walk(Object.values(CARD_SCRIPTS));
    expect(named.size).toBeGreaterThan(0);
    for (const name of named) expect(defs[tokenDefinitionId(name)], name).toBeDefined();
  });

  it("a Recruit enters a started starter match through the step, with the map the match uses", () => {
    const defs = starterDefinitionMap();
    const state = createGame(starterConfig(7), defs);
    const frame: ExecutorFrame = {
      source: null,
      controller: "p1",
      bindings: {},
      targets: {},
      modes: [],
    };
    const step: Step = { kind: "createToken", token: "Recruit", count: 2, location: "base" };
    const next = produce(state, (draft) => {
      runSteps(draft, frame, [step], { defs, rules: DEFAULT_RULES, events: [] });
    });
    const recruits = next.players.p1.base
      .map((id) => next.cards[id]!)
      .filter((card) => card.defId === tokenDefinitionId("Recruit"));
    expect(recruits).toHaveLength(2);
    expect(recruits.every((card) => card.token && card.controller === "p1")).toBe(true);
    assertConservation(next);
  });
});

describe("the hand-written tags of the tokens (#199)", () => {
  const byName = (name: string) => TOKEN_DEFINITIONS[tokenDefinitionId(name)]!;
  const texts = getCardCatalog().flatMap(({ rulesText }) => rulesText);

  // The catalog has no print for these tokens (the Riftcodex lists only Recruit, Sprite and
  // Gold), so their tags come from the texts that name them as a tag.
  it.each([
    ["Sand Soldier", /Your Sand Soldiers have \[Weaponmaster\]/],
    ["Mech", /Your Mechs have \[Shield\]/],
    ["Bird", /among your units — Bird, Cat, Dog, and Poro/],
  ])("%s has the tag the catalog texts address it by", (name, evidence) => {
    expect(
      texts.some((line) => evidence.test(line)),
      `no catalog text names the ${name} tag as expected: the evidence went stale`,
    ).toBe(true);
    expect(byName(name).tags).toContain(name);
  });

  it("Recruit and Sprite keep the tags of the Riftcodex prints", () => {
    expect(byName("Recruit").tags).toEqual(["Recruit"]);
    expect(byName("Sprite").tags).toEqual(["Fae"]);
  });

  // "Tentacle unit tokens from Bilgewater": no card addresses the Tentacle by a tag, and the
  // print is unavailable, so the one tag it surely has is its own name. "Bilgewater" is the
  // region of the card that plays it, which a Recruit-style token does not take (Recruit: ["Recruit"]).
  it("Tentacle has its own name as its only tag", () => {
    expect(byName("Tentacle").tags).toEqual(["Tentacle"]);
  });
});
