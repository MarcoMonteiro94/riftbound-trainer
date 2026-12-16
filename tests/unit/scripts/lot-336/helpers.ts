export * from "../lot-331/helpers";

import { DEFAULT_RULES, getMight, type CardInstanceId, type Seat } from "@/lib/sim/engine";
import type { Game } from "../lot-331/helpers";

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
