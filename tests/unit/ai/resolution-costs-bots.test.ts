import { describe, expect, it } from "vitest";
import { playMatch, randomBot } from "@/lib/sim/ai";
import { paidCostOf } from "@/lib/sim/engine/decision-kinds";
import { applyIntent, createGame } from "@/lib/sim/engine";
import { game, R } from "../engine/fixtures/hand-game";

/**
 * #1400: 60 partidas aleatórias com as cartas que pagam na resolução. O bot só
 * escolhe entre os intents legais: um "yes" sem pagamento válido lança, e uma
 * pergunta sem saída trava (nenhum assento com jogada).
 */
const P1 = {
  legend: "Sett - The Boss",
  deck: [
    "Portable Portal",
    "Guards!",
    "Blood Rose",
    "Pit Rookie",
    "Cull the Weak",
    "Dancing Grenade",
    "Vanguard Sergeant",
    "Daring Poro",
  ],
  runes: [R.body, R.order, R.fury],
  fields: "Emperor's Dais",
};
const P2 = {
  deck: [
    "Bullet Time",
    "Hextech Anomaly",
    "Ancient Henge",
    "Reckless Innovator",
    "Unlicensed Armory",
    "Rebuttal",
    "Vanguard Sergeant",
    "Daring Poro",
  ],
  runes: [R.chaos, R.mind, R.body],
  fields: "Altar of Blood",
};

describe("bots pay resolution costs (#1400)", () => {
  it("finishes 60 random matches, paying with runes along the way", () => {
    const g = game(P1, P2);
    let paid = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const config = { ...g.config, seed };
      const match = playMatch(
        config,
        g.defs,
        { p1: randomBot, p2: randomBot },
        {
          maxSteps: 3000,
          botSeed: seed,
        },
      );
      expect(match.finished, `seed ${seed}`).toBe(true);
      let state = createGame(config, g.defs);
      for (const intent of match.log) {
        const decision = state.pendingDecision;
        if (intent.type === "decide" && decision && intent.payWith?.length) {
          if (paidCostOf(decision, intent.answer)) paid += 1;
        }
        state = applyIntent(state, intent, g.defs, undefined, { trusted: true }).state;
      }
    }
    expect(paid).toBeGreaterThan(50);
  }, 600_000);
});
