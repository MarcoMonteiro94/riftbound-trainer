import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, resolveAll, settle, type Game } from "./helpers";

const sivir = free("Sivir - Battle Mistress");
const rune = def("Mind Rune");
const gust = free("Gust");
const sergeant = free("Vanguard Sergeant");
const vengeance = free("Vengeance");

const wipe = {
  id: "wipeEnemies",
  name: "wipeEnemies",
  type: "spell" as const,
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect: {
    kind: "kill" as const,
    target: { type: "unit" as const, controller: "enemy" as const },
  },
};
const defs = defsOf(sivir, rune, gust, sergeant, vengeance, wipe);

const goldTokens = (game: Game) =>
  game.state.players.p1.base.filter((id) => {
    const card = game.state.cards[id]!;
    return card.token === true && game.defs[card.defId]?.name === "Gold";
  });

describe("Sivir - Battle Mistress", () => {
  it("is registered with both triggered abilities", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Sivir - Battle Mistress")).toBe(true);
    expect(CARD_SCRIPTS["Sivir - Battle Mistress"]!.abilities).toHaveLength(2);
  });

  it("may exhaust to play a Gold gear token exhausted when its controller recycles a rune", () => {
    const game = makeGame(
      {
        p1: { legend: sivir.id, runes: [rune.id], mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    const [runeId] = namedIn(game, "p1", "base", rune.id);
    const [sivirId] = namedIn(game, "p1", "legendZone", sivir.id);
    game.apply({
      type: "activateRune",
      seat: "p1",
      runeId: runeId!,
      ability: "recycle",
    });
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    game.decide(true);
    resolveAll(game);
    expect(game.state.cards[sivirId!]!.exhausted).toBe(true);
    const gold = goldTokens(game);
    expect(gold).toHaveLength(1);
    expect(game.state.cards[gold[0]!]).toMatchObject({ token: true, exhausted: true });
    expect(game.defs[game.state.cards[gold[0]!]!.defId]!.type).toBe("gear");
  });

  it("does not trigger when the rune is exhausted instead of recycled, or on decline", () => {
    const game = makeGame(
      {
        p1: { legend: sivir.id, runes: [rune.id], mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    const [runeId] = namedIn(game, "p1", "base", rune.id);
    const [sivirId] = namedIn(game, "p1", "legendZone", sivir.id);
    game.apply({ type: "activateRune", seat: "p1", runeId: runeId!, ability: "exhaust" });
    settle(game);
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.cards[sivirId!]!.exhausted).toBe(false);

    game.edit((draft) => {
      draft.cards[runeId!]!.exhausted = false;
    });
    game.apply({ type: "activateRune", seat: "p1", runeId: runeId!, ability: "recycle" });
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    game.decide(false);
    resolveAll(game);
    expect(goldTokens(game)).toHaveLength(0);
    expect(game.state.cards[sivirId!]!.exhausted).toBe(false);
  });

  it("does not trigger when the opponent recycles a rune or pays its cost while exhausted", () => {
    const game = makeGame(
      {
        p1: { legend: sivir.id, runes: [rune.id, rune.id] },
        p2: { runes: [rune.id] },
      },
      defs,
    );
    const [sivirId] = namedIn(game, "p1", "legendZone", sivir.id);
    const [enemyRune] = namedIn(game, "p2", "base", rune.id);
    const mine = namedIn(game, "p1", "base", rune.id);
    game.edit((draft) => {
      draft.chain.priority = "p2";
    });
    game.apply({ type: "activateRune", seat: "p2", runeId: enemyRune!, ability: "recycle" });
    settle(game);
    expect(game.state.pendingDecision).toBeNull();

    game.edit((draft) => {
      draft.cards[sivirId!]!.exhausted = true;
      draft.chain.priority = "p1";
    });
    game.apply({ type: "activateRune", seat: "p1", runeId: mine[0]!, ability: "recycle" });
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", options: [false] });
  });

  it("readies when one or more enemy units die, not when a friendly unit dies", () => {
    const game = makeGame(
      {
        p1: { legend: sivir.id, hand: [wipe.id] },
        p2: { base: [sergeant.id, sergeant.id] },
      },
      defs,
    );
    const [sivirId] = namedIn(game, "p1", "legendZone", sivir.id);
    game.edit((draft) => {
      draft.cards[sivirId!]!.exhausted = true;
    });
    game.play(wipe.id);
    resolveAll(game);
    expect(namedIn(game, "p2", "trash", sergeant.id)).toHaveLength(2);
    expect(game.state.cards[sivirId!]!.exhausted).toBe(false);

    const friendlyGame = makeGame(
      {
        p1: { legend: sivir.id, hand: [vengeance.id], base: [sergeant.id] },
      },
      defs,
    );
    const [sivir2] = friendlyGame.state.players.p1.legendZone;
    friendlyGame.edit((draft) => {
      draft.cards[sivir2!]!.exhausted = true;
    });
    friendlyGame.play(vengeance.id);
    if (friendlyGame.state.pendingDecision)
      friendlyGame.decide([namedIn(friendlyGame, "p1", "base", sergeant.id)[0]!]);
    resolveAll(friendlyGame);
    expect(namedIn(friendlyGame, "p1", "trash", sergeant.id)).toHaveLength(1);
    expect(friendlyGame.state.cards[sivir2!]!.exhausted).toBe(true);
  });
});
