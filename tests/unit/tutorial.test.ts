import { describe, expect, it } from "vitest";
import {
  createMatchController,
  createTutorialController,
  createTutorialOpponent,
  tutorialConfig,
  tutorialDefs,
  tutorialStepOf,
  TUTORIAL_COMPLETE,
  TUTORIAL_STEPS,
  TUTORIAL_TOTAL,
  type ResumeHistory,
  type TutorialController,
} from "@/lib/sim/client";
import { createGame, DEFAULT_RULES } from "@/lib/sim/engine";

const defs = tutorialDefs();

function start(resume?: ResumeHistory): TutorialController {
  const base = createMatchController({
    config: tutorialConfig(),
    defs,
    viewer: "p1",
    ...(resume ? { resume } : {}),
  });
  const tutorial = createTutorialController(base);
  tutorial.attachBot("p2", createTutorialOpponent(), { botSeed: 1 });
  return tutorial;
}

/** Let the scripted opponent answer until it has nothing left to do. */
async function settle(tutorial: TutorialController) {
  for (let i = 0; i < 200; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (!tutorial.isBotThinking()) return;
  }
}

/** The player takes the first intent the step offers. */
async function playStep(tutorial: TutorialController) {
  const [intent] = tutorial.legalIntents("p1");
  expect(intent, `step ${TUTORIAL_STEPS[tutorial.getStep()]?.id} offers an action`).toBeDefined();
  expect(tutorial.dispatch(intent!)).toEqual({ ok: true });
  await settle(tutorial);
}

describe("guided tutorial (#688)", () => {
  it("plays the whole script: every step offers its action and the match ends scored", async () => {
    const tutorial = start();
    await settle(tutorial);
    const seen: string[] = [];
    let scoredBeforeEnd: readonly number[] = [];
    for (let guard = 0; guard < 60 && tutorial.getStep() < TUTORIAL_COMPLETE; guard++) {
      const step = TUTORIAL_STEPS[tutorial.getStep()]!;
      if (seen.at(-1) !== step.id) seen.push(step.id);
      if (step.id === "end3") {
        const { players } = tutorial.getState();
        scoredBeforeEnd = [players.p1.points, players.p2.points];
      }
      await playStep(tutorial);
    }
    expect(tutorial.getStep()).toBe(TUTORIAL_COMPLETE);
    expect(seen).toEqual(
      TUTORIAL_STEPS.map((step) => step.id).filter((id) => !id.startsWith("wait")),
    );
    // Conquer (T3), Hold (T5) and the combat Conquer (T5) against the opponent's Conquer (T4).
    expect(scoredBeforeEnd).toEqual([3, 1]);
    expect(tutorial.getState().turn.number).toBeGreaterThanOrEqual(6);
  });

  it("covers the issue's topics in order: runes, Base, Battlefield, Chain, combat, score, end turn", () => {
    const ids = TUTORIAL_STEPS.map((step) => step.id);
    const order = ["energy", "play", "move", "react", "resolve", "combat", "end3"];
    expect(order.map((id) => ids.indexOf(id))).toEqual(
      [...order.map((id) => ids.indexOf(id))].sort((a, b) => a - b),
    );
    expect(TUTORIAL_TOTAL).toBe(TUTORIAL_STEPS.length);
    for (const step of TUTORIAL_STEPS) {
      expect(step.zones.length, step.id).toBeGreaterThan(0);
      expect(step.title).toMatch(/^[A-Z]/);
    }
  });

  it("offers only the step's action and rejects anything else as restricted", async () => {
    const tutorial = start();
    await settle(tutorial);
    expect(TUTORIAL_STEPS[tutorial.getStep()]!.id).toBe("keep");
    expect(tutorial.legalIntents("p1").every((intent) => intent.type === "mulligan")).toBe(true);
    const hand = tutorial.getState().players.p1.hand;
    const mulligan = { type: "mulligan" as const, seat: "p1" as const, cardIds: [hand[0]!] };
    expect(tutorial.dispatch(mulligan)).toMatchObject({ ok: false, error: { code: "restricted" } });
    expect(tutorial.check({ type: "concede", seat: "p1" })).toMatchObject({ ok: false });
    expect(tutorial.dispatch({ type: "concede", seat: "p1" })).toMatchObject({
      ok: false,
      error: { code: "restricted" },
    });
    expect(tutorial.getStep()).toBe(0);
    // #1030: the scripted opponent already locked in its own mulligan in parallel.
    expect(tutorial.getLog().map((entry) => entry.intent)).toEqual([
      { type: "mulligan", seat: "p2", cardIds: [] },
    ]);
  });

  it("advances only on the right action: ending the turn early is refused", async () => {
    const tutorial = start();
    await settle(tutorial);
    await playStep(tutorial); // keep
    await playStep(tutorial); // start
    expect(TUTORIAL_STEPS[tutorial.getStep()]!.id).toBe("energy");
    expect(tutorial.legalIntents("p1").map((intent) => intent.type)).toEqual(
      expect.arrayContaining(["activateRune"]),
    );
    expect(tutorial.legalIntents("p1").some((intent) => intent.type === "endTurn")).toBe(false);
    expect(tutorial.dispatch({ type: "endTurn", seat: "p1" })).toMatchObject({ ok: false });
    expect(TUTORIAL_STEPS[tutorial.getStep()]!.id).toBe("energy");
  });

  it("has no undo: the script only moves forward", async () => {
    const tutorial = start();
    await settle(tutorial);
    await playStep(tutorial);
    expect(tutorial.canUndo()).toBe(false);
    expect(tutorial.undo()).toBe(false);
    expect(tutorial.getStep()).toBe(1);
  });

  it("resumes at the same step from the saved history", async () => {
    const tutorial = start();
    await settle(tutorial);
    while (TUTORIAL_STEPS[tutorial.getStep()]!.id !== "move") await playStep(tutorial);
    const saved = tutorial.exportHistory();
    const resumed = start(saved);
    await settle(resumed);
    expect(TUTORIAL_STEPS[resumed.getStep()]!.id).toBe("move");
    expect(resumed.getState().seq).toBe(tutorial.getState().seq);
    expect(
      tutorialStepOf(createGame(tutorialConfig(), defs, DEFAULT_RULES), resumed.getLog(), defs),
    ).toBe(resumed.getStep());
  });
});
