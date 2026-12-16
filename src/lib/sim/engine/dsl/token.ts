import type { Draft } from "immer";
import { isOnBoard } from "../damage";
import { addEffect } from "../layers";
import { ATTACHED_DURATION, type CopyDuration } from "./duration";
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
  "Bomb",
  "Ionian",
  "Scrap",
] as const;

export type PlayableTokenName = (typeof PLAYABLE_TOKEN_NAMES)[number];

/** Battlefield tokens an effect can add to or put in place of a battlefield (170). */
export const BATTLEFIELD_TOKEN_NAMES = ["Brush", "Baron Pit"] as const;

export type BattlefieldTokenName = (typeof BATTLEFIELD_TOKEN_NAMES)[number];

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
  options: { readonly duration?: CopyDuration; readonly sourceId?: CardInstanceId } = {},
): boolean {
  if (model === undefined || !isOnBoard(draft, model) || !isOnBoard(draft, token)) return false;
  const defId = draft.cards[model]!.defId;
  const currentDefId = draft.cards[token]!.defId;
  if (ctx.defs[defId]?.type !== "unit" || ctx.defs[currentDefId]?.type !== "unit") return false;
  const { duration } = options;
  const sourceId = options.sourceId ?? token;
  if (duration === ATTACHED_DURATION && draft.cards[sourceId]?.attachedTo !== token) return false;
  if (duration === undefined) {
    // A permanent copy supersedes earlier timed copies: dropping their effects
    // keeps a later expiration from undoing it.
    draft.effects = draft.effects.filter(
      (effect) => !(effect.target === token && effect.op.kind === "copyTraits"),
    );
    draft.cards[token]!.defId = defId;
    return true;
  }
  draft.cards[token]!.defId = defId;
  addEffect(
    draft,
    ctx.defs,
    {
      sourceId,
      target: token,
      op: { kind: "copyTraits", defId, originalDefId: currentDefId },
      duration,
    },
    ctx.rules.effectProviders,
  );
  return true;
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
