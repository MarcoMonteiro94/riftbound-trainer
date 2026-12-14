/**
 * Caminho rápido do `legalIntents` e do `applyIntent` (#126, `{ trusted: true }`).
 *
 * O caminho rápido só pode mudar o custo, nunca o resultado: em todo passo de
 * partidas `randomBot` × `randomBot` ele devolve a mesma lista, na mesma
 * ordem, e o `applyIntent` trusted dá o mesmo estado (mesmo `hashState`) e os
 * mesmos eventos. O intent de fora continua passando pelo parse Zod: a opção
 * não é o default.
 */

import { describe, expect, it } from "vitest";
import {
  applyIntent,
  checkIntent,
  hashState,
  isIllegalIntentError,
  legalIntents,
  SEATS,
  type CardDefinitionMap,
  type GameConfigInput,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { DECK_DEFS, duelConfigF2 } from "@/lib/sim/client/fixtures/decks";
import { SCRIPTED_DEFS, scriptedDuelConfig } from "@/lib/sim/client/fixtures/scripted-decks";
import { playRandom } from "./fixtures/rollout";

const TRUSTED = { trusted: true } as const;
const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);
/** The probes are slower than the lists: one step in this many (they still cover every phase). */
const PROBE_EVERY = 3;

/** Intents de qualquer tipo para os dois assentos: a maioria ilegal, para comparar o veredito. */
function probes(state: GameState): IntentInput[] {
  const out: IntentInput[] = [];
  for (const seat of SEATS) {
    out.push(
      { type: "endTurn", seat },
      { type: "passPriority", seat },
      { type: "passFocus", seat },
    );
    out.push({ type: "startGame", seat }, { type: "concede", seat });
    for (const cardId of state.players[seat].hand) out.push({ type: "playCard", seat, cardId });
    for (const unit of state.players[seat].base) {
      out.push({
        type: "standardMove",
        seat,
        unitIds: [unit],
        destination: { kind: "base", seat },
      });
    }
  }
  return out;
}

interface Tally {
  steps: number;
  intents: number;
  probes: number;
  finished: boolean;
}

/**
 * Joga `config` com `randomBot` e confere, a cada passo, o caminho rápido contra o normal:
 * a lista de cada assento, o veredito de cada intent (legal ou não, com o mesmo código) e o
 * resultado do `applyIntent`.
 */
function compareOverMatch(
  config: GameConfigInput,
  defs: CardDefinitionMap,
  seed: number,
  maxSteps: number,
  applyAll: boolean,
): Tally {
  const tally: Tally = { steps: 0, intents: 0, probes: 0, finished: false };
  // The driver runs on the fast lists (the acting seat's, `legal`), which are checked below.
  const final = playRandom(
    config,
    defs,
    seed,
    maxSteps,
    ({ state, seat: acting, legal, pick }) => {
      tally.steps += 1;
      for (const seat of SEATS) {
        const normal = legalIntents(state, seat, defs);
        const fast = seat === acting ? legal : legalIntents(state, seat, defs, undefined, TRUSTED);
        expect(fast, `step ${state.seq}, ${seat}`).toEqual(normal);
      }
      // O veredito do dry run rápido (sem settle) é o do normal, também para o que é ilegal.
      for (const intent of state.seq % PROBE_EVERY === 0 ? probes(state) : []) {
        const normal = checkIntent(state, intent, defs);
        const fast = checkIntent(state, intent, defs, undefined, TRUSTED);
        expect(fast.ok, `step ${state.seq}, ${JSON.stringify(intent)}`).toBe(normal.ok);
        if (!normal.ok && !fast.ok) expect(fast.error.code).toBe(normal.error.code);
        tally.probes += 1;
      }
      const toApply = applyAll ? legal : [pick];
      for (const intent of toApply) {
        const normal = applyIntent(state, intent, defs);
        const fast = applyIntent(state, intent, defs, undefined, TRUSTED);
        expect(hashState(fast.state), `hash, step ${state.seq}, ${JSON.stringify(intent)}`).toBe(
          hashState(normal.state),
        );
        expect(fast.events).toEqual(normal.events);
        // Um intent do engine já é a forma canônica: o trusted o devolve como veio.
        expect(fast.intent).toEqual(normal.intent);
        tally.intents += 1;
      }
    },
    true,
  );
  tally.finished = final.status.kind === "finished";
  return tally;
}

describe("the fast path gives the same results as the normal one (#126)", () => {
  it("legalIntents: the same list in the same order, every step of 20 randomBot matches", () => {
    let steps = 0;
    for (const seed of SEEDS) {
      const tally = compareOverMatch(duelConfigF2(seed), DECK_DEFS, seed, 200, false);
      expect(tally.finished, `seed ${seed} must cover a complete match`).toBe(true);
      steps += tally.steps;
    }
    // The matches are long enough to cover mulligans, Showdowns, Combat and the end of the game.
    expect(steps).toBeGreaterThan(1200);
  }, 300_000);

  it("applyIntent: the same hashState and events for every legal intent of those steps", () => {
    // `compareOverMatch` applies every legal intent of the acting seat at each step.
    for (const seed of [7]) {
      const tally = compareOverMatch(duelConfigF2(seed), DECK_DEFS, seed, 300, true);
      expect(tally.intents).toBeGreaterThan(tally.steps);
    }
  }, 120_000);

  it("holds with card scripts: triggers, abilities and decisions", () => {
    for (const seed of [11, 12, 13]) {
      const tally = compareOverMatch(scriptedDuelConfig(seed), SCRIPTED_DEFS, seed, 120, false);
      expect(tally.steps).toBeGreaterThan(50);
    }
  }, 300_000);
});

describe("the strict path is still the default (#126)", () => {
  const defs = DECK_DEFS;
  const seat: Seat = "p1";
  // The match after the mulligans, in the First Player's Main Phase.
  let state: GameState | undefined;
  playRandom(duelConfigF2(3), defs, 3, 60, (step) => {
    if (state === undefined && step.state.turn.phase === "main") state = step.state;
  });
  const main = state!;
  const endTurn = legalIntents(main, main.turn.turnPlayer, defs).find(
    (intent) => intent.type === "endTurn",
  )!;

  it("parses the intent with Zod: an unknown field is dropped, a malformed intent is rejected", () => {
    const withExtra = { ...endTurn, extra: 1 } as IntentInput;
    expect("extra" in applyIntent(main, withExtra, defs).intent).toBe(false);
    const malformed = { type: "endTurn", seat: "p3" } as unknown as IntentInput;
    expect(() => applyIntent(main, malformed, defs)).toThrowError(/Invalid intent/);
    const verdict = checkIntent(main, malformed, defs);
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.error.code).toBe("invalid_intent");
  });

  it("only the explicit option skips the parse (the intent comes back as it came)", () => {
    const withExtra = { ...endTurn, extra: 1 } as IntentInput;
    expect(applyIntent(main, withExtra, defs, undefined, TRUSTED).intent).toBe(withExtra);
  });

  it("a trusted illegal intent is rejected with the same code", () => {
    const other: Seat = main.turn.turnPlayer === seat ? "p2" : "p1";
    const illegal: IntentInput = { type: "endTurn", seat: other };
    const codeOf = (options?: { trusted: true }) => {
      try {
        applyIntent(main, illegal, defs, undefined, options);
      } catch (error) {
        if (isIllegalIntentError(error)) return error.code;
        throw error;
      }
      return null;
    };
    expect(codeOf()).not.toBeNull();
    expect(codeOf(TRUSTED)).toBe(codeOf());
  });

  it("the input state is never changed, and the fast result is a different object", () => {
    const before = hashState(main);
    const result = applyIntent(main, endTurn, defs, undefined, TRUSTED);
    expect(hashState(main)).toBe(before);
    expect(result.state).not.toBe(main);
    legalIntents(main, main.turn.turnPlayer, defs, undefined, TRUSTED);
    expect(hashState(main)).toBe(before);
  });
});
