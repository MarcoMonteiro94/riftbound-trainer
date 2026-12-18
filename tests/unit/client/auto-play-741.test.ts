import { describe, expect, it } from "vitest";
import {
  autoPlayPreview,
  autoPlaySummary,
  createMatchController,
  createScenarioController,
  printedModes,
  SCENARIOS,
} from "@/lib/sim/client";
import type { IntentInput } from "@/lib/sim/engine";

const ROCKET_TEXT = [
  "[Repeat] :rb_energy_4::rb_rune_mind: (You may pay the additional cost to repeat this spell's effect, and may make different choices.)",
  "Choose one —Deal 4 to a unit in a base.Kill a gear.",
];

const play = (cardId: string): IntentInput => ({ type: "playCard", seat: "p1", cardId });

describe("printedModes (#741)", () => {
  it("splits the bullets the catalog prints with no separator", () => {
    expect(printedModes(ROCKET_TEXT, 2)).toEqual(["Deal 4 to a unit in a base.", "Kill a gear."]);
  });
  it("gives up when the count does not match or the card has no modes", () => {
    expect(printedModes(ROCKET_TEXT, 3)).toBeNull();
    expect(printedModes(["Deal 2 to a unit."], 1)).toBeNull();
  });
});

describe("autoPlayPreview (#741)", () => {
  it("shows the only viable mode and the own gear Rocket Barrage would kill", () => {
    const controller = createScenarioController("rocket-barrage-own-gear");
    const preview = autoPlayPreview(
      controller.getState(),
      controller.defs,
      controller.rules,
      play("c72"),
      ROCKET_TEXT,
    );
    expect(preview).toMatchObject({
      cardName: "Rocket Barrage",
      modes: [1],
      modeLabels: ["Kill a gear."],
      onlyFriendly: true,
    });
    expect(preview!.targets).toEqual([{ id: "c103", name: "Recurve Bow", friendly: true }]);
    expect(autoPlaySummary(preview!)).toBe("Rocket Barrage: Kill a gear → Recurve Bow (yours)");
  });

  it("is a dry run: nothing is played", () => {
    const controller = createScenarioController("rocket-barrage-own-gear");
    const before = controller.getState();
    autoPlayPreview(controller.getState(), controller.defs, controller.rules, play("c72"));
    expect(controller.getState()).toBe(before);
    expect(controller.getState().chain.items).toHaveLength(0);
  });

  it("falls back to 'Mode N' without printed text", () => {
    const controller = createScenarioController("rocket-barrage-own-gear");
    const preview = autoPlayPreview(
      controller.getState(),
      controller.defs,
      controller.rules,
      play("c72"),
    );
    expect(preview?.modeLabels).toEqual(["Mode 2"]);
  });

  it("offers nothing when the player still decides (a unit in a base makes both modes viable)", () => {
    const { config, defs } = SCENARIOS["rocket-barrage-own-gear"];
    const controller = createMatchController({
      config,
      defs,
      viewer: "p1",
      initialIntents: [
        { type: "mulligan", seat: "p1", cardIds: [] },
        { type: "mulligan", seat: "p2", cardIds: [] },
        { type: "startGame", seat: "p1" },
      ],
    });
    const state = controller.getState();
    const spell = state.players.p1.hand.find(
      (id) => defs[state.cards[id]!.defId]?.name === "Rocket Barrage",
    )!;
    expect(autoPlayPreview(state, controller.defs, controller.rules, play(spell))).toBeNull();
  });

  it("previews the play without Repeat when Repeat is payable, and the engine still offers it", () => {
    const { config, defs, intents } = SCENARIOS["rocket-barrage-own-gear"];
    const cheap = {
      ...defs,
      "a-rocket-barrage": {
        ...defs["a-rocket-barrage"]!,
        keywords: [{ id: "repeat" as const, value: { energy: 1 } }],
      },
    };
    const controller = createMatchController({
      config,
      defs: cheap,
      viewer: "p1",
      initialIntents: intents,
    });
    const preview = autoPlayPreview(controller.getState(), cheap, controller.rules, play("c72"));
    expect(preview).toMatchObject({ modes: [1], onlyFriendly: true });
    expect(controller.dispatch(play("c72")).ok).toBe(true);
    expect(controller.getState().pendingDecision).toMatchObject({
      kind: "yesNo",
      params: { keyword: "repeat" },
    });
  });

  it("returns null for a card that chooses nothing", () => {
    const controller = createScenarioController("rocket-barrage-own-gear");
    const unit = controller
      .legalIntents("p1")
      .find((intent) => intent.type === "playCard" && intent.cardId === "c90")!;
    expect(
      autoPlayPreview(controller.getState(), controller.defs, controller.rules, unit),
    ).toBeNull();
  });

  it("returns null when the play asks the target itself (Incinerate)", () => {
    const controller = createScenarioController("incinerate");
    const state = controller.getState();
    const card = state.players.p1.hand.find(
      (id) => controller.defs[state.cards[id]!.defId]?.name === "Incinerate",
    )!;
    expect(autoPlayPreview(state, controller.defs, controller.rules, play(card))).toBeNull();
  });
});
