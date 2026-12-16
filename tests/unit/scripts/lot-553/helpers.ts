export * from "../lot-481/helpers";

import type { CardDefinitionMap } from "@/lib/sim/engine";
import type { Decision } from "../lot-331/helpers";
import { driveWith, makeGame } from "../lot-481/helpers";

/**
 * Like `makeGame`, but the Bomb token definition already carries its script
 * traits (`TOKEN_DEFINITIONS`); strip them before the harness merges scripts so
 * the deploy and deathknell keywords are not duplicated.
 */
export function makeGame553(
  setup: Parameters<typeof makeGame>[0],
  definitions: CardDefinitionMap,
  extraScripts: readonly unknown[] = [],
) {
  const bomb = definitions["token:Bomb"];
  const defs =
    bomb === undefined
      ? definitions
      : { ...definitions, "token:Bomb": { ...bomb, keywords: undefined, abilities: undefined } };
  return makeGame(setup, defs, extraScripts);
}

export interface SettleOptions {
  readonly yes?: boolean;
  readonly objects?: (options: readonly string[], decision: Decision) => readonly string[];
  readonly mode?: string;
  readonly location?: string;
}

/** Answers the decisions of a play/ability and passes Priority until settled. */
export function settlePlay(game: ReturnType<typeof makeGame553>, options: SettleOptions = {}) {
  driveWith(game, (decision) => {
    if (decision.kind === "yesNo") return options.yes ?? true;
    if (decision.kind === "chooseObjects") {
      const opts = decision.options as readonly string[];
      if (options.objects !== undefined) return [...options.objects(opts, decision)];
      const min = (decision.params.min as number | undefined) ?? 1;
      const count = Math.max(min, opts.length > 0 && min === 0 ? 1 : min);
      return [...opts.slice(0, Math.min(count, opts.length))];
    }
    if (decision.kind === "chooseMode") {
      if (options.mode !== undefined) return [options.mode];
      return [String(decision.options[0])];
    }
    if (decision.kind === "chooseLocation") {
      if (options.location !== undefined) return options.location;
      return String(decision.options[0]);
    }
    if (decision.kind === "chooseOption") return String(decision.options[0]);
    if (decision.kind === "choosePlayer") return String(decision.options[0]);
    if (decision.kind === "chooseNumber") return (decision.params.min as number) ?? 0;
    if (decision.kind === "orderItems") return [...(decision.options as string[])];
    if (decision.kind === "distribute") {
      const targets = decision.options as string[];
      const total = decision.params.total as number;
      const each = Math.floor(total / targets.length);
      const out: Record<string, number> = {};
      targets.forEach((id, index) => {
        out[id] = each + (index === 0 ? total - each * targets.length : 0);
      });
      return out;
    }
    if (decision.kind === "chooseTopOrBottom") return "Top";
    if (decision.kind === "chooseCostComponent") return "Energy";
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}
