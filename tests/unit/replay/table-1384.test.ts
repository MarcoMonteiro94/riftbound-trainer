/**
 * #1384: `changesTable` contra a projeção visível dos dois assentos (o replay
 * mostra as duas mãos), e os marcos de ponto contra o placar final. A
 * comparação daqui não usa o código do replay: é a projeção inteira menos a
 * lista abaixo do que nunca aparece na mesa.
 */
import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  keywordsOf,
  projectState,
  resolveMight,
  SEATS,
  type CardDefinitionMap,
  type GameState,
} from "@/lib/sim/engine";
import { loadReplayTimeline, type ReplayPointMark } from "@/lib/sim/replay";
import { recordedMatch } from "./support/matches";

const MATCHES = 20;

const HIDDEN_FROM_TABLE: readonly string[] = [
  "seq",
  "rng",
  "nextInstance",
  "nextTimestamp",
  // Priority, decisões, Cleanups e gatilhos à espera.
  "pendingTasks",
  "pendingDecision",
  "pendingTriggers",
  "resolving",
  // Histórico do turno e regras à espera: a mesa não desenha. O que eles
  // mudam (Might, keywords) é comparado abaixo.
  "scoredThisTurn",
  "conqueredThisTurn",
  "finalizedThisTurn",
  "activatedAbilitiesThisTurn",
  "unitDeathsThisTurn",
  "unitDeathsDuringBeginningThisTurn",
  "turnCounters",
  "replacements",
  "effects",
  "delayed",
  "linked",
  "abilityUses",
  "lastCombat",
];

const HIDDEN_FROM_CARD: readonly string[] = [
  "damageBy",
  "lastDamage",
  "timestamp",
  "movesThisTurn",
  "attachedTurn",
  "hiddenOnTurn",
];

function omit(value: object, keys: readonly string[]) {
  return Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));
}

function visible(state: GameState, defs: CardDefinitionMap): string {
  const views = SEATS.map((seat) => {
    const view = projectState(state, seat);
    // Dos decks a mesa mostra só a contagem, mesmo quando o dono já viu uma carta.
    // A mão do outro também: aberta, ela vem da visão do dono; aqui só mudaria
    // quem já a viu (reveals), o que não muda a mesa do replay.
    const closed = new Set<string>(
      SEATS.flatMap((s) => [
        ...view.players[s].mainDeck,
        ...view.players[s].runeDeck,
        ...(s === seat ? [] : view.players[s].hand),
      ]),
    );
    const { showdown, turn, chain } = view;
    return {
      ...omit(view, HIDDEN_FROM_TABLE),
      chain: chain.items,
      turn: [turn.number, turn.turnPlayer, turn.phase],
      // O excesso de dano só serve a gatilhos; a mesa não mostra.
      showdown: showdown && {
        ...showdown,
        combat: showdown.combat && omit(showdown.combat, ["excessDamage"]),
      },
      players: SEATS.map((s) => ({
        ...view.players[s],
        mainDeck: view.players[s].mainDeck.length,
        runeDeck: view.players[s].runeDeck.length,
        hand: s === seat ? view.players[s].hand : view.players[s].hand.length,
      })),
      cards: Object.values(view.cards)
        .filter((card) => !closed.has(card.id))
        .map((card) => omit(card, HIDDEN_FROM_CARD)),
    };
  });
  const board = SEATS.flatMap((seat) => state.players[seat].base)
    .concat(state.battlefields.flatMap((bf) => [...bf.units, ...bf.gear]))
    .map((id) => [
      id,
      resolveMight(state, defs, id, DEFAULT_RULES.effectProviders).effective,
      keywordsOf(state, defs, id, DEFAULT_RULES.effectProviders),
    ]);
  return JSON.stringify([views, board]);
}

function diff(a: string, b: string, label: string) {
  const walk = (x: unknown, y: unknown, path: string): void => {
    if (JSON.stringify(x) === JSON.stringify(y)) return;
    if (x === null || y === null || typeof x !== "object" || typeof y !== "object") {
      console.log(label, path, JSON.stringify(x), "->", JSON.stringify(y));
      return;
    }
    for (const key of new Set([...Object.keys(x), ...Object.keys(y)]))
      walk((x as never)[key], (y as never)[key], `${path}.${key}`);
  };
  walk(JSON.parse(a), JSON.parse(b), "");
}

describe("replay table changes and point marks (#1384)", () => {
  it(`never marks a step that changes the table as still, over ${MATCHES} matches`, async () => {
    const legends = new Set<string>();
    const decks = new Set<string>();
    let steps = 0;
    let still = 0;
    let holds = 0;
    for (let index = 0; index < MATCHES; index += 1) {
      const game = await recordedMatch(
        210_000 + index * 20,
        index % 2 === 0 ? "heuristic" : "random",
      );
      for (const legend of game.legends) legends.add(legend);
      for (const seat of SEATS) decks.add(JSON.stringify(game.replay.deckLists[seat]));
      const timeline = loadReplayTimeline(game.replay, { viewer: "p1" });
      expect(timeline.status).toBe("ok");

      const missed: number[] = [];
      let before = visible(timeline.stateAt(0), game.defs);
      for (const step of timeline.steps.slice(1)) {
        const after = visible(timeline.stateAt(step.index), game.defs);
        if (after !== before && !step.changesTable) {
          missed.push(step.index);
          if (process.env.DUMP) diff(before, after, `${game.seed}:${step.index} ${step.type}`);
        }
        before = after;
        steps += 1;
        if (!step.changesTable) still += 1;
      }
      expect(missed, `seed ${game.seed}`).toEqual([]);

      const marks = timeline.marks.filter((mark): mark is ReplayPointMark => "points" in mark);
      const total = { p1: 0, p2: 0 };
      for (const mark of marks) {
        total[mark.seat] += mark.points;
        expect(mark.score[mark.seat], `seed ${game.seed} step ${mark.step}`).toBe(total[mark.seat]);
      }
      expect(total, `seed ${game.seed}`).toEqual(timeline.steps.at(-1)!.score);
      holds += marks.filter((mark) => mark.kind === "hold").length;
    }
    console.log(
      `changesTable: ${MATCHES} matches, ${decks.size} decks, ${legends.size} legends, ` +
        `${steps} steps, ${still} still, ${holds} Hold marks`,
    );
    expect(decks.size).toBeGreaterThanOrEqual(20);
    expect(still).toBeGreaterThan(0);
    expect(holds).toBeGreaterThan(0);
  }, 400_000);

  it("says whose each line is and which card it names first", async () => {
    const game = await recordedMatch(210_000, "heuristic");
    const timeline = loadReplayTimeline(game.replay, { viewer: "p1", spectator: true });
    const lines = timeline.steps.flatMap((step) => step.lines);
    const played = lines.filter((line) => / played /.test(line.text));
    expect(played.length).toBeGreaterThan(0);
    for (const line of played) {
      expect(line.seat).toBe(line.text.startsWith("Marco") ? "p1" : "p2");
      expect(line.text).toContain(line.card!.name);
      expect(game.defs[line.card!.defId!]!.name).toBe(line.card!.name);
    }
    expect(lines.some((line) => line.card === null)).toBe(true);
  }, 60_000);
});
