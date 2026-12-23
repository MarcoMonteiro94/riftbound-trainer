/**
 * Scoring (469–473): Conquer, Hold, the Final Point and establishing control.
 *
 * A player Scores a battlefield by Conquering it (gaining control of it,
 * 471.1) or Holding it (keeping control during their Beginning Phase, 471.2),
 * at most once per battlefield per turn (472, `scoredThisTurn`, emptied when
 * each turn begins). Scoring gains 1 point (473.1), except that a Conquer
 * which would give the Final Point without having Scored every battlefield
 * this turn draws a card instead (473.1.b). Victory is checked by the next
 * Cleanup (323.1), not here.
 *
 * The Conquer and Hold abilities of battlefields (473.2) are Phase 3: their
 * place is `EngineRules.scoring` (`DEFAULT_SCORING_RULES`: no-ops), which
 * travels with each call like the other rules, never in module state.
 */

import type { Draft } from "immer";
import type { EngineRules } from "./chain";
import { drawCards } from "./deck";
import { InternalEngineError } from "./errors";
import { gainPoints, victoryScoreOf, victoryWinner } from "./points";
import { hasScriptReplacement, perform } from "./replacement";
import { hasRestriction } from "./restrictions";
import type {
  BattlefieldState,
  CardDefinitionMap,
  CardInstanceId,
  GameEvent,
  GameState,
  Seat,
} from "./types";

export type ScoreMethod = "conquer" | "hold";

export interface ScoringContext {
  readonly defs: CardDefinitionMap;
  /** Where scoring pushes the events it produces. */
  readonly events: GameEvent[];
  /** The rules of this call: the Score hooks and the replacements of a draw. */
  readonly rules: EngineRules;
}

/** 473.2: the battlefield's Conquer or Hold abilities trigger. */
export type ScoreHook = (
  draft: Draft<GameState>,
  seat: Seat,
  battlefield: CardInstanceId,
  ctx: ScoringContext,
) => void;

/** The hooks for the abilities a Score triggers (473.2), part of `EngineRules`. */
export type ScoringRules = Readonly<Record<ScoreMethod, ScoreHook>>;

const noScoreEffect: ScoreHook = () => {};

/** No Conquer or Hold abilities: what every call uses until Phase 3 adds them. */
export const DEFAULT_SCORING_RULES: ScoringRules = Object.freeze({
  conquer: noScoreEffect,
  hold: noScoreEffect,
});

/** Cards drawn instead of the Final Point (473.1.b.2). */
export const FINAL_POINT_DENIED_DRAW = 1;

function battlefieldOf(draft: Draft<GameState>, id: CardInstanceId): Draft<BattlefieldState> {
  const bf = draft.battlefields.find((candidate) => candidate.card === id);
  if (!bf) throw new InternalEngineError(`${id} is not a battlefield`);
  return bf;
}

/**
 * `seat` Scores `battlefield` by `method` (469–473). Nothing happens when
 * `seat` already Scored it this turn (472). Otherwise it is recorded, the
 * `scored` event is emitted and `seat` gains 1 point (473.1), unless this is
 * a Conquer that would give the Final Point (points ≥ Victory Score − 1)
 * without `seat` having Scored every battlefield this turn, this one
 * included (473.1.b): then `seat` draws a card instead (`finalPointDenied`).
 * A Hold is never restricted (473.1.a.1). Then the battlefield's Conquer or
 * Hold abilities trigger (473.2). The caller has checked that `seat`
 * controls the battlefield (`establishControl`, the Scoring Step).
 */
export function score(
  draft: Draft<GameState>,
  seat: Seat,
  battlefield: CardInstanceId,
  method: ScoreMethod,
  ctx: ScoringContext,
): void {
  battlefieldOf(draft, battlefield);
  if (
    hasRestriction(draft as GameState, ctx.defs, seat, "score", ctx.rules.effectProviders, {
      battlefield,
    })
  ) {
    return;
  }
  const scored = draft.scoredThisTurn[seat];
  if (scored.includes(battlefield)) return;
  scored.push(battlefield);
  if (method === "conquer") draft.conqueredThisTurn[seat].push(battlefield);
  ctx.events.push({ kind: "scored", seat, battlefield, method });

  const finalPoint =
    draft.players[seat].points >=
    victoryScoreOf(draft as GameState, ctx.defs, ctx.rules.effectProviders) - 1;
  const scoredEvery = draft.battlefields.every((bf) => scored.includes(bf.card));
  if (method === "conquer" && finalPoint && !scoredEvery) {
    ctx.events.push({ kind: "finalPointDenied", seat, battlefield });
    // 432: an empty Main Deck burns out as in any draw.
    const drawn = drawCards(draft, seat, FINAL_POINT_DENIED_DRAW, ctx.rules, ctx.events);
    if (drawn.length > 0) ctx.events.push({ kind: "cardsDrawn", seat, cards: drawn });
    // 432.3.c.1, 196: a repeated Burn Out may have ended the game.
    if (draft.status.kind === "finished") return;
  } else if (hasScriptReplacement(draft as GameState, ctx.defs, "wouldScore")) {
    perform(
      draft,
      { kind: "wouldScore", seat, amount: 1, source: method, battlefield },
      { rules: ctx.rules, defs: ctx.defs, events: ctx.events },
    );
  } else if (
    !hasRestriction(draft as GameState, ctx.defs, seat, "gainPoints", ctx.rules.effectProviders)
  ) {
    ctx.events.push(...gainPoints(draft, seat, 1, method));
  }

  ctx.rules.scoring[method](draft, seat, battlefield, ctx);
}

/**
 * `seat` establishes control of `battlefield` (190.4), as Showdowns and
 * Combats do when they end (348.2, 468.5). When `seat` already controls it
 * nothing happens. Otherwise `seat` becomes its controller and Conquers it
 * if it has not Scored it this turn (468.5.d, 348.2.a.1, 471.1); `score`
 * already skips one it has.
 */
export function establishControl(
  draft: Draft<GameState>,
  battlefield: CardInstanceId,
  seat: Seat,
  ctx: ScoringContext,
): void {
  const bf = battlefieldOf(draft, battlefield);
  if (bf.controller === seat) return;
  bf.controller = seat;
  ctx.events.push({ kind: "controlEstablished", battlefield, seat });
  score(draft, seat, battlefield, "conquer", ctx);
}

/**
 * 315.2.b, 471.2: in the Scoring Step the Turn Player Holds each battlefield
 * they control, in the order of the battlefields, until someone already has
 * the winning score (the later Holds do not Score).
 */
export function holdControlledBattlefields(draft: Draft<GameState>, ctx: ScoringContext): void {
  const seat = draft.turn.turnPlayer;
  const held = draft.battlefields.filter((bf) => bf.controller === seat).map((bf) => bf.card);
  for (const battlefield of held) {
    // O jogo termina no primeiro ponto que leva ao Victory Score (323.1, 474): se
    // um Hold já deu a vitória, os seguintes não pontuam (#637). O Cleanup seguinte encerra.
    if (draft.status.kind === "finished") return;
    if (victoryWinner(draft as GameState, ctx.defs, ctx.rules.effectProviders) !== null) return;
    score(draft, seat, battlefield, "hold", ctx);
  }
}
