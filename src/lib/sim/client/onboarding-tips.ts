/**
 * First-match tips (#268): which contextual tip applies right now and its copy.
 * Pure: the state and the set of seen tips come in, the tip id comes out. The
 * component layer persists the seen set in localStorage and renders the tip.
 */

import type { GameState, Seat, TurnPhase } from "@/lib/sim/engine";

export const TIP_IDS = ["mulligan", "ready", "firstMain", "firstChain", "firstScoring"] as const;
export type TipId = (typeof TIP_IDS)[number];

export interface TipContext {
  readonly phase: TurnPhase;
  readonly chain: boolean;
  readonly showdown: boolean;
  readonly scored: boolean;
  readonly finished: boolean;
  readonly firstPlayer: Seat;
  /** Número do turno (1 = primeiro turno do First Player). */
  readonly turnNumber: number;
}

export interface TipCopy {
  readonly title: string;
  readonly body: string;
}

export function tipContext(
  state: Pick<GameState, "turn" | "chain" | "showdown" | "players" | "status">,
): TipContext {
  return {
    phase: state.turn.phase,
    chain: state.chain.items.length > 0,
    showdown: state.showdown !== null,
    scored: state.players.p1.points > 0 || state.players.p2.points > 0,
    finished: state.status.kind === "finished",
    firstPlayer: state.turn.firstPlayer,
    turnNumber: state.turn.number,
  };
}

/**
 * The tip for what is happening now. Earlier phases stop matching on their
 * own, so a player who never dismissed the mulligan tip still gets the next
 * one once the match moves on. Chain/Showdown and scoring win over the Main
 * tip because they are the moment that needs explaining.
 */
export function activeTip(ctx: TipContext, seen: ReadonlySet<TipId>): TipId | null {
  if (ctx.finished) return null;
  if (ctx.phase === "mulligan") return seen.has("mulligan") ? null : "mulligan";
  if (ctx.phase === "ready") return seen.has("ready") ? null : "ready";
  if ((ctx.chain || ctx.showdown) && !seen.has("firstChain")) return "firstChain";
  if (ctx.scored && !seen.has("firstScoring")) return "firstScoring";
  // "Your first turn" só vale nos dois primeiros turnos (um por jogador).
  if (ctx.phase === "main" && ctx.turnNumber <= 2 && !seen.has("firstMain")) return "firstMain";
  return null;
}

export function tipContent(tip: TipId, ctx: TipContext, seat: Seat): TipCopy {
  switch (tip) {
    case "mulligan":
      return {
        title: "Opening hand",
        body: "Set aside up to 2 cards to draw replacements, or keep the hand. Both players choose at the same time before the First Player starts the game.",
      };
    case "ready":
      return {
        title: "Who goes first",
        body:
          ctx.firstPlayer === seat
            ? "You are the First Player and take turn 1. Start the game when your hand is ready."
            : "Opponent is the First Player and takes turn 1. Start the game when your hand is ready.",
      };
    case "firstMain":
      return {
        title: "Your first turn",
        body: "Channel runes, play cards to your Base, then move ready units to a Battlefield. Runes pay for cards and you get more each turn. End the turn when you are done.",
      };
    case "firstChain":
      return {
        title: "The Chain and Showdowns",
        body: "Spells and some abilities go on the Chain and resolve after both players pass Priority. A Showdown uses Focus instead of Priority: pass Focus or play an Action or Reaction.",
      };
    case "firstScoring":
      return {
        title: "Scoring points",
        body: "Conquer a Battlefield to score, and Hold it at the start of your turn for more points. The first player to 8 Victory Points wins.",
      };
  }
}
