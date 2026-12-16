export * from "../lot-330/helpers";

import { DEFAULT_RULES, getMight, type CardInstanceId, type Seat } from "@/lib/sim/engine";
import type { Game } from "../lot-330/helpers";

const providers = DEFAULT_RULES.effectProviders;

export const mightOf = (game: Game, id: CardInstanceId): number =>
  getMight(game.state, game.defs, id, providers);

export function setPool(
  game: Game,
  energy: number,
  power: Partial<Record<"fury" | "chaos" | "body" | "order" | "calm" | "mind", number>> = {},
  seat: Seat = "p1",
) {
  game.edit((draft) => {
    draft.runePools[seat].energy = energy;
    for (const domain of ["fury", "chaos", "body", "order", "calm", "mind"] as const) {
      const amount = power[domain];
      if (amount !== undefined) draft.runePools[seat].power[domain] = amount;
    }
  });
}

export function withBuff(game: Game, id: CardInstanceId, count = 1) {
  game.edit((draft) => {
    draft.cards[id]!.counters = { ...(draft.cards[id]!.counters ?? {}), buff: count };
  });
}

/** Answers pending decisions with `answer` until the chain settles. */
export function driveWith(
  game: Game,
  answer: (decision: NonNullable<Game["state"]["pendingDecision"]>) => unknown,
): void {
  for (let guard = 0; guard < 160; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      game.decide(answer(decision));
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    return;
  }
  throw new Error("The chain did not settle");
}
