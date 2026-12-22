import { describe, expect, it } from "vitest";
import {
  applyIntent,
  createGame,
  type CardInstanceId,
  type GameConfigInput,
  type GameState,
  type Intent,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import {
  deckCardsFromList,
  deriveMatchHistoryDetails,
  resolveDeckChoice,
  validateMatchHistoryDetailsInput,
} from "@/lib/sim/online";

const annie = await resolveDeckChoice({ kind: "starter", id: "annie" });
const garen = await resolveDeckChoice({ kind: "starter", id: "garen" });
const defs = { ...annie.defs, ...garen.defs };
const deckLists = { p1: annie.list, p2: garen.list };
const MATCH_ID = "12345678-1234-4234-8234-123456789abc";

function names(state: GameState, ids: readonly string[]): string[] {
  return ids.map((id) => defs[state.cards[id as CardInstanceId]!.defId]!.name);
}

function handNames(state: GameState, seat: Seat): string[] {
  return names(state, state.players[seat].hand);
}

function apply(state: GameState, input: IntentInput, intents: Intent[]): GameState {
  const result = applyIntent(state, input, defs);
  intents.push(result.intent);
  return result.state;
}

interface SetupOptions {
  readonly seed?: number;
  readonly auto?: boolean;
  readonly p1Pick?: number;
  readonly p2Pick?: number;
  readonly orderChoice?: "first" | "second";
  readonly p1Return?: readonly number[];
  readonly p2Return?: readonly number[];
  readonly endTurns?: number;
  readonly concedeSeat?: Seat;
}

function play(options: SetupOptions = {}) {
  const config: GameConfigInput =
    options.auto === true
      ? { seed: options.seed ?? 7, mode: "duel", players: { p1: annie.config, p2: garen.config } }
      : {
          seed: options.seed ?? 7,
          mode: "duel",
          players: { p1: annie.config, p2: garen.config },
          setup: "interactive",
        };
  const intents: Intent[] = [];
  let state = createGame(config, defs);
  let coinWinner: Seat | null = null;
  if (options.auto !== true) {
    state = apply(
      state,
      { type: "chooseBattlefield", seat: "p1", index: options.p1Pick ?? 0 },
      intents,
    );
    state = apply(
      state,
      { type: "chooseBattlefield", seat: "p2", index: options.p2Pick ?? 0 },
      intents,
    );
    coinWinner = state.setup!.coinWinner!;
    state = apply(
      state,
      { type: "chooseTurnOrder", seat: coinWinner, order: options.orderChoice ?? "first" },
      intents,
    );
  }
  const opening = { p1: handNames(state, "p1"), p2: handNames(state, "p2") };
  const openingIds = { p1: [...state.players.p1.hand], p2: [...state.players.p2.hand] };
  const p1ReturnIds = (options.p1Return ?? []).map((index) => openingIds.p1[index]!);
  const p2ReturnIds = (options.p2Return ?? []).map((index) => openingIds.p2[index]!);
  const returned = {
    p1: names(state, p1ReturnIds),
    p2: names(state, p2ReturnIds),
  };
  state = apply(state, { type: "mulligan", seat: "p1", cardIds: p1ReturnIds }, intents);
  state = apply(state, { type: "mulligan", seat: "p2", cardIds: p2ReturnIds }, intents);
  const kept = { p1: handNames(state, "p1"), p2: handNames(state, "p2") };
  const firstPlayer = state.turn.firstPlayer;
  state = apply(state, { type: "startGame", seat: firstPlayer }, intents);
  for (let turn = 0; turn < (options.endTurns ?? 0); turn += 1) {
    state = apply(state, { type: "endTurn", seat: state.turn.turnPlayer }, intents);
  }
  state = apply(state, { type: "concede", seat: options.concedeSeat ?? "p1" }, intents);
  const details = deriveMatchHistoryDetails({
    matchId: MATCH_ID,
    config,
    defs,
    intents,
    state,
    deckLists,
  });
  return { config, state, intents, details, opening, returned, kept, coinWinner, firstPlayer };
}

describe("match history details derivation (#1282)", () => {
  it("derives first player via chooseTurnOrder, 1 turn, scores, battlefields and deck snapshot", () => {
    const run = play({
      p1Pick: 1,
      p2Pick: 2,
      orderChoice: "second",
      p1Return: [0, 2],
      p2Return: [],
      concedeSeat: "p1",
    });
    expect(run.coinWinner).not.toBeNull();
    expect(run.firstPlayer).toBe(run.coinWinner === "p1" ? "p2" : "p1");
    expect(run.details).toMatchObject({
      matchId: MATCH_ID,
      firstPlayer: run.firstPlayer,
      turns: 1,
      p1Score: 0,
      p2Score: 0,
      p1Battlefield: annie.list.battlefields[1],
      p2Battlefield: garen.list.battlefields[2],
      p1OpeningHand: run.opening.p1,
      p2OpeningHand: run.opening.p2,
      p1MulliganReturned: run.returned.p1,
      p2MulliganReturned: [],
      p1HandKept: run.kept.p1,
      p2HandKept: run.kept.p2,
    });
    expect(run.details.p1OpeningHand).toHaveLength(4);
    expect(run.details.p1MulliganReturned).toEqual([run.opening.p1[0], run.opening.p1[2]]);
    expect(run.details.p1HandKept).toHaveLength(4);
    expect(run.details.p2HandKept).toEqual(run.opening.p2);
    expect(run.details.p1DeckCards).toEqual(deckCardsFromList(annie.list));
    expect(run.details.p2DeckCards).toEqual(deckCardsFromList(garen.list));
    const main = run.details.p1DeckCards.filter((card) => card.section === "main");
    const runes = run.details.p1DeckCards.filter((card) => card.section === "rune");
    const battlefields = run.details.p1DeckCards.filter((card) => card.section === "battlefield");
    expect(main.find((card) => card.cardName === "Annie - Stubborn")?.copies).toBe(2);
    expect(runes.reduce((total, card) => total + card.copies, 0)).toBe(12);
    expect(battlefields).toEqual(
      [...annie.list.battlefields].sort().map((cardName) => ({
        section: "battlefield",
        cardName,
        copies: 1,
      })),
    );
    expect(() => validateMatchHistoryDetailsInput(run.details)).not.toThrow();
  });

  it("covers a keep-hand match with no mulligan cards returned", () => {
    const run = play({ p1Return: [], p2Return: [], concedeSeat: "p2" });
    expect(run.details.p1MulliganReturned).toEqual([]);
    expect(run.details.p2MulliganReturned).toEqual([]);
    expect(run.details.p1HandKept).toEqual(run.opening.p1);
    expect(run.details.p2HandKept).toEqual(run.opening.p2);
    expect(run.details.turns).toBe(1);
  });

  it("counts turns played before a concession on turn 2", () => {
    const run = play({ endTurns: 1, concedeSeat: "p1" });
    expect(run.state.turn.number).toBe(2);
    expect(run.details.turns).toBe(2);
    expect(run.details.firstPlayer).toBe(run.firstPlayer);
    expect(run.details.p1Score).toBe(run.state.players.p1.points);
    expect(run.details.p2Score).toBe(run.state.players.p2.points);
  });

  it("derives an automatic setup (no interactive picks) and handles a concession during setup", () => {
    const auto = play({ auto: true, p1Return: [1], p2Return: [3] });
    expect(auto.details.firstPlayer).toBe(auto.firstPlayer);
    expect(auto.details.p1MulliganReturned).toEqual([auto.opening.p1[1]]);
    expect(auto.details.p2MulliganReturned).toEqual([auto.opening.p2[3]]);
    expect(auto.details.p1OpeningHand).toHaveLength(4);
    expect(auto.details.p1HandKept).toHaveLength(4);

    const config: GameConfigInput = {
      seed: 7,
      mode: "duel",
      players: { p1: annie.config, p2: garen.config },
      setup: "interactive",
    };
    const state = createGame(config, defs);
    const conceded = applyIntent(state, { type: "concede", seat: "p2" }, defs).state;
    const intents = [{ type: "concede", seat: "p2" } as const];
    const details = deriveMatchHistoryDetails({
      matchId: MATCH_ID,
      config,
      defs,
      intents, // only the concede happened during setup
      state: conceded,
      deckLists,
    });
    expect(details).toMatchObject({
      firstPlayer: conceded.turn.firstPlayer,
      turns: 0,
      p1Score: 0,
      p2Score: 0,
      p1Battlefield: null,
      p2Battlefield: null,
      p1OpeningHand: null,
      p2OpeningHand: null,
      p1MulliganReturned: null,
      p2MulliganReturned: null,
      p1HandKept: null,
      p2HandKept: null,
    });
    expect(details.p1DeckCards).toEqual(deckCardsFromList(annie.list));
  });
});
