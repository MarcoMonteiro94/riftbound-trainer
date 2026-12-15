import { expect } from "vitest";
import type { Game } from "../lot-387/helpers";

export * from "../lot-387/helpers";

/** Answers the pending `yesNo` with `yes` when it is a legal option, else with the only legal answer. */
export function decideYesNo(game: Game, yes: boolean): boolean {
  const decision = game.state.pendingDecision;
  expect(decision).toMatchObject({ kind: "yesNo" });
  const options = (decision as { options?: readonly boolean[] }).options;
  const answer = options !== undefined && !options.includes(yes) ? !yes : yes;
  game.decide(answer);
  return answer;
}
