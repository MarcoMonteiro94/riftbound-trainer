/**
 * Derivação pura (sem React, sem rede) do status de prioridade/foco/decisão
 * para dois humanos (I6c). Lê só a view projetada do próprio assento e os
 * `legalIntents` dele: nunca a view do outro assento. Textos em inglês, com o
 * vocabulário do jogo (Priority, Focus, Chain, Showdown, Decision).
 */

import type { GameState, IntentInput, Seat } from "@/lib/sim/engine";

export type PriorityStatus = "decision" | "priority" | "focus" | "turn" | "resolving";

export interface PriorityStateInput {
  readonly seat: Seat;
  readonly view: GameState;
  /** Os intents legais do próprio `seat` (nunca os do oponente). */
  readonly legalIntents: readonly IntentInput[];
  /** Como chamar o outro assento na UI (padrão: "Opponent"). */
  readonly opponentName?: string;
}

export interface PriorityState {
  readonly status: PriorityStatus;
  /** Quem tem Priority/Focus, decide ou joga o turno; null resolvendo/sem dono. */
  readonly holder: Seat | null;
  /** O assento da tela é quem age agora. */
  readonly yours: boolean;
  /** A tela espera o outro assento agir. */
  readonly waiting: boolean;
  /** Título curto: "You have Priority" ou "Waiting for Bia". */
  readonly title: string;
  /** Uma linha dizendo onde estamos e de quem é a ação. */
  readonly detail: string;
  /** Dica da ação legal, derivada dos intents legais; null quando não há. */
  readonly hint: string | null;
  /** A ação principal legal do próprio assento agora. */
  readonly action: "passPriority" | "passFocus" | "endTurn" | null;
  /** Em `priority`: o passe resolve o topo da Chain ("Resolve"). */
  readonly resolves: boolean;
  readonly chainSize: number;
  readonly showdown: boolean;
  /** Assento que decide, quando há decisão pendente. */
  readonly deciding: Seat | null;
}

export type LifecycleWaitingReason = "battlefield" | "turnOrder" | "mulligan" | "start";

export interface LifecycleWaiting {
  /** Assento pelo qual a tela espera. */
  readonly seat: Seat;
  readonly reason: LifecycleWaitingReason;
}

export interface LifecycleResult {
  readonly winner: Seat;
  readonly outcome: "win" | "loss";
}

const otherSeat = (seat: Seat): Seat => (seat === "p1" ? "p2" : "p1");

const byType = (intents: readonly IntentInput[], seat: Seat, type: IntentInput["type"]): boolean =>
  intents.some((intent) => intent.seat === seat && intent.type === type);

const hasPlayAction = (intents: readonly IntentInput[], seat: Seat): boolean =>
  byType(intents, seat, "playCard") ||
  byType(intents, seat, "hide") ||
  byType(intents, seat, "activateAbility");

const hasMove = (intents: readonly IntentInput[], seat: Seat): boolean =>
  byType(intents, seat, "standardMove");

/**
 * 339.1 + #594: o passe de Priority deste assento resolve o topo quando o
 * outro já passou, ou quando ele próprio é o dono do topo e tem Priority.
 */
export function passResolvesTop(view: GameState, seat: Seat): boolean {
  const items = view.chain.items;
  const top = items[items.length - 1];
  if (top === undefined) return false;
  if (view.chain.passes.some((other) => other !== seat)) return true;
  return top.controller === seat && view.chain.priority === seat;
}

export function derivePriorityState(input: PriorityStateInput): PriorityState | null {
  const { seat, view, legalIntents } = input;
  const opponentName = input.opponentName ?? "Opponent";
  if (view.status.kind !== "playing") return null;

  const chainSize = view.chain.items.length;
  const showdown = view.showdown !== null;

  const base = {
    chainSize,
    showdown,
    resolves: false,
    deciding: null as Seat | null,
  };

  const decision = view.pendingDecision;
  if (decision !== null) {
    const yours = decision.seat === seat;
    return {
      ...base,
      status: "decision",
      holder: decision.seat,
      deciding: decision.seat,
      yours,
      waiting: !yours,
      title: yours ? "Your Decision" : `Waiting for ${opponentName}`,
      detail: yours ? "You have a decision to make." : `${opponentName} has a decision to make.`,
      hint: yours
        ? "Answer the decision to continue."
        : "You can act once the decision is answered.",
      action: null,
    };
  }

  if (chainSize > 0) {
    const holder = view.chain.priority;
    if (holder === null) {
      return {
        ...base,
        status: "resolving",
        holder: null,
        yours: false,
        waiting: false,
        title: "Resolving Chain",
        detail: "The top item is resolving.",
        hint: null,
        action: null,
      };
    }
    const yours = holder === seat;
    const resolves = yours && passResolvesTop(view, seat);
    const canPass = yours && byType(legalIntents, seat, "passPriority");
    const hasPlay = hasPlayAction(legalIntents, seat);
    const place = showdown ? " in the Showdown" : "";
    let hint: string;
    if (yours) {
      if (hasPlay) hint = resolves ? "Respond, or Resolve the top item." : "Respond, or Pass.";
      else hint = resolves ? "Resolve the top item." : "Pass Priority.";
    } else {
      hint = `You'll get Priority if ${opponentName} passes.`;
    }
    return {
      ...base,
      status: "priority",
      holder,
      yours,
      waiting: !yours,
      title: yours ? "You have Priority" : `Waiting for ${opponentName}`,
      detail: yours
        ? `You have Priority on the Chain${place}.`
        : `${opponentName} has Priority on the Chain${place}.`,
      hint,
      action: canPass ? "passPriority" : null,
      resolves,
    };
  }

  const activeShowdown = view.showdown;
  if (activeShowdown !== null) {
    const holder = activeShowdown.focus;
    if (holder === null) {
      return {
        ...base,
        status: "focus",
        holder: null,
        yours: false,
        waiting: false,
        title: "Showdown",
        detail: "No one has Focus.",
        hint: "Waiting for Focus.",
        action: null,
      };
    }
    const yours = holder === seat;
    const hasPlay = hasPlayAction(legalIntents, seat);
    const canPass = yours && byType(legalIntents, seat, "passFocus");
    return {
      ...base,
      status: "focus",
      holder,
      yours,
      waiting: !yours,
      title: yours ? "You have Focus" : `Waiting for ${opponentName}`,
      detail: yours
        ? "You have Focus in the Showdown."
        : `${opponentName} has Focus in the Showdown.`,
      hint: yours
        ? hasPlay
          ? "Play a Reaction or Pass Focus."
          : "Pass Focus when you're done."
        : `You'll get Focus if ${opponentName} passes.`,
      action: canPass ? "passFocus" : null,
    };
  }

  const holder = view.turn.turnPlayer;
  const yours = holder === seat;
  const canEnd = yours && byType(legalIntents, seat, "endTurn");
  const hasPlay = hasPlayAction(legalIntents, seat);
  const move = hasMove(legalIntents, seat);
  let hint: string | null;
  if (yours) {
    if (hasPlay && move) hint = "Play a card, move a unit, or End Turn.";
    else if (hasPlay) hint = "Play a card or End Turn.";
    else if (move) hint = "Move a unit or End Turn.";
    else if (canEnd) hint = "End Turn.";
    else hint = null;
  } else {
    hint = `The table updates when ${opponentName} acts.`;
  }
  return {
    ...base,
    status: "turn",
    holder,
    yours,
    waiting: !yours,
    title: yours ? "Your Turn" : `Waiting for ${opponentName}`,
    detail: yours ? "It's your turn." : `${opponentName} has the turn.`,
    hint,
    action: canEnd ? "endTurn" : null,
  };
}

/**
 * Estados de espera do setup online (I6c), derivados só da view projetada:
 * pick de battlefield feito, sorteio do turn order com o outro, mulligan do
 * outro ou o outro começa a partida. Null quando é a vez de quem está na tela.
 */
export function deriveLifecycleWaiting(view: GameState, seat: Seat): LifecycleWaiting | null {
  if (view.status.kind !== "setup") return null;
  const other = otherSeat(seat);
  const setup = view.setup;
  if (
    view.turn.phase === "battlefield" &&
    setup?.picked[seat] === true &&
    setup.picked[other] !== true
  ) {
    return { seat: other, reason: "battlefield" };
  }
  if (view.turn.phase === "turnOrder" && setup?.coinWinner === other) {
    return { seat: other, reason: "turnOrder" };
  }
  if (
    view.turn.phase === "mulligan" &&
    view.turn.mulliganPending[seat] === false &&
    view.turn.mulliganPending[other] === true
  ) {
    return { seat: other, reason: "mulligan" };
  }
  if (view.turn.phase === "ready" && view.turn.firstPlayer === other) {
    return { seat: other, reason: "start" };
  }
  return null;
}

/** Resultado final do ponto de vista de `seat`, ou null enquanto a partida roda. */
export function deriveLifecycleResult(view: GameState, seat: Seat): LifecycleResult | null {
  if (view.status.kind !== "finished") return null;
  return {
    winner: view.status.winner,
    outcome: view.status.winner === seat ? "win" : "loss",
  };
}
