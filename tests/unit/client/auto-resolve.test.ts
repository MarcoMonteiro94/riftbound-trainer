import { describe, expect, it } from "vitest";
import { createMatchController, type MatchController } from "@/lib/sim/client";
import { SCRIPTED_DEFS, scriptedDuelConfig } from "@/lib/sim/client/fixtures/scripted-decks";
import type { IntentInput, Seat } from "@/lib/sim/engine";

/** Gatilhos obrigatórios próprios sem clique de Resolve (#641). */

const play = (c: MatchController, seat: Seat, defId: string): IntentInput | undefined =>
  c
    .legalIntents(seat)
    .find(
      (i) =>
        i.type === "playCard" &&
        c.getState().cards[i.cardId as keyof ReturnType<MatchController["getState"]>["cards"]]
          ?.defId === defId,
    );

/** Anda a partida até p1 jogar a unidade com gatilho; devolve quando o gatilho entra na chain. */
function reachTrigger(c: MatchController): void {
  for (let guard = 0; guard < 400; guard += 1) {
    const top = c.getState().chain.items.at(-1);
    if (top?.origin === "triggered") return;
    const seat = (["p1", "p2"] as const).find((s) =>
      c.legalIntents(s).some((i) => i.type !== "concede"),
    )!;
    const legal = c.legalIntents(seat).filter((i) => i.type !== "concede");
    const intent =
      legal.find((i) => i.type === "mulligan" && i.cardIds.length === 0) ??
      (seat === "p1" ? play(c, seat, "s-a-trigger-unit") : undefined) ??
      legal.find((i) => i.type === "activateRune") ??
      legal.find((i) => i.type === "startGame") ??
      legal.find((i) => i.type === "passPriority") ??
      legal.find((i) => i.type === "endTurn") ??
      legal[0]!;
    expect(c.dispatch(intent).ok).toBe(true);
  }
  throw new Error("no trigger reached");
}

const make = (autoResolveTriggers?: boolean) =>
  createMatchController({
    config: scriptedDuelConfig(11),
    defs: SCRIPTED_DEFS,
    viewer: "p1",
    ...(autoResolveTriggers === undefined ? {} : { autoResolveTriggers }),
  });

describe("auto-resolve of your own mandatory triggers (#641)", () => {
  it("is off by default: the trigger waits for your pass", () => {
    const c = make();
    reachTrigger(c);
    const { chain } = c.getState();
    expect(chain.items).toHaveLength(1);
    expect(chain.priority).toBe("p1");
    expect(c.getAutoResolveTriggers()).toBe(false);
  });

  it("passes for you when you hold Priority over your lone trigger", () => {
    const c = make(true);
    reachTrigger(c);
    const { chain } = c.getState();
    expect(chain.items).toHaveLength(1);
    // O passe do p1 já saiu: o p2 decide se responde ou deixa resolver.
    expect(chain.priority).toBe("p2");
    expect(chain.passes).toEqual(["p1"]);
    expect(c.dispatch({ type: "passPriority", seat: "p2" }).ok).toBe(true);
    expect(c.getState().chain.items).toHaveLength(0);
  });

  it("can be switched at runtime", () => {
    const c = make(false);
    c.setAutoResolveTriggers(true);
    expect(c.getAutoResolveTriggers()).toBe(true);
    reachTrigger(c);
    expect(c.getState().chain.priority).toBe("p2");
  });

  it("stops once the chain is empty: no extra pass without a trigger", () => {
    const c = make(true);
    reachTrigger(c);
    c.dispatch({ type: "passPriority", seat: "p2" });
    const before = c.getLog().length;
    expect(c.getState().chain.items).toHaveLength(0);
    expect(c.getLog()).toHaveLength(before);
  });

  it("keeps the automatic pass inside the undo step of the play that caused it", () => {
    const c = make(true);
    reachTrigger(c);
    const pass = c.getLog().at(-1)!;
    expect(pass.intent).toMatchObject({ type: "passPriority", seat: "p1" });
    const stepsBefore = c.getHistory().total;
    expect(c.undo()).toBe(true);
    // Desfaz a jogada e o passe juntos: a chain volta a não ter o gatilho, sem reabrir sozinho.
    expect(c.getState().chain.items).toHaveLength(0);
    expect(c.getHistory().total).toBe(stepsBefore);
    expect(c.canRedo()).toBe(true);
  });
});
