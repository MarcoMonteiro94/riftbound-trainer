import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  prospectiveCost,
  type CardDefinition,
  type CardInstanceId,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  attack,
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  setPool,
  type Game,
} from "./helpers";

const daisy = free("Daisy!");
const daisyPaid = def("Daisy!");
const sergeant = free("Vanguard Sergeant");

const tagged = (id: string, tags: string[]): CardDefinition => ({
  id,
  name: id,
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might: 2,
  tags,
});

const birdCat = tagged("bird-cat", ["Bird", "Cat"]);
const dog = tagged("dog", ["Dog"]);
const poroUnit = tagged("poro-unit", ["Poro"]);

const defs = defsOf(daisy, sergeant, birdCat, dog, poroUnit);
const defsPaid = defsOf(daisyPaid, birdCat, dog, poroUnit);

const handId = (game: Game, seat: "p1" | "p2", defId: string) =>
  game.state.players[seat].hand.find((id) => game.state.cards[id]!.defId === defId)!;

describe("Daisy!: enters ready; cost reduction per distinct tag; attacks and stuns when all 4 tags are among your units.", () => {
  it("is registered with the enter-ready replacement, tag discount and attack trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Daisy!")).toBe(true);
    const abilities = CARD_SCRIPTS["Daisy!"]!.abilities;
    expect(abilities[0]).toMatchObject({
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
    });
    expect(abilities.filter((ability) => ability.kind === "passive")).toHaveLength(4);
    expect(abilities.at(-1)).toMatchObject({
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker" },
    });
  });

  it("enters ready", () => {
    const game = makeGame({ p1: { hand: [daisy.id] } }, defs);
    game.play(daisy.id);
    resolveAll(game);
    const [unit] = namedIn(game, "p1", "base", daisy.id);
    expect(game.state.cards[unit!]!.exhausted).toBe(false);
  });

  it("reduces its cost by 1 per distinct Bird/Cat/Dog/Poro tag among your units only", () => {
    const game = makeGame(
      {
        p1: { hand: [daisyPaid.id], base: [birdCat.id, dog.id, poroUnit.id, poroUnit.id] },
        p2: { base: [poroUnit.id, poroUnit.id] },
      },
      defsPaid,
    );
    const id = handId(game, "p1", daisyPaid.id) as CardInstanceId;
    // Bird + Cat (same unit) + Dog + Poro = 4 distinct tags; duplicates and enemy tags do not count.
    expect(
      prospectiveCost(game.state, "p1", id, game.defs[daisyPaid.id]!, game.defs, DEFAULT_RULES)
        ?.energy,
    ).toBe(5);
    setPool(game, 5, { calm: 2, order: 2 });
    game.play(daisyPaid.id);
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(namedIn(game, "p1", "base", daisyPaid.id)).toHaveLength(1);
  });

  it("does not count enemy tags for the discount", () => {
    const game = makeGame(
      {
        p1: { hand: [daisyPaid.id], base: [birdCat.id] },
        p2: { base: [dog.id, poroUnit.id] },
      },
      defsPaid,
    );
    const id = handId(game, "p1", daisyPaid.id) as CardInstanceId;
    expect(
      prospectiveCost(game.state, "p1", id, game.defs[daisyPaid.id]!, game.defs, DEFAULT_RULES)
        ?.energy,
    ).toBe(7);
  });

  it("counts tags granted to a friendly unit for the discount", () => {
    const game = makeGame(
      {
        p1: { hand: [daisyPaid.id], base: [birdCat.id, dog.id] },
        p2: { base: [poroUnit.id] },
      },
      defsPaid,
    );
    const [birdCatId] = namedIn(game, "p1", "base", birdCat.id);
    game.edit((draft) => {
      draft.cards[birdCatId!]!.addedTags = ["Poro"];
    });
    const id = handId(game, "p1", daisyPaid.id) as CardInstanceId;
    // Bird, Cat and granted Poro + Dog = 4 distinct tags (the enemy Poro does not count).
    expect(
      prospectiveCost(game.state, "p1", id, game.defs[daisyPaid.id]!, game.defs, DEFAULT_RULES)
        ?.energy,
    ).toBe(5);
  });

  it("stuns an enemy unit here on attack when your units have all 4 tags", () => {
    const game = makeGame(
      {
        p1: { base: [daisy.id, birdCat.id, dog.id, poroUnit.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [daisyId] = namedIn(game, "p1", "base", daisy.id) as [CardInstanceId];
    const [enemy] = namedIn(game, "p2", "base", sergeant.id) as [CardInstanceId];
    placeAt(game, 0, "p2", [enemy]);
    attack(game, [daisyId]);
    resolveAll(game);
    expect(game.state.cards[enemy]!.stunned).toBe(true);
  });

  it("does not stun when one tag is missing", () => {
    const game = makeGame(
      {
        p1: { base: [daisy.id, birdCat.id, dog.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [daisyId] = namedIn(game, "p1", "base", daisy.id) as [CardInstanceId];
    const [enemy] = namedIn(game, "p2", "base", sergeant.id) as [CardInstanceId];
    placeAt(game, 0, "p2", [enemy]);
    attack(game, [daisyId]);
    resolveAll(game);
    expect(game.state.cards[enemy]!.stunned).not.toBe(true);
  });
});
