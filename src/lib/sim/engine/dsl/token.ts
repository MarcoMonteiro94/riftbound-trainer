import type { Draft } from "immer";
import { isOnBoard } from "../damage";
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
  "Reflection",
] as const;

export type PlayableTokenName = (typeof PLAYABLE_TOKEN_NAMES)[number];

/** The definition id of the token called `name`. */
export function tokenDefinitionId(name: string): string {
  return `token:${name}`;
}

/** 446: replace the token's printed traits with a snapshot of another unit's
 * copyable traits. A unit that is already a copy supplies its current definition.
 * Returns whether the target received the copy (false when either side is not a
 * unit on the board anymore).
 */
export function copyUnitTraits(
  draft: Draft<GameState>,
  token: CardInstanceId,
  model: CardInstanceId | undefined,
  ctx: StepEnv["ctx"],
): boolean {
  if (model === undefined || !isOnBoard(draft, model) || !isOnBoard(draft, token)) return false;
  const defId = draft.cards[model]!.defId;
  if (ctx.defs[defId]?.type === "unit" && ctx.defs[draft.cards[token]!.defId]?.type === "unit") {
    draft.cards[token]!.defId = defId;
    return true;
  }
  return false;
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
