import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, hasKeyword, legalIntents, type CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, makeGame, namedIn, resolveAll, setPool } from "./helpers";

const lillia = def("Lillia - Bashful Bloom");
const temporary: CardDefinition = {
  id: "temp-unit",
  name: "Temp Unit",
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might: 1,
  tags: [],
  keywords: [{ id: "temporary" }],
};
const plain: CardDefinition = {
  id: "plain-unit",
  name: "Plain Unit",
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might: 1,
  tags: [],
};
const defs = defsOf(lillia, temporary, plain);
const providers = DEFAULT_RULES.effectProviders;

describe("Lillia - Bashful Bloom: [4][Exhaust] play a ready 3 Might Sprite token with [Temporary]; costs [1] less per friendly unit with [Temporary].", () => {
  it("is registered with the activated token ability and the activated-cost discount", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Lillia - Bashful Bloom")).toBe(true);
    expect(CARD_SCRIPTS["Lillia - Bashful Bloom"]!.abilities).toMatchObject([
      {
        id: "playSprite",
        kind: "activated",
        cost: { energy: 4, exhaustSelf: true },
        effect: { kind: "playToken", token: "Sprite", exhausted: false },
      },
      {
        id: "playSpriteDiscount",
        kind: "passive",
        effects: [{ op: { kind: "modifyCost", appliesTo: "activated" } }],
      },
    ]);
  });

  it("discounts per friendly Temporary unit, not enemy ones, and plays a ready Sprite", () => {
    const game = makeGame(
      {
        p1: { legend: lillia.id, base: [temporary.id, temporary.id, plain.id] },
        p2: { base: [temporary.id] },
      },
      defs,
    );
    const [legendId] = namedIn(game, "p1", "legendZone", lillia.id);
    setPool(game, 2);
    const intent = legalIntents(game.state, "p1", game.defs).find(
      (candidate) =>
        candidate.type === "activateAbility" &&
        candidate.sourceId === legendId &&
        candidate.abilityId === "playSprite",
    );
    expect(intent).toBeDefined();
    game.apply(intent!);
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.cards[legendId!]!.exhausted).toBe(true);
    const tokens = namedIn(game, "p1", "base", "token:Sprite");
    expect(tokens).toHaveLength(1);
    expect(game.state.cards[tokens[0]!]!.exhausted).toBe(false);
    expect(hasKeyword(game.state, game.defs, tokens[0]!, "temporary", providers)).toBe(true);
  });

  it("costs the full [4] with no friendly Temporary unit", () => {
    const game = makeGame({ p1: { legend: lillia.id, base: [plain.id] } }, defs);
    const [legendId] = namedIn(game, "p1", "legendZone", lillia.id);
    setPool(game, 3);
    expect(
      legalIntents(game.state, "p1", game.defs).some(
        (candidate) =>
          candidate.type === "activateAbility" &&
          candidate.sourceId === legendId &&
          candidate.abilityId === "playSprite",
      ),
    ).toBe(false);
  });
});
