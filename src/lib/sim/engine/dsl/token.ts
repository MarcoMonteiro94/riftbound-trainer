import type { Draft } from "immer";
import { addEffect } from "../layers";
import type { CardInstanceId, GameState } from "../types";
import type { StepEnv } from "./interpreter";
import type { KeywordInstance } from "./keyword";

/**
 * The tokens an effect can play or create as a unit or gear (the definitions are
 * `cards/tokens.ts`'s, which must cover every name). The scripts name them by this list.
 */
export const PLAYABLE_TOKEN_NAMES = [
  "Recruit",
  "Sprite",
  "Sand Soldier",
  "Mech",
  "Gold",
  "Bird",
  "Tentacle",
  "Shadow Clone",
] as const;

export type PlayableTokenName = (typeof PLAYABLE_TOKEN_NAMES)[number];

/** The definition id of the token called `name`. */
export function tokenDefinitionId(name: string): string {
  return `token:${name}`;
}

export function grantTokenKeywords(
  draft: Draft<GameState>,
  token: CardInstanceId,
  keywords: readonly KeywordInstance[],
  ctx: StepEnv["ctx"],
): void {
  for (const keyword of keywords) {
    addEffect(
      draft,
      ctx.defs,
      {
        sourceId: token,
        target: token,
        op: { kind: "grantKeyword", keyword },
        duration: "permanent",
      },
      ctx.rules.effectProviders,
    );
  }
}
