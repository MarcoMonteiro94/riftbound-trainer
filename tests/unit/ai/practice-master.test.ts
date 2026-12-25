/** #1500: o Master do Play vs Bot joga com o planejador de turno. */
import { describe, expect, it } from "vitest";
import {
  botInput,
  botRng,
  CLASSIC_MASTER,
  createArenaBot,
  createBot,
  createPracticeBot,
  heuristicBot,
  playMatch,
  poolFromConfig,
  type Bot,
  type BotInput,
} from "@/lib/sim/ai";
import { toWireInput, type BotWorkerRequest } from "@/lib/sim/client/bot-protocol";
import { createBotWorkerHost } from "@/lib/sim/client/bot-worker-host";
import { TOURNAMENT_DECKS, tournamentDeckConfig, tournamentDeckDefinitions } from "@/lib/sim/cards";
import { DECK_DEFS, duelConfigF2 } from "@/lib/sim/client/fixtures/decks";
import { applyIntent, createGame, legalIntents, SEATS, type GameState } from "@/lib/sim/engine";

const config = duelConfigF2(5);
const options = { pool: poolFromConfig(config), defs: DECK_DEFS };

/** As primeiras decisões com escolha de uma partida de heurísticos. */
function decisions(count: number): BotInput[] {
  let state: GameState = createGame(config, DECK_DEFS);
  const out: BotInput[] = [];
  for (let step = 0; step < 200 && out.length < count; step++) {
    const legal = {
      p1: legalIntents(state, "p1", DECK_DEFS),
      p2: legalIntents(state, "p2", DECK_DEFS),
    };
    const seat = SEATS.find((s) => legal[s].some((intent) => intent.type !== "concede"))!;
    const input = botInput(state, seat, DECK_DEFS, {
      rng: botRng(5, seat, state.seq),
      legal: legal[seat],
    });
    const main = state.turn.phase === "main" && legal[seat].length > 2;
    if (main && state.pendingDecision === null) out.push(input);
    state = applyIntent(state, heuristicBot.choose(input), DECK_DEFS).state;
  }
  return out;
}

const choices = (bot: Bot, inputs: readonly BotInput[]) => inputs.map((input) => bot.choose(input));

describe("createPracticeBot (#1500)", () => {
  const inputs = decisions(4);

  it("keeps Easy, Normal and Hard as they were", () => {
    for (const level of ["facil", "normal", "dificil"] as const) {
      expect(choices(createPracticeBot(level, 3, options), inputs)).toEqual(
        choices(createBot(level, 3, options), inputs),
      );
    }
  }, 60_000);

  it("plays Master with the turn planner and not with the classic search", () => {
    const master = createPracticeBot("mestre", 3, options);
    expect(master.name).toBe("mestre");
    expect("lastDecision" in master).toBe(true);
    for (const input of inputs) expect(input.legal).toContainEqual(master.choose(input));
  }, 60_000);

  it("needs the card pool and definitions on Master", () => {
    expect(() => createPracticeBot("mestre", 3)).toThrow(/card pool/);
    expect(() => createPracticeBot("mestre", 1.5, options)).toThrow(/seed/);
  });

  it("gives the classic Master its own name for the measurement tools", () => {
    expect(CLASSIC_MASTER).toBe("mestre-classic");
    expect(choices(createArenaBot(CLASSIC_MASTER, 3, options), inputs)).toEqual(
      choices(createBot("mestre", 3, options), inputs),
    );
    expect(createArenaBot(CLASSIC_MASTER, 3, options).name).toBe(CLASSIC_MASTER);
    expect("lastDecision" in createArenaBot("mestre", 3, options)).toBe(true);
  }, 60_000);
});

describe("bot worker: Master (#1500)", () => {
  it("keeps one bot per level for the match, so the planner reuses its plan", () => {
    const made: string[] = [];
    const host = createBotWorkerHost({
      createBot: (level, seed, botOptions) => {
        made.push(level);
        return createPracticeBot(level, seed ?? 0, botOptions);
      },
    });
    host.handle({ type: "init", defs: DECK_DEFS, pool: options.pool, seed: 3 });
    for (const [id, input] of decisions(3).entries()) {
      const request: BotWorkerRequest = {
        type: "choose",
        id,
        level: "mestre",
        input: toWireInput(input, false),
      };
      expect(host.handle(request)?.type).toBe("intent");
    }
    expect(made).toEqual(["mestre"]);
    // Uma partida nova (`init`) começa com um bot novo.
    host.handle({ type: "init", defs: DECK_DEFS, pool: options.pool, seed: 3 });
    host.handle({
      type: "choose",
      id: 9,
      level: "mestre",
      input: toWireInput(decisions(1)[0]!, false),
    });
    expect(made).toEqual(["mestre", "mestre"]);
  }, 60_000);

  it.each(TOURNAMENT_DECKS.map((deck) => [deck.id, deck] as const))(
    "finishes a match on the tournament deck %s",
    (_, deck) => {
      const defs = tournamentDeckDefinitions(deck);
      const seatConfig = tournamentDeckConfig(deck);
      const match = {
        seed: 31,
        mode: "duel" as const,
        players: { p1: seatConfig, p2: seatConfig },
      };
      // Teto curto: a cobertura é das decisões e do fim da partida, não da força.
      const master = createPracticeBot("mestre", 1, {
        pool: poolFromConfig(match),
        defs,
        now: () => performance.now(),
        timeLimitMs: 40,
      });
      const result = playMatch(match, defs, { p1: master, p2: heuristicBot }, { maxSteps: 2_000 });
      expect(result.finished).toBe(true);
    },
    120_000,
  );
});
