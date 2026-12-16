import { describe, expect, it } from "vitest";
import { findCatalogCard } from "@/lib/sim/cards";
import {
  DEFAULT_RULES,
  assertConservation,
  getMight,
  hashState,
  legalIntents,
  projectState,
  tagsOf,
  type CardDefinition,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { effectOpSchema } from "@/lib/sim/scripts";
import {
  baseOf,
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  placeAt,
  rejectionOf,
  resolveAll,
  settle,
  type Game,
} from "./lot-317/helpers";

const providers = DEFAULT_RULES.effectProviders;

const Ivern = free("Ivern - Friend to All");
const List = free("The List");
const Feline = free("Fallen Feline");
const Poro = free("Daring Poro");
const Sergeant = free("Vanguard Sergeant");

const plainUnit = (id: string, name: string, tags: string[] = []): CardDefinition => ({
  id,
  name,
  type: "unit",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  might: 2,
  tags,
});

const plainSpell = (id: string, name: string): CardDefinition => ({
  id,
  name,
  type: "spell",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  tags: [],
});

const bird = plainUnit("test-bird", "Test Bird", ["Bird"]);
const dog = plainUnit("test-dog", "Test Dog", ["Dog"]);
const cat = plainUnit("test-cat", "Test Cat", ["Cat"]);
const plain = plainUnit("test-plain", "Test Plain");
const bolt = plainSpell("test-bolt", "Test Bolt");
const gust = plainSpell("test-gust", "Test Gust");

const defs = defsOf(Ivern, List, Feline, Poro, Sergeant, bird, dog, cat, plain, bolt, gust);

function decideOffersFor(game: Game, seat: "p1" | "p2") {
  return legalIntents(game.state, seat, game.defs, DEFAULT_RULES)
    .filter((intent) => intent.type === "decide")
    .map((intent) => (intent as { answer: unknown }).answer);
}

describe("issue #305: persistent name/tag choices and tag filters", () => {
  it("registers Ivern - Friend to All, The List and Fallen Feline as Trainer-ready scripts", () => {
    for (const name of ["Ivern - Friend to All", "The List", "Fallen Feline"]) {
      expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
      expect(findCatalogCard(name), name).toBeDefined();
    }
    expect(CARD_SCRIPTS["Ivern - Friend to All"]!.asPlayed).toMatchObject({
      kind: "chooseName",
      options: ["Bird", "Cat", "Dog", "Poro"],
      persist: "tag",
    });
    expect(CARD_SCRIPTS["The List"]!.asPlayed).toMatchObject({
      kind: "chooseName",
      among: "tag",
      persist: "namedTag",
    });
    expect(CARD_SCRIPTS["Fallen Feline"]!.abilities[0]).toMatchObject({
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "chooseName", among: "spell", persist: "namedCard" },
    });
  });

  it("accepts grantTag/removeTag and named-card restriction in the effect schema", () => {
    expect(effectOpSchema.safeParse({ kind: "grantTag", tag: "Poro" }).success).toBe(true);
    expect(effectOpSchema.safeParse({ kind: "removeTag", tag: "Poro" }).success).toBe(true);
    expect(effectOpSchema.safeParse({ kind: "grantTag", tag: "" }).success).toBe(false);
    expect(
      effectOpSchema.safeParse({
        kind: "restriction",
        action: "playSpell",
        namedCard: true,
      }).success,
    ).toBe(true);
  });

  describe("Ivern - Friend to All", () => {
    function staged() {
      const game = makeGame(
        {
          p1: {
            hand: [Ivern.id],
            base: [bird.id, dog.id, Poro.id],
            mainDeck: Array<string>(10).fill(gust.id),
          },
          p2: { mainDeck: Array<string>(10).fill(gust.id) },
        },
        defs,
      );
      return game;
    }

    it("asks for one of Bird, Cat, Dog or Poro as you play it, and remembers the gained tag", () => {
      const game = staged();
      game.play(Ivern.id);
      const pending = game.state.pendingDecision!;
      expect(pending).toMatchObject({
        kind: "chooseName",
        seat: "p1",
        options: ["Bird", "Cat", "Dog", "Poro"],
        params: { among: "tag" },
      });
      // The opponent sees how many options there are, not which ones.
      expect(projectState(game.state, "p2").pendingDecision!.options).toEqual([
        null,
        null,
        null,
        null,
      ]);
      expect(decideOffersFor(game, "p1").sort()).toEqual(["Bird", "Cat", "Dog", "Poro"]);
      expect(decideOffersFor(game, "p2")).toEqual([]);
      expect(rejectionOf(() => game.decide("Dragon")).code).toBe("invalid_intent");

      game.decide("Cat");
      const [ivernId] = namedIn(game, "p1", "base", Ivern.id);
      expect(game.state.cards[ivernId!]!.addedTags).toEqual(["Cat"]);
      expect(tagsOf(game.state, game.defs, ivernId!, providers)).toEqual(["Ivern", "Ionia", "Cat"]);

      // Public: the opponent's projection carries the chosen tag.
      const view = projectState(game.state, "p2");
      expect(view.cards[ivernId!]!.addedTags).toEqual(["Cat"]);

      // The tag stays on the same object while it persists on the board.
      placeAt(game, 0, "p1", [ivernId!]);
      expect(game.state.cards[ivernId!]!.addedTags).toEqual(["Cat"]);
      expect(tagsOf(game.state, game.defs, ivernId!, providers)).toContain("Cat");
      assertConservation(game.state);
    });

    it("scores 1 point when it conquers or holds with all four tags among your units", () => {
      const game = staged();
      game.play(Ivern.id);
      game.decide("Cat");
      const [ivernId] = namedIn(game, "p1", "base", Ivern.id);
      const base = baseOf(game, "p1");
      const tagUnits = base.filter((id) =>
        [bird.id, dog.id, Poro.id].includes(game.state.cards[id]!.defId),
      );
      placeAt(game, 0, "p1", [ivernId!, ...tagUnits]);
      game.apply({ type: "endTurn", seat: "p1" });
      settle(game);
      game.apply({ type: "endTurn", seat: "p2" });
      settle(game);
      resolveAll(game);
      // 1 point for the Hold and 1 from Ivern.
      expect(game.state.players.p1.points).toBe(2);
    });

    it("does not score the extra point when one of the four tags is missing", () => {
      const game = makeGame(
        {
          p1: {
            hand: [Ivern.id],
            base: [bird.id, Poro.id],
            mainDeck: Array<string>(10).fill(gust.id),
          },
          p2: { mainDeck: Array<string>(10).fill(gust.id) },
        },
        defs,
      );
      game.play(Ivern.id);
      game.decide("Cat");
      const [ivernId] = namedIn(game, "p1", "base", Ivern.id);
      const tagUnits = baseOf(game, "p1").filter((id) =>
        [bird.id, Poro.id].includes(game.state.cards[id]!.defId),
      );
      placeAt(game, 0, "p1", [ivernId!, ...tagUnits]);
      game.apply({ type: "endTurn", seat: "p1" });
      settle(game);
      game.apply({ type: "endTurn", seat: "p2" });
      settle(game);
      resolveAll(game);
      expect(game.state.players.p1.points).toBe(1);
    });

    it("replays deterministically", () => {
      const run = () => {
        const game = staged();
        game.play(Ivern.id);
        game.decide("Dog");
        return hashState(game.state);
      };
      expect(run()).toBe(run());
    });
  });

  describe("The List", () => {
    it("names a tag as you play it, publicly, and only targets units with that tag", () => {
      const game = makeGame(
        { p1: { hand: [List.id], base: [Poro.id, Poro.id, Sergeant.id] } },
        defs,
      );
      game.play(List.id);
      const pending = game.state.pendingDecision!;
      expect(pending).toMatchObject({
        kind: "chooseName",
        seat: "p1",
        options: [],
        params: { among: "tag" },
      });
      expect(projectState(game.state, "p2").pendingDecision!.options).toEqual([]);
      expect(decideOffersFor(game, "p1")).toContain("Poro");
      expect(decideOffersFor(game, "p2")).toEqual([]);
      expect(rejectionOf(() => game.decide("   ")).code).toBe("invalid_intent");

      game.decide("Poro");
      const [listId] = namedIn(game, "p1", "base", List.id);
      expect(game.state.cards[listId!]!.namedTag).toBe("Poro");
      expect(projectState(game.state, "p2").cards[listId!]!.namedTag).toBe("Poro");

      const [poroId, otherPoroId] = namedIn(game, "p1", "base", Poro.id);
      const [sergeantId] = namedIn(game, "p1", "base", Sergeant.id);
      const beforePoro = getMight(game.state, game.defs, poroId!, providers);
      const beforeOther = getMight(game.state, game.defs, otherPoroId!, providers);
      const beforeSergeant = getMight(game.state, game.defs, sergeantId!, providers);

      game.apply({
        type: "activateAbility",
        seat: "p1",
        sourceId: listId!,
        abilityId: "giveNamedTagMinus2",
      });
      expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
      expect([...optionsOf(game)].sort()).toEqual([poroId!, otherPoroId!].sort());
      expect([...optionsOf(game)]).not.toContain(sergeantId);
      game.decide([poroId]);
      resolveAll(game);
      expect(getMight(game.state, game.defs, poroId!, providers)).toBe(beforePoro - 2);
      expect(getMight(game.state, game.defs, otherPoroId!, providers)).toBe(beforeOther);
      expect(getMight(game.state, game.defs, sergeantId!, providers)).toBe(beforeSergeant);
      assertConservation(game.state);
    });

    it("matches a tag gained by a card (addedTags), not only printed tags", () => {
      const game = makeGame({ p1: { hand: [List.id], base: [Sergeant.id, plain.id] } }, defs);
      game.play(List.id);
      game.decide("Cat");
      const [listId] = namedIn(game, "p1", "base", List.id);
      const [sergeantId] = namedIn(game, "p1", "base", Sergeant.id);
      const [plainId] = namedIn(game, "p1", "base", plain.id);
      game.edit((draft) => {
        draft.cards[sergeantId!]!.addedTags = ["Cat"];
      });
      const beforeSergeant = getMight(game.state, game.defs, sergeantId!, providers);
      const beforePlain = getMight(game.state, game.defs, plainId!, providers);
      game.apply({
        type: "activateAbility",
        seat: "p1",
        sourceId: listId!,
        abilityId: "giveNamedTagMinus2",
      });
      resolveAll(game);
      expect(getMight(game.state, game.defs, sergeantId!, providers)).toBe(beforeSergeant - 2);
      expect(getMight(game.state, game.defs, plainId!, providers)).toBe(beforePlain);
    });
  });

  describe("Fallen Feline", () => {
    function namedFeline() {
      const game = makeGame(
        {
          p1: { hand: [Feline.id], mainDeck: Array<string>(10).fill(gust.id) },
          p2: { hand: [bolt.id, gust.id], mainDeck: Array<string>(10).fill(gust.id) },
        },
        defs,
      );
      game.play(Feline.id);
      settle(game);
      expect(game.state.pendingDecision).toMatchObject({
        kind: "chooseName",
        seat: "p1",
        options: [],
        params: { among: "spell" },
      });
      expect(decideOffersFor(game, "p1")).toContain("Test Bolt");
      game.decide("Test Bolt");
      resolveAll(game);
      const [felineId] = namedIn(game, "p1", "base", Feline.id);
      return { game, felineId: felineId! };
    }

    it("names a spell when played, remembers it publicly and blocks it only at a battlefield", () => {
      const { game, felineId } = namedFeline();
      expect(game.state.cards[felineId]!.namedCard).toBe("Test Bolt");
      expect(projectState(game.state, "p2").cards[felineId]!.namedCard).toBe("Test Bolt");

      const [boltId] = namedIn(game, "p2", "hand", bolt.id);

      // At the Base: opponents can still play the named spell.
      game.apply({ type: "endTurn", seat: "p1" });
      settle(game);
      expect(() => game.apply({ type: "playCard", seat: "p2", cardId: boltId! })).not.toThrow();
      resolveAll(game);

      // At a battlefield: the named spell is blocked, another spell is not.
      const second = namedFeline();
      placeAt(second.game, 0, "p1", [second.felineId]);
      second.game.apply({ type: "endTurn", seat: "p1" });
      settle(second.game);
      const [bolt2] = namedIn(second.game, "p2", "hand", bolt.id);
      const [gust2] = namedIn(second.game, "p2", "hand", gust.id);
      expect(
        rejectionOf(() => second.game.apply({ type: "playCard", seat: "p2", cardId: bolt2! })).code,
      ).toBe("restricted");
      expect(() =>
        second.game.apply({ type: "playCard", seat: "p2", cardId: gust2! }),
      ).not.toThrow();
      resolveAll(second.game);
    });
  });

  describe("grantTag / removeTag effect ops", () => {
    const bearer: CardDefinition = {
      ...plainUnit("tag-bearer", "Tag Bearer"),
      abilities: [
        {
          id: "grantPoro",
          kind: "passive",
          effects: [
            {
              affects: "self",
              op: { kind: "grantTag", tag: "Poro" },
              duration: "whileSourceOnBoard",
            },
          ],
        },
      ],
    };
    const stripped: CardDefinition = {
      ...plainUnit("tag-stripped", "Tag Stripped", ["Poro"]),
      abilities: [
        {
          id: "removePoro",
          kind: "passive",
          effects: [
            {
              affects: "self",
              op: { kind: "removeTag", tag: "Poro" },
              duration: "whileSourceOnBoard",
            },
          ],
        },
      ],
    };
    const taggedDefs = defsOf(List, bearer, stripped, plain);

    it("adds and removes tags in the effective tag read used by filters", () => {
      const game = makeGame(
        { p1: { hand: [List.id], base: [bearer.id, bearer.id, stripped.id, plain.id] } },
        taggedDefs,
      );
      const [bearerId, otherBearerId] = namedIn(game, "p1", "base", bearer.id);
      const [strippedId] = namedIn(game, "p1", "base", stripped.id);
      const [plainId] = namedIn(game, "p1", "base", plain.id);
      expect(tagsOf(game.state, game.defs, bearerId!, providers)).toContain("Poro");
      expect(tagsOf(game.state, game.defs, strippedId!, providers)).not.toContain("Poro");
      game.play(List.id);
      game.decide("Poro");
      const [listId] = namedIn(game, "p1", "base", List.id);
      game.apply({
        type: "activateAbility",
        seat: "p1",
        sourceId: listId!,
        abilityId: "giveNamedTagMinus2",
      });
      expect([...optionsOf(game)].sort()).toEqual([bearerId!, otherBearerId!].sort());
      expect([...optionsOf(game)]).not.toContain(strippedId);
      expect([...optionsOf(game)]).not.toContain(plainId);
    });
  });
});
