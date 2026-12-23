/**
 * Testes da issue #1359 compartilhados pelos dois builds do Immer: o de
 * desenvolvimento (normal) e o de produção (carregado pelo `vi.mock` do teste
 * de produção). O caminho `dry` do `finalizeOrAsk` lia campos internos que o
 * build de produção renomeia; os dois builds têm de dar o mesmo resultado.
 */

import { describe, expect, it } from "vitest";
import { botInput, botRng, heuristicBot } from "@/lib/sim/ai";
import { catalogDeck, catalogMatch } from "@/lib/sim/cards";
import {
  applyIntent,
  checkIntent,
  createGame,
  DEFAULT_RULES,
  IllegalIntentError,
  legalIntents,
  SEATS,
  type CardDefinition,
  type CardDefinitionMap,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { DECK_DEFS } from "@/lib/sim/client/fixtures/decks";
import { buildState } from "./fixtures/build-state";

const TRUSTED = { trusted: true } as const;

const TWO_CHOICES: CardDefinition = {
  id: "two-choice-spell",
  name: "Two Choice Spell",
  type: "spell",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "first" },
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "second" },
      { kind: "deal", target: { bound: "first" }, amount: 1 },
      { kind: "deal", target: { bound: "second" }, amount: 1 },
    ],
  },
};

const TWO_CHOICE_DEFS: CardDefinitionMap = { ...DECK_DEFS, [TWO_CHOICES.id]: TWO_CHOICES };

/** Partidas geradas do catálogo: 8201 tem a escolha dupla (chooseObjects) e 8205 uma escolha yesNo antes de outra. */
const GENERATED_GAMES = [
  { seed: 8201, p1: "Rengar - Pridestalker", p2: "Ambessa - Matriarch of War" },
  { seed: 8203, p1: "Master Yi - Wuju Bladesman", p2: "Jayce - Defender of Tomorrow" },
  { seed: 8205, p1: "Diana - Scorn of the Moon", p2: "Evelynn - Agony's Embrace" },
] as const;

function describeError(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

function registerTwoChoiceTests(build: string): void {
  it(`answers a card with two choices the same in the dry and normal paths (${build} Immer)`, () => {
    const base = buildState({
      p1: { hand: [TWO_CHOICES.id] },
      p2: { base: ["b-unit-1", "b-unit-2"] },
    });
    const cardId = base.players.p1.hand[0]!;
    const play: IntentInput = { type: "playCard", seat: "p1", cardId };
    const first = applyIntent(base, play, TWO_CHOICE_DEFS, DEFAULT_RULES);
    const firstDecision = first.state.pendingDecision;
    expect(firstDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const firstAnswer: IntentInput = {
      type: "decide",
      seat: "p1",
      decisionId: firstDecision!.id,
      answer: [firstDecision!.options[0]!],
    };

    const dry = checkIntent(first.state, firstAnswer, TWO_CHOICE_DEFS, DEFAULT_RULES, TRUSTED);
    const normal = checkIntent(first.state, firstAnswer, TWO_CHOICE_DEFS, DEFAULT_RULES);
    expect(dry).toEqual({ ok: true });
    expect(normal).toEqual(dry);

    const answered = applyIntent(first.state, firstAnswer, TWO_CHOICE_DEFS, DEFAULT_RULES);
    const secondDecision = answered.state.pendingDecision;
    expect(secondDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect(secondDecision!.id).not.toBe(firstDecision!.id);
    const secondAnswer: IntentInput = {
      type: "decide",
      seat: "p1",
      decisionId: secondDecision!.id,
      answer: [secondDecision!.options[0]!],
    };
    expect(
      checkIntent(answered.state, secondAnswer, TWO_CHOICE_DEFS, DEFAULT_RULES, TRUSTED),
    ).toEqual({ ok: true });
    const finished = applyIntent(answered.state, secondAnswer, TWO_CHOICE_DEFS, DEFAULT_RULES);
    expect(finished.state.pendingDecision).toBeNull();
  });
}

/** Joga uma partida gerada conferindo o `check` seco contra o `apply` real em cada passo. */
function playGeneratedGame(game: (typeof GENERATED_GAMES)[number], failures: string[]): void {
  const label = `seed ${game.seed} (${game.p1} x ${game.p2})`;
  const first = catalogDeck(game.p1, game.seed);
  const second = catalogDeck(game.p2, game.seed + 1);
  const { config, defs } = catalogMatch(game.seed, first, second);
  let state: GameState = createGame(config, defs, DEFAULT_RULES);
  let steps = 0;

  while (state.status.kind !== "finished" && steps < 2_000) {
    let legal: Record<Seat, IntentInput[]>;
    try {
      legal = {
        p1: legalIntents(state, "p1", defs, DEFAULT_RULES, TRUSTED),
        p2: legalIntents(state, "p2", defs, DEFAULT_RULES, TRUSTED),
      };
    } catch (error) {
      failures.push(`${label} step ${steps}: legalIntents threw ${describeError(error)}`);
      return;
    }
    const acting = SEATS.filter((seat) => legal[seat].some((intent) => intent.type !== "concede"));
    if (
      acting.length === 2 &&
      (state.turn.phase === "battlefield" || state.turn.phase === "mulligan")
    ) {
      acting.splice(1);
    }
    const seat = acting[0];
    if (acting.length !== 1 || seat === undefined) {
      failures.push(`${label} step ${steps}: expected one acting seat, got [${acting.join(", ")}]`);
      return;
    }
    const intent = heuristicBot.choose(
      botInput(state, seat, defs, {
        rng: botRng(game.seed, seat, state.seq),
        rules: DEFAULT_RULES,
        legal: legal[seat],
      }),
    );

    let dryOk: boolean;
    let dryCode: string | undefined;
    try {
      const dry = checkIntent(state, intent, defs, DEFAULT_RULES, TRUSTED);
      dryOk = dry.ok;
      dryCode = dry.ok ? undefined : dry.error.code;
    } catch (error) {
      failures.push(
        `${label} step ${steps} ${intent.type}: dry check threw ${describeError(error)}`,
      );
      return;
    }

    let appliedOk: boolean;
    let applyCode: string | undefined;
    let next: GameState | undefined;
    try {
      next = applyIntent(state, intent, defs, DEFAULT_RULES).state;
      appliedOk = true;
    } catch (error) {
      if (error instanceof IllegalIntentError) {
        appliedOk = false;
        applyCode = error.code;
      } else {
        failures.push(`${label} step ${steps} ${intent.type}: apply threw ${describeError(error)}`);
        return;
      }
    }
    if (dryOk !== appliedOk || dryCode !== applyCode) {
      failures.push(
        `${label} step ${steps} ${intent.type}: dry ${dryOk ? "ok" : dryCode} != apply ${appliedOk ? "ok" : applyCode}`,
      );
      return;
    }
    if (!appliedOk || next === undefined) {
      failures.push(`${label} step ${steps} ${intent.type}: a legal intent was rejected`);
      return;
    }
    state = next;
    steps += 1;
  }
  if (state.status.kind !== "finished") {
    failures.push(`${label}: unfinished after ${steps} steps`);
  }
}

function registerDryCheckPropertyTest(build: string): void {
  it(`in generated matches the dry check agrees with apply and never throws InternalEngineError (${build} Immer)`, () => {
    const failures: string[] = [];
    for (const game of GENERATED_GAMES) playGeneratedGame(game, failures);
    expect(failures).toEqual([]);
  }, 120_000);
}

export function registerIssue1359Suite(build: string): void {
  describe(`issue #1359 (${build} Immer)`, () => {
    registerTwoChoiceTests(build);
    registerDryCheckPropertyTest(build);
  });
}
