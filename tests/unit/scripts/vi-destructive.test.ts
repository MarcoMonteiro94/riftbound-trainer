import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  getMight,
  hashState,
  keywordsOf,
  type CardInstanceId,
} from "@/lib/sim/engine";
import { findCatalogCard, hasRulesScript, cardRulesSupport } from "@/lib/sim/cards";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  toTrash,
  trashOf,
} from "./lot-316/helpers";

const vi = free("Vi - Destructive");
const other = free("Pit Crew");
const filler = free("Progress Day");
const defs = defsOf(vi, other, filler, def("Mind Rune"));

const providers = DEFAULT_RULES.effectProviders;

function named(
  game: ReturnType<typeof makeGame>,
  seat: "p1" | "p2",
  zone: "base" | "hand" | "trash",
  defId: string,
) {
  return namedIn(game, seat, zone, defId);
}

function activate(game: ReturnType<typeof makeGame>, source: CardInstanceId) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: source,
    abilityId: "recycleForMight",
  });
}

describe("Vi - Destructive: [Ganking]. Recycle 1 from your trash: Give me +1 Might this turn.", () => {
  it("is registered as Trainer-ready and has Ganking", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, vi.name)).toBe(true);
    expect(hasRulesScript(vi.name)).toBe(true);
    expect(cardRulesSupport(findCatalogCard(vi.name)!)).toBe(true);
    const game = makeGame({ p1: { base: [vi.id] } }, defs);
    const [unit] = named(game, "p1", "base", vi.id);
    expect(keywordsOf(game.state, game.defs, unit!, providers)).toContainEqual({ id: "ganking" });
  });

  it("recycles a card from the trash as the cost and gives +1 Might this turn", () => {
    const game = makeGame(
      { p1: { base: [vi.id], hand: [other.id], mainDeck: [filler.id, filler.id] } },
      defs,
    );
    const [unit] = named(game, "p1", "base", vi.id);
    const [recycled] = named(game, "p1", "hand", other.id);
    toTrash(game, recycled!, "p1");

    const activated = activate(game, unit!);
    expect(activated.events).toContainEqual({ kind: "recycled", seat: "p1", count: 1 });
    expect(trashOf(game, "p1")).toEqual([]);
    const bottom = game.state.players.p1.mainDeck.at(-1)!;
    expect(game.state.cards[bottom]!.defId).toBe(other.id);
    expect(getMight(game.state, game.defs, unit!, providers)).toBe(3);

    resolveAll(game);
    expect(getMight(game.state, game.defs, unit!, providers)).toBe(4);
  });

  it("asks which trash card to recycle when there is more than one", () => {
    const game = makeGame(
      { p1: { base: [vi.id], hand: [other.id, filler.id], mainDeck: [filler.id] } },
      defs,
    );
    const [unit] = named(game, "p1", "base", vi.id);
    const [firstOrig] = named(game, "p1", "hand", other.id);
    const [secondOrig] = named(game, "p1", "hand", filler.id);
    const first = toTrash(game, firstOrig!, "p1");
    const second = toTrash(game, secondOrig!, "p1");

    activate(game, unit!);
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseObjects",
      seat: "p1",
      params: { min: 1, max: 1 },
    });
    expect(game.state.pendingDecision!.options).toEqual([first, second]);
    answer(game, [second]);
    expect(trashOf(game, "p1")).toEqual([first]);
    expect(game.state.cards[game.state.players.p1.mainDeck.at(-1)!]!.defId).toBe(filler.id);
    resolveAll(game);
    expect(getMight(game.state, game.defs, unit!, providers)).toBe(4);
  });

  it("rejects the activation with no card in the trash", () => {
    const game = makeGame({ p1: { base: [vi.id], hand: [other.id] } }, defs);
    const [unit] = named(game, "p1", "base", vi.id);
    expect(rejectionOf(() => activate(game, unit!)).code).toBe("cannot_pay_cost");
  });

  it("rejects a choice that is not a card of the offered trash", () => {
    const game = makeGame({ p1: { base: [vi.id], hand: [other.id, filler.id, filler.id] } }, defs);
    const [unit] = named(game, "p1", "base", vi.id);
    const [first] = named(game, "p1", "hand", other.id);
    const [second, inHand] = named(game, "p1", "hand", filler.id);
    toTrash(game, first!, "p1");
    toTrash(game, second!, "p1");

    activate(game, unit!);
    const decision = game.state.pendingDecision!;
    const before = hashState(game.state);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "decide",
          seat: "p1",
          decisionId: decision.id,
          answer: [inHand!],
        }),
      ).code,
    ).toBe("invalid_intent");
    expect(hashState(game.state)).toBe(before);
  });

  it("replays deterministically", () => {
    const run = () => {
      const game = makeGame(
        { p1: { base: [vi.id], hand: [other.id, filler.id], mainDeck: [filler.id] } },
        defs,
      );
      const [unit] = named(game, "p1", "base", vi.id);
      const [firstOrig] = named(game, "p1", "hand", other.id);
      const [secondOrig] = named(game, "p1", "hand", filler.id);
      const first = toTrash(game, firstOrig!, "p1");
      toTrash(game, secondOrig!, "p1");
      activate(game, unit!);
      answer(game, [first]);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
