import { describe, expect, it } from "vitest";
import { createScenarioController } from "@/lib/sim/client/scenarios";
import { cardInstanceId, projectState, type IntentInput } from "@/lib/sim/engine";

// Issue #605: the whole Hide -> Facedown -> play-from-Facedown flow, through the
// controller the board uses (same legal intents, same projection).
type HideIntent = Extract<IntentInput, { type: "hide" }>;
type PlayIntent = Extract<IntentInput, { type: "playCard" }>;

const hideIntent = (intents: readonly IntentInput[]): HideIntent | undefined =>
  intents.find((intent): intent is HideIntent => intent.type === "hide");

describe("hidden-card scenario", () => {
  it("offers Hide for the Hidden card at the controlled battlefield", () => {
    const controller = createScenarioController("hidden-card");
    const hide = hideIntent(controller.legalIntents("p1"));
    expect(hide).toBeDefined();
    expect(hide!.battlefieldId).toBe("c5");
  });

  it("pays only Hide's [A] (811.1.a): one rune recycled, none exhausted for the card's own cost", () => {
    const controller = createScenarioController("hidden-card");
    const runes = () => {
      const state = controller.getState();
      return {
        inBase: state.players.p1.base.length,
        exhausted: state.players.p1.base.filter((id) => state.cards[id]!.exhausted).length,
      };
    };
    const before = runes();
    expect(controller.dispatch(hideIntent(controller.legalIntents("p1"))!).ok).toBe(true);
    const after = runes();
    expect(after.inBase).toBe(before.inBase - 1);
    expect(after.exhausted).toBe(before.exhausted);
  });

  it("hides the card: the controller sees it, the opponent only a hidden handle", () => {
    const controller = createScenarioController("hidden-card");
    const hide = hideIntent(controller.legalIntents("p1"))!;
    const hiddenDefId = controller.getState().cards[cardInstanceId(hide.cardId)]!.defId;
    expect(controller.dispatch(hide).ok).toBe(true);
    const state = controller.getState();
    const faceId = state.battlefields.find((bf) => bf.card === "c5")!.facedown!;
    expect(faceId).not.toBe(hide.cardId);
    expect(state.cards[faceId]?.defId).toBe(hiddenDefId);

    const own = projectState(state, "p1");
    expect(own.cards[faceId]?.defId).toBe(hiddenDefId);
    const theirs = projectState(state, "p2");
    expect(theirs.cards[faceId]?.defId).not.toBe(hiddenDefId);
  });

  it("cannot be played from the Facedown Zone the turn it was hidden, but can on a later turn", () => {
    const controller = createScenarioController("hidden-card");
    controller.dispatch(hideIntent(controller.legalIntents("p1"))!);
    const faceId = controller.getState().battlefields.find((bf) => bf.card === "c5")!.facedown!;
    const fromFacedown = (seat: "p1" | "p2") =>
      controller
        .legalIntents(seat)
        .find(
          (intent): intent is PlayIntent => intent.type === "playCard" && intent.cardId === faceId,
        );
    expect(fromFacedown("p1")).toBeUndefined();

    expect(controller.dispatch({ type: "endTurn", seat: "p1" }).ok).toBe(true);
    expect(controller.dispatch({ type: "endTurn", seat: "p2" }).ok).toBe(true);
    const play = fromFacedown("p1");
    expect(play).toBeDefined();

    const spent = (s: ReturnType<typeof controller.getState>) =>
      s.players.p1.base.filter((id) => s.cards[id]!.exhausted && s.cards[id]!.defId !== "a-unit-2")
        .length;
    const before = spent(controller.getState());
    expect(controller.dispatch(play!).ok).toBe(true);
    const after = controller.getState();
    expect(after.battlefields.find((bf) => bf.card === "c5")!.facedown).toBeNull();
    // The base cost is ignored (811.1.b): no rune was spent to play it.
    expect(spent(after)).toBe(before);
  });
});
