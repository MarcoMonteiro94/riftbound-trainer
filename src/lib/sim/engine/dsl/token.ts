import type { Draft } from "immer";
import { isOnBoard } from "../damage";
import { addEffect, resolveMight } from "../layers";
import { ATTACHED_DURATION, type CopyDuration } from "./duration";
import { isUnitLike, type CardInstanceId, type GameState } from "../types";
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
  const state = draft as GameState;
  const defId = draft.cards[model]!.defId;
  const currentDefId = draft.cards[token]!.defId;
  const def = ctx.defs[defId];
  const currentDef = ctx.defs[currentDefId];
  if (!isUnitLike(state, def, model) || !isUnitLike(state, currentDef, token)) return false;
  // A unit gear copied by a trait copy keeps its unit-gear status and Base
  // Might, whether printed (Patched Porobot) or made one by Orianna/Upgrade!!!.
  const copiedUnitGearMight =
    def?.type === "gear"
      ? resolveMight(state, ctx.defs, model, ctx.rules.effectProviders).base
      : undefined;
  const { duration } = options;
  const sourceId = options.sourceId ?? token;
  if (duration === ATTACHED_DURATION && draft.cards[sourceId]?.attachedTo !== token) return false;
  if (duration === undefined) {
    // A permanent copy supersedes earlier timed copies: dropping their effects
    // keeps a later expiration from undoing it.
    draft.effects = draft.effects.filter(
      (effect) =>
        effect.target !== token ||
        (effect.op.kind !== "copyTraits" &&
          !(effect.op.kind === "unitGear" && effect.op.copied === true)),
    );
    draft.cards[token]!.defId = defId;
    addCopiedUnitGear(draft, token, copiedUnitGearMight, ctx, sourceId, "permanent");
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
  addCopiedUnitGear(draft, token, copiedUnitGearMight, ctx, sourceId, duration);
  return true;
}

function addCopiedUnitGear(
  draft: Draft<GameState>,
  token: CardInstanceId,
  might: number | undefined,
  ctx: StepEnv["ctx"],
  sourceId: CardInstanceId,
  duration: CopyDuration,
): void {
  if (might === undefined) return;
  addEffect(
    draft,
    ctx.defs,
    {
      sourceId,
      target: token,
      op: { kind: "unitGear", might, copied: true },
      duration,
    },
    ctx.rules.effectProviders,
  );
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
