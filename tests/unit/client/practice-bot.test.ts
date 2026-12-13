import { describe, expect, it } from "vitest";
import type { IntentInput } from "@/lib/sim/engine";
import {
  createBotRunner,
  createMatchController,
  createPacedRunner,
  practiceConfig,
  DEFAULT_PRACTICE_DECKS,
  type MatchController,
} from "@/lib/sim/client";
import { DECK_DEFS } from "@/lib/sim/client/fixtures/decks";

/** O humano passivo do E2E: mantém a mão, inicia e só encerra o turno / passa. */
function passiveMove(controller: MatchController): IntentInput | null {
  const legal = controller.legalIntents("p1").filter((intent) => intent.type !== "concede");
  return (
    legal.find((i) => i.type === "mulligan" && i.cardIds.length === 0) ??
    legal.find((i) => i.type === "startGame") ??
    legal.find((i) => i.type === "endTurn") ??
    legal.find((i) => i.type === "passPriority") ??
    legal.find((i) => i.type === "passFocus") ??
    legal[0] ??
    null
  );
}

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function botMatch(seed: number) {
  const controller = createMatchController({
    config: practiceConfig(seed, DEFAULT_PRACTICE_DECKS),
    defs: DECK_DEFS,
    viewer: "p1",
  });
  const runner = createPacedRunner(createBotRunner("heuristic", { defs: DECK_DEFS }), {
    skip: () => true,
  });
  const detach = controller.attachBot("p2", runner, { botSeed: seed });
  return { controller, runner, detach };
}

/** Passa pelo mulligan e pelos turnos do bot até o Main do humano. */
async function toHumanMain(controller: MatchController): Promise<void> {
  for (let i = 0; i < 400; i++) {
    const { phase, turnPlayer } = controller.getState().turn;
    if (phase === "main" && turnPlayer === "p1") return;
    const move = passiveMove(controller);
    if (move) controller.dispatch(move);
    else await tick();
  }
  throw new Error("never reached the human's Main phase");
}

/** Joga pelo humano até ele não ter o que fazer (a vez é do bot) ou a partida acabar. */
async function play(controller: MatchController, maxSteps = 4000): Promise<number> {
  let steps = 0;
  while (controller.getState().status.kind !== "finished" && steps < maxSteps) {
    const move = passiveMove(controller);
    if (move === null) {
      if (!controller.isBotThinking()) break;
      await tick();
      continue;
    }
    expect(controller.dispatch(move).ok).toBe(true);
    steps++;
  }
  return steps;
}

describe("the bot opponent in practice", () => {
  it("answers the human's end of turn and hands the turn back", async () => {
    const { controller, runner } = botMatch(1);
    await toHumanMain(controller);
    const state = controller.getState();
    expect(state.turn.turnPlayer).toBe("p1");
    controller.dispatch({ type: "endTurn", seat: "p1" });
    await toHumanMain(controller);
    expect(controller.getState().turn.turnPlayer).toBe("p1");
    expect(controller.getState().turn.number).toBeGreaterThan(state.turn.number);
    expect(controller.getLog().some((entry) => entry.intent.seat === "p2")).toBe(true);
    runner.dispose();
  }, 30_000);

  it("a whole game against a human who only ends the turn ends with the bot winning", async () => {
    const { controller, runner } = botMatch(1);
    for (let i = 0; i < 50 && controller.getState().status.kind !== "finished"; i++) {
      await play(controller);
      await tick();
    }
    const status = controller.getState().status;
    expect(status.kind).toBe("finished");
    if (status.kind === "finished") expect(status.winner).toBe("p2");
    runner.dispose();
  }, 120_000);

  it("undo goes back to before the last human intent, bot replies included", async () => {
    const { controller, runner } = botMatch(1);
    await toHumanMain(controller);
    controller.dispatch({ type: "endTurn", seat: "p1" });
    await toHumanMain(controller);
    const log = controller.getLog();
    const lastHuman = log.findLastIndex((entry) => entry.intent.seat === "p1");
    expect(log.slice(lastHuman + 1).some((entry) => entry.intent.seat === "p2")).toBe(true);
    const expected = controller.getLog().slice(0, lastHuman);
    expect(controller.undo()).toBe(true);
    // The log is back to the prefix before that intent: the bot's replies went with it.
    expect(controller.getLog().map((e) => e.intent)).toEqual(expected.map((e) => e.intent));
    runner.dispose();
  }, 60_000);
});
