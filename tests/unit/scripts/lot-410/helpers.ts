export * from "../lot-325/helpers";

import { legalIntents, type IntentInput } from "@/lib/sim/engine";
import type { Game } from "../lot-325/helpers";

/** The canonical `decide` intent `legalIntents` offers for `value` (with its `payWith`). */
export function answerOffer(game: Game, value: unknown) {
  const decision = game.state.pendingDecision;
  if (decision === null) throw new Error("There is no pending decision");
  const key = (candidate: unknown) =>
    JSON.stringify(Array.isArray(candidate) ? [...candidate].sort() : candidate);
  const offer = legalIntents(game.state, decision.seat, game.defs).find(
    (intent): intent is Extract<IntentInput, { type: "decide" }> =>
      intent.type === "decide" && key(intent.answer) === key(value),
  );
  if (!offer) throw new Error(`No legal answer ${JSON.stringify(value)}`);
  return offer;
}
