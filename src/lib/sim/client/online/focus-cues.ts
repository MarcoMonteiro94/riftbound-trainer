/**
 * Focus cues e estado Spotlight (Opção B, #988): lógica pura (sem React, DOM
 * ou relógio). Lê só a view projetada do próprio assento, os `legalIntents`
 * dele e o log projetado; nunca a view do outro assento nem o estado completo.
 * Textos em inglês com o vocabulário do jogo (Turn, Priority, Focus, Chain,
 * Showdown, Decision).
 */

import type { CardDefinitionMap, GameState, IntentInput, Seat, TurnPhase } from "@/lib/sim/engine";
import type { LogEntry } from "../match-controller";
import { playerTurnNumber } from "../turn-number";
import { derivePriorityState, type PriorityStatus } from "./priority-state";
import { DEFAULT_SEAT_NAMES, type SeatNames } from "../seat-names";

export const CUE_IDS = [
  "your-turn",
  "your-priority",
  "your-focus",
  "your-decision",
  "opponent-pass",
  "opponent-play",
  "chain-resolve",
  "showdown-open",
  "result-win",
  "result-loss",
  "rematch",
] as const;

export type CueId = (typeof CUE_IDS)[number];

export interface CueMeta {
  readonly id: CueId;
  readonly label: string;
  readonly description: string;
  /** Padrões de vibração (ms), só quando o jogador liga Haptics. */
  readonly haptics: readonly number[];
}

/** Manifesto dos 11 cues do plano de som (#983): nomes, envelope curto e haptics. */
export const CUE_META: readonly CueMeta[] = [
  {
    id: "your-turn",
    label: "Your turn",
    description: "Two rising bell notes when the turn passes to you.",
    haptics: [24, 70, 24],
  },
  {
    id: "your-priority",
    label: "Your Priority",
    description: "One clear ping when you receive Priority on the Chain.",
    haptics: [18, 60, 18],
  },
  {
    id: "your-focus",
    label: "Your Focus",
    description: "A mid glass note when Showdown Focus becomes yours.",
    haptics: [22, 70, 22],
  },
  {
    id: "your-decision",
    label: "Your Decision",
    description: "A double pulse when a decision needs your answer.",
    haptics: [30, 60, 30, 60, 30],
  },
  {
    id: "opponent-pass",
    label: "Opponent passes",
    description: "A soft low tick when the opponent passes.",
    haptics: [12],
  },
  {
    id: "opponent-play",
    label: "Opponent acts",
    description: "A quiet paper tick for plays, hides and moves.",
    haptics: [10],
  },
  {
    id: "chain-resolve",
    label: "Chain resolves",
    description: "A soft descending note when the top item resolves.",
    haptics: [16, 50, 16],
  },
  {
    id: "showdown-open",
    label: "Showdown opens",
    description: "A muted low thrum when a Showdown starts.",
    haptics: [40],
  },
  {
    id: "result-win",
    label: "Victory",
    description: "A short resolved arpeggio when you win.",
    haptics: [30, 60, 30, 60, 60],
  },
  {
    id: "result-loss",
    label: "Defeat",
    description: "Two low notes when the opponent wins.",
    haptics: [60],
  },
  {
    id: "rematch",
    label: "Rematch ready",
    description: "A soft two-note nudge when the room is ready to rematch.",
    haptics: [20, 60, 20],
  },
];

export const CUE_META_BY_ID: Readonly<Record<CueId, CueMeta>> = Object.fromEntries(
  CUE_META.map((meta) => [meta.id, meta]),
) as Record<CueId, CueMeta>;

const otherSeat = (seat: Seat): Seat => (seat === "p1" ? "p2" : "p1");

/** Snapshot mínimo para derivar cues: view projetada, log projetado e votos de rematch. */
export interface FocusCueSnapshot {
  readonly view: GameState;
  readonly log: readonly LogEntry[];
  readonly rematchVotes?: readonly Seat[];
}

export interface FocusCueContext {
  /** Assento da tela; `null` para espectador (nunca recebe cue). */
  readonly seat: Seat | null;
  readonly opponentName?: string;
  /** Contra o bot: só cues pessoais do viewer (nunca ação do bot). */
  readonly opponentIsBot?: boolean;
}

const OPPONENT_ACTION_TYPES = new Set(["playCard", "hide", "activateAbility", "standardMove"]);
const PASS_TYPES = new Set(["passPriority", "passFocus"]);

/** Entradas novas do log entre dois snapshots (rajadas/undo sem crescimento = nenhuma). */
function newLogEntries(prev: FocusCueSnapshot, next: FocusCueSnapshot): readonly LogEntry[] {
  if (next.log === prev.log) return [];
  if (next.log.length <= prev.log.length) return [];
  return next.log.slice(prev.log.length);
}

const votesList = (votes: readonly Seat[] | undefined): readonly Seat[] => votes ?? [];

/**
 * Deriva no máximo um cue por snapshot, por precedência:
 * `your-decision` > resultado > `your-turn` > `your-priority` > `your-focus` >
 * `showdown-open` > `chain-resolve` > `opponent-pass` > `opponent-play` >
 * `rematch`. `prev === null` é a baseline silenciosa (mount/reconnect/volta ao
 * foco). A dedupe sai das próprias transições: cada `decision.id`, troca de
 * `turnPlayer`, troca de holder de Priority/Focus, resultado e voto de rematch
 * só mudam uma vez.
 */
export function deriveFocusCues(
  prev: FocusCueSnapshot | null,
  next: FocusCueSnapshot,
  context: FocusCueContext,
): CueId | null {
  const seat = context.seat;
  if (prev === null || seat === null) return null;
  if (prev.view === next.view && prev.log === next.log && prev.rematchVotes === next.rematchVotes) {
    return null;
  }

  const other = otherSeat(seat);
  const botMode = context.opponentIsBot === true;

  const decision = next.view.pendingDecision;
  if (
    decision !== null &&
    decision.seat === seat &&
    decision.id !== prev.view.pendingDecision?.id
  ) {
    return "your-decision";
  }

  const wasFinished = prev.view.status.kind === "finished";
  const isFinished = next.view.status.kind === "finished";
  if (!wasFinished && isFinished && next.view.status.kind === "finished") {
    return next.view.status.winner === seat ? "result-win" : "result-loss";
  }

  const nextPlaying = next.view.status.kind === "playing";
  if (nextPlaying && next.view.turn.turnPlayer === seat && prev.view.turn.turnPlayer !== seat) {
    return "your-turn";
  }

  if (
    nextPlaying &&
    next.view.chain.items.length > 0 &&
    next.view.chain.priority === seat &&
    prev.view.chain.priority !== seat
  ) {
    return "your-priority";
  }

  const nextShowdown = next.view.showdown;
  if (
    nextPlaying &&
    nextShowdown !== null &&
    next.view.chain.items.length === 0 &&
    nextShowdown.focus === seat &&
    prev.view.showdown?.focus !== seat
  ) {
    return "your-focus";
  }

  if (
    nextPlaying &&
    prev.view.showdown === null &&
    nextShowdown !== null &&
    nextShowdown.focus !== seat
  ) {
    return "showdown-open";
  }

  if (
    next.view.chain.items.length < prev.view.chain.items.length ||
    (prev.view.showdown !== null && next.view.showdown === null)
  ) {
    return "chain-resolve";
  }

  if (botMode) return null;

  const added = newLogEntries(prev, next);
  const otherPassed = added.some(
    (entry) => entry.intent.seat === other && PASS_TYPES.has(entry.intent.type),
  );
  const passFallback =
    (prev.view.chain.priority === other &&
      prev.view.chain.items.length > 0 &&
      next.view.chain.priority !== other) ||
    (prev.view.showdown?.focus === other && nextShowdown?.focus !== other);
  if (otherPassed || passFallback) {
    if (!mutuallySuppressedByPersonal(prev, next, seat)) return "opponent-pass";
  }

  if (
    added.some(
      (entry) => entry.intent.seat === other && OPPONENT_ACTION_TYPES.has(entry.intent.type),
    )
  ) {
    return "opponent-play";
  }

  const prevVotes = votesList(prev.rematchVotes);
  const nextVotes = votesList(next.rematchVotes);
  if (!prevVotes.includes(other) && nextVotes.includes(other) && !nextVotes.includes(seat)) {
    return "rematch";
  }

  return null;
}

/**
 * Um passe do oponente que virou estado pessoal do assento no mesmo snapshot
 * não gera `opponent-pass` (o cue pessoal de maior precedência já saiu antes).
 */
function mutuallySuppressedByPersonal(
  prev: FocusCueSnapshot,
  next: FocusCueSnapshot,
  seat: Seat,
): boolean {
  const decision = next.view.pendingDecision;
  if (
    decision !== null &&
    decision.seat === seat &&
    decision.id !== prev.view.pendingDecision?.id
  ) {
    return true;
  }
  const nextShowdown = next.view.showdown;
  if (
    next.view.chain.items.length > 0 &&
    next.view.chain.priority === seat &&
    prev.view.chain.priority !== seat
  ) {
    return true;
  }
  if (
    nextShowdown !== null &&
    next.view.chain.items.length === 0 &&
    nextShowdown.focus === seat &&
    prev.view.showdown?.focus !== seat
  ) {
    return true;
  }
  return false;
}

/* ------------------------------------------------------------------------- */
/* Visual Spotlight (Opção B)                                                */
/* ------------------------------------------------------------------------- */

export type SpotlightStatus = PriorityStatus | "result";
export type SpotlightIcon =
  "turn" | "priority" | "focus" | "decision" | "waiting" | "resolving" | "victory" | "defeat";

export interface SpotlightState {
  readonly status: SpotlightStatus;
  readonly icon: SpotlightIcon;
  /** O assento da tela é quem age agora (para chip/placa/beacon). */
  readonly yours: boolean;
  readonly waiting: boolean;
  /** Quem age/holda foco/decide/joga o turno; null resolvendo/sem dono. */
  readonly actor: Seat | null;
  /** Título curto do chip ("Your Priority", "Waiting for Bia"). */
  readonly title: string;
  /** Título do hero (mesmos textos do PriorityNotice). */
  readonly heroTitle: string;
  /** Sub do chip ("Turn 3 · Chain 1"). */
  readonly sub: string;
  /** Sub curto para telas estreitas (sem a fase do turno). */
  readonly shortSub: string;
  readonly detail: string;
  readonly hint: string | null;
  readonly chainSize: number;
  readonly showdown: boolean;
  /** Tarefa da placa do assento da tela (P1 no espectador). */
  readonly taskYou: string;
  /** Tarefa da placa do outro assento (P2 no espectador). */
  readonly taskOpponent: string;
  /** Frase completa para a região viva (aria-live). */
  readonly announcement: string;
  /** Assinatura do estado: re-dispara o beacon/pulso na transição. */
  readonly key: string;
  readonly outcome: "win" | "loss" | null;
}

/** Nome impresso da battlefield do Showdown (para o sub do chip). */
export function showdownBattlefieldName(
  view: GameState,
  defs: CardDefinitionMap,
): string | undefined {
  const battlefield = view.showdown?.battlefield;
  if (battlefield === undefined) return undefined;
  const card = view.cards[battlefield];
  if (card === undefined) return undefined;
  return defs[card.defId]?.name;
}

export interface SpotlightInput {
  /** `null` = espectador: tudo neutro (Player 1/Player 2), sem "You"/"Your". */
  readonly seat: Seat | null;
  readonly view: GameState;
  readonly legalIntents: readonly IntentInput[];
  readonly opponentName?: string;
  /** Nome da battlefield do Showdown, quando conhecido (para o sub do chip). */
  readonly battlefieldName?: string;
  readonly spectator?: boolean;
  /** Nomes dos jogadores para o espectador (#1366). */
  readonly seatNames?: SeatNames;
}

const PHASES: Readonly<Record<TurnPhase, string>> = {
  awaken: "Awaken",
  beginning: "Beginning",
  channel: "Channel",
  draw: "Draw",
  main: "Main",
  ending: "Ending",
  battlefield: "Battlefield",
  turnOrder: "Turn order",
  mulligan: "Mulligan",
  ready: "Ready",
};

function chipTitle(status: PriorityStatus, yours: boolean, opponentName: string): string {
  if (!yours) {
    return status === "resolving" ? "Resolving Chain" : `Waiting for ${opponentName}`;
  }
  switch (status) {
    case "turn":
      return "Your turn";
    case "priority":
      return "Your Priority";
    case "focus":
      return "Your Focus";
    case "decision":
      return "Your Decision";
    case "resolving":
      return "Resolving Chain";
  }
}

export function deriveSpotlight(input: SpotlightInput): SpotlightState | null {
  const { view, seat } = input;
  if (view.status.kind === "setup") return null;
  const opponentName = input.opponentName ?? "Opponent";
  const spectator = seat === null;
  const names = input.seatNames ?? DEFAULT_SEAT_NAMES;
  const seatLabel = (who: Seat): string => names[who];
  const viewerSeat: Seat = seat ?? "p1";
  const other = otherSeat(viewerSeat);
  if (view.status.kind === "finished") {
    const winner = view.status.winner;
    const outcome: "win" | "loss" | null = spectator ? null : winner === seat ? "win" : "loss";
    const youPoints = view.players[viewerSeat].points;
    const oppPoints = view.players[other].points;
    const title = spectator ? "Match over" : outcome === "win" ? "Victory" : "Defeat";
    const detail = spectator
      ? `${seatLabel(winner)} wins.`
      : outcome === "win"
        ? "You won the match."
        : "You lost the match.";
    const taskYou = spectator
      ? winner === viewerSeat
        ? "Winner"
        : "Finished"
      : outcome === "win"
        ? "Victory"
        : "Defeat";
    const taskOpponent = spectator
      ? winner === other
        ? "Winner"
        : "Finished"
      : outcome === "win"
        ? "Defeat"
        : "Victory";
    return {
      status: "result",
      icon: outcome === "loss" ? "defeat" : "victory",
      yours: outcome === "win",
      waiting: false,
      actor: winner,
      title,
      heroTitle: title,
      sub: spectator
        ? `${names.p1} ${view.players.p1.points} – ${view.players.p2.points} ${names.p2}`
        : `${youPoints} – ${oppPoints} · First to ${view.victoryScore}`,
      shortSub: spectator
        ? `${view.players.p1.points} – ${view.players.p2.points}`
        : `${youPoints} – ${oppPoints}`,
      detail,
      hint: spectator ? null : "Rematch or leave when you're ready.",
      chainSize: 0,
      showdown: false,
      taskYou,
      taskOpponent,
      announcement: `${title}. ${detail}`,
      key: `result:${winner}:${view.players.p1.points}:${view.players.p2.points}`,
      outcome,
    };
  }

  if (view.status.kind !== "playing") return null;
  const n = playerTurnNumber(view.turn);
  const phase = PHASES[view.turn.phase];
  const showdownName = input.battlefieldName === undefined ? "" : ` · ${input.battlefieldName}`;

  if (spectator) {
    const decision = view.pendingDecision;
    let status: PriorityStatus;
    let actor: Seat | null;
    if (decision !== null) {
      status = "decision";
      actor = decision.seat;
    } else if (view.chain.items.length > 0) {
      status = view.chain.priority === null ? "resolving" : "priority";
      actor = view.chain.priority;
    } else if (view.showdown !== null) {
      status = "focus";
      actor = view.showdown.focus;
    } else {
      status = "turn";
      actor = view.turn.turnPlayer;
    }
    const label = actor === null ? "" : seatLabel(actor);
    let title: string;
    let detail: string;
    let hint: string | null;
    let sub: string;
    let shortSub: string;
    switch (status) {
      case "decision":
        title = `${label} decides`;
        detail = `${label} has a decision to make.`;
        hint = "The table updates when the decision is answered.";
        sub = `Turn ${n} · Decision`;
        shortSub = sub;
        break;
      case "priority":
        title = `${label}'s Priority`;
        detail = `${label} has Priority on the Chain${view.showdown !== null ? " in the Showdown" : ""}.`;
        hint = `The table updates when ${label} acts.`;
        sub = `Turn ${n} · Chain ${view.chain.items.length}`;
        shortSub = sub;
        break;
      case "focus":
        title = `${label}'s Focus`;
        detail = `${label} has Focus in the Showdown.`;
        hint = `The table updates when ${label} acts.`;
        sub = `Turn ${n} · Showdown${showdownName}`;
        shortSub = `Turn ${n} · Showdown`;
        break;
      case "resolving":
        title = "Resolving Chain";
        detail = "The top item is resolving.";
        hint = "The table updates automatically.";
        sub = `Turn ${n} · Chain`;
        shortSub = sub;
        break;
      case "turn":
      default:
        title = `${label}'s turn`;
        detail = `${label} has the turn.`;
        hint = "The table updates automatically.";
        sub = `Turn ${n} · ${label}'s turn · ${phase} phase`;
        shortSub = `Turn ${n} · ${label}'s turn`;
        break;
    }
    const taskYou = actor === null ? "Waiting" : taskLabelForSpectator(status, actor, viewerSeat);
    const taskOpponent = actor === null ? "Waiting" : taskLabelForSpectator(status, actor, other);
    return {
      status,
      icon:
        status === "turn"
          ? "turn"
          : status === "priority"
            ? "priority"
            : status === "focus"
              ? "focus"
              : status === "decision"
                ? "decision"
                : "resolving",
      yours: false,
      waiting: false,
      actor,
      title,
      heroTitle: title,
      sub,
      shortSub,
      detail,
      hint,
      chainSize: view.chain.items.length,
      showdown: view.showdown !== null,
      taskYou,
      taskOpponent,
      announcement: `${title}. ${detail}${hint === null ? "" : ` ${hint}`}`,
      key: `${status}:${actor ?? "none"}:${view.chain.items.length}:${view.showdown?.focus ?? "-"}:${view.pendingDecision?.id ?? "-"}:${n}`,
      outcome: null,
    };
  }

  const base = derivePriorityState({
    seat: viewerSeat,
    view,
    legalIntents: input.legalIntents,
    opponentName,
  });
  if (base === null) return null;
  const yours = base.yours;
  let sub: string;
  let shortSub: string;
  switch (base.status) {
    case "priority":
      sub = `Turn ${n} · Chain ${base.chainSize}`;
      shortSub = sub;
      break;
    case "focus":
      sub = `Turn ${n} · Showdown${showdownName}`;
      shortSub = `Turn ${n} · Showdown`;
      break;
    case "decision":
      sub = `Turn ${n} · Decision`;
      shortSub = sub;
      break;
    case "resolving":
      sub = `Turn ${n} · Chain`;
      shortSub = sub;
      break;
    case "turn":
    default: {
      const who = yours ? "Your turn" : `${opponentName}'s turn`;
      sub = `Turn ${n} · ${who} · ${phase} phase`;
      shortSub = `Turn ${n} · ${who}`;
      break;
    }
  }
  const ownTask =
    base.status === "turn"
      ? "Your turn"
      : base.status === "priority"
        ? "Your Priority"
        : base.status === "focus"
          ? "Your Focus"
          : base.status === "decision"
            ? "Your Decision"
            : "Waiting";
  const taskYou = yours ? ownTask : "Waiting";
  const taskOpponent = yours
    ? "Waiting"
    : base.status === "turn"
      ? "Taking the turn"
      : base.status === "priority"
        ? "Priority"
        : base.status === "focus"
          ? "Focus"
          : base.status === "decision"
            ? "Decision"
            : "Resolving";
  const title = chipTitle(base.status, yours, opponentName);
  const icon: SpotlightIcon = !yours
    ? base.status === "resolving"
      ? "resolving"
      : "waiting"
    : base.status === "turn"
      ? "turn"
      : base.status === "priority"
        ? "priority"
        : base.status === "focus"
          ? "focus"
          : base.status === "decision"
            ? "decision"
            : "resolving";
  const announcement = `${base.title}. ${base.detail}${base.hint === null ? "" : ` ${base.hint}`}`;
  return {
    status: base.status,
    icon,
    yours,
    waiting: base.waiting,
    actor: base.holder,
    title,
    heroTitle: base.title,
    sub,
    shortSub,
    detail: base.detail,
    hint: base.hint,
    chainSize: base.chainSize,
    showdown: base.showdown,
    taskYou,
    taskOpponent,
    announcement,
    key: `${base.status}:${yours ? "you" : "other"}:${base.holder ?? "none"}:${base.chainSize}:${view.showdown?.focus ?? "-"}:${view.pendingDecision?.id ?? "-"}:${n}`,
    outcome: null,
  };
}

function taskLabelForSpectator(status: PriorityStatus, actor: Seat, side: Seat): string {
  if (actor !== side) return "Waiting";
  switch (status) {
    case "turn":
      return "Taking the turn";
    case "priority":
      return "Priority";
    case "focus":
      return "Focus";
    case "decision":
      return "Decision";
    case "resolving":
      return "Resolving";
  }
}
