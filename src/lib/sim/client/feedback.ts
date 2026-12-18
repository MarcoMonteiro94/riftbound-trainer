/**
 * Mesa com feedback (#269): transforma os eventos do intent que acabou de
 * acontecer em sinais curtos e não-bloqueantes — o que animar em cada carta e
 * battlefield, e os avisos transitórios ("Your turn", "Showdown at …",
 * "You scored", "You win"). Puro e sem React, para a UI e os testes usarem o
 * mesmo modelo; só lê o que o assento vê (`view` é a projeção dele).
 */

import {
  HIDDEN_DEF_ID,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameEvent,
  type GameState,
  type Seat,
} from "@/lib/sim/engine";

export type CardFeedbackKind = "enter" | "move" | "damage" | "heal" | "buff" | "control";

export type BattlefieldFeedbackKind = "arrival" | "control" | "contested" | "showdown" | "score";

export interface CardFeedback {
  /** O que acabou de acontecer à carta. */
  readonly kind: CardFeedbackKind;
  /** Identidade do evento, para a animação recomeçar no próximo. */
  readonly nonce: string;
  /** Quantidade, quando o evento tem uma (dano, buff). */
  readonly amount: number | null;
}

export interface BattlefieldFeedback {
  readonly kind: BattlefieldFeedbackKind;
  readonly nonce: string;
}

export interface ScoreFeedback {
  readonly seat: Seat;
  readonly amount: number;
  readonly nonce: string;
}

/** Um ponto ganho numa battlefield (#537): mostrado junto a ela, não só no placar. */
export interface ConquestFeedback {
  readonly seat: Seat;
  readonly battlefield: CardInstanceId;
  /** O nome público da battlefield. */
  readonly name: string;
  readonly method: "conquer" | "hold";
  readonly amount: number;
  readonly nonce: string;
}

export interface TurnFeedback {
  readonly seat: Seat;
  readonly number: number;
  readonly nonce: string;
}

export type NoticeKind = "turn" | "showdown" | "score" | "result";

export interface MatchNotice {
  readonly key: string;
  readonly kind: NoticeKind;
  readonly text: string;
}

export interface MatchFeedback {
  readonly cards: ReadonlyMap<string, CardFeedback>;
  readonly battlefields: ReadonlyMap<string, BattlefieldFeedback>;
  readonly score: ScoreFeedback | null;
  readonly turn: TurnFeedback | null;
  /** O último ponto ganho por conquistar ou segurar uma battlefield neste lote. */
  readonly conquest: ConquestFeedback | null;
  /** Avisos do último intent, na ordem dos eventos, sem repetir. */
  readonly notices: readonly MatchNotice[];
}

export const EMPTY_FEEDBACK: MatchFeedback = {
  cards: new Map(),
  battlefields: new Map(),
  score: null,
  turn: null,
  conquest: null,
  notices: [],
};

/** O nome público de uma carta/battlefield na projeção; nunca revela uma carta oculta. */
function nameOf(view: GameState, defs: CardDefinitionMap, id: CardInstanceId): string {
  const instance = view.cards[id];
  if (!instance || instance.defId === HIDDEN_DEF_ID) return "a Battlefield";
  return defs[instance.defId]?.name ?? "a Battlefield";
}

/** O battlefield onde `cardId` está agora, se estiver num. */
function battlefieldOf(view: GameState, cardId: CardInstanceId) {
  return (
    view.battlefields.find(
      (bf) => bf.units.includes(cardId) || bf.gear.includes(cardId) || bf.facedown === cardId,
    ) ?? null
  );
}

/**
 * O feedback de um lote de eventos recém-aplicados, com o estado/visão logo
 * depois deles. `nonceBase` distingue batches (o `seq` do estado serve).
 */
export function buildMatchFeedback(
  events: readonly GameEvent[],
  view: GameState,
  defs: CardDefinitionMap,
  viewer: Seat,
  nonceBase: number,
  opponentName: "Opponent" | "Bot" = "Opponent",
): MatchFeedback {
  const cards = new Map<string, CardFeedback>();
  const battlefields = new Map<string, BattlefieldFeedback>();
  const notices: MatchNotice[] = [];
  const noticeKeys = new Set<string>();
  let score: ScoreFeedback | null = null;
  let turn: TurnFeedback | null = null;
  let conquest: ConquestFeedback | null = null;

  const scoredSeats = new Set<Seat>();
  const showdownBattlefields = new Set<CardInstanceId>();
  const pointGains = new Map<Seat, number>();
  for (const event of events) {
    if (event.kind === "scored") scoredSeats.add(event.seat);
    if (event.kind === "showdownStarted") showdownBattlefields.add(event.battlefield);
    if (event.kind === "pointsGained") {
      pointGains.set(event.seat, (pointGains.get(event.seat) ?? 0) + event.amount);
    }
  }

  const addNotice = (key: string, kind: NoticeKind, text: string) => {
    if (noticeKeys.has(key)) return;
    noticeKeys.add(key);
    notices.push({ key, kind, text });
  };
  const setCard = (
    id: CardInstanceId,
    kind: CardFeedbackKind,
    nonce: string,
    amount: number | null = null,
  ) => {
    if (view.cards[id]) cards.set(id, { kind, nonce, amount });
  };
  const setBattlefield = (id: CardInstanceId, kind: BattlefieldFeedbackKind, nonce: string) => {
    battlefields.set(id, { kind, nonce });
  };
  const markArrival = (cardId: CardInstanceId, nonce: string) => {
    const bf = battlefieldOf(view, cardId);
    if (!bf) return;
    setBattlefield(bf.card, bf.contestedBy !== null ? "contested" : "arrival", nonce);
  };

  let index = 0;
  for (const event of events) {
    const nonce = `${nonceBase}:${index++}`;
    switch (event.kind) {
      case "playedCardEntered":
        setCard(event.card, "enter", nonce);
        markArrival(event.card, nonce);
        break;
      case "unitMoved":
        setCard(event.unit, "move", nonce);
        markArrival(event.unit, nonce);
        break;
      case "recalled":
        setCard(event.card, "move", nonce);
        break;
      case "damageDealt":
        setCard(event.target, "damage", nonce, event.amount);
        break;
      case "unitsHealed":
        for (const unit of event.units) setCard(unit, "heal", nonce);
        break;
      case "countersChanged":
        if (event.counter === "buff" && event.added > 0) {
          setCard(event.card, "buff", nonce, event.added);
        }
        break;
      case "controllerChanged":
        setCard(event.card, "control", nonce);
        break;
      case "controlEstablished": {
        const bf = view.battlefields.find((entry) => entry.card === event.battlefield);
        setBattlefield(
          event.battlefield,
          bf && bf.contestedBy !== null ? "contested" : "control",
          nonce,
        );
        break;
      }
      case "battlefieldControlLost":
        setBattlefield(event.battlefield, "control", nonce);
        break;
      case "showdownStarted": {
        const name = nameOf(view, defs, event.battlefield);
        setBattlefield(event.battlefield, "showdown", nonce);
        addNotice(`showdown:${event.battlefield}`, "showdown", `Showdown at ${name}`);
        break;
      }
      case "combatStarted": {
        const name = nameOf(view, defs, event.battlefield);
        setBattlefield(event.battlefield, "showdown", nonce);
        if (!showdownBattlefields.has(event.battlefield)) {
          addNotice(`showdown:${event.battlefield}`, "showdown", `Showdown at ${name}`);
        }
        break;
      }
      case "scored": {
        const amount = pointGains.get(event.seat) ?? 1;
        score = { seat: event.seat, amount, nonce };
        setBattlefield(event.battlefield, "score", nonce);
        conquest = {
          seat: event.seat,
          battlefield: event.battlefield,
          name: nameOf(view, defs, event.battlefield),
          method: event.method,
          amount,
          nonce,
        };
        addNotice(
          `score:${event.seat}`,
          "score",
          event.seat === viewer ? "You scored" : `${opponentName} scored`,
        );
        break;
      }
      case "pointsGained": {
        if (scoredSeats.has(event.seat)) break;
        score = { seat: event.seat, amount: event.amount, nonce };
        addNotice(
          `score:${event.seat}`,
          "score",
          event.seat === viewer ? "You scored" : `${opponentName} scored`,
        );
        break;
      }
      case "turnStarted":
        turn = { seat: event.turnPlayer, number: event.number, nonce };
        addNotice(
          `turn:${index}`,
          "turn",
          event.turnPlayer === viewer ? "Your turn" : `${opponentName}'s turn`,
        );
        break;
      case "gameEnded":
        addNotice(
          `result:${event.winner}`,
          "result",
          event.winner === viewer ? "You win" : `${opponentName} wins`,
        );
        break;
      default:
        break;
    }
  }

  // #666: o lote que encerra a partida não anuncia um turno novo; o resultado já ocupa a mesa.
  if (events.some((event) => event.kind === "gameEnded")) {
    return {
      cards,
      battlefields,
      score,
      turn: null,
      conquest,
      notices: notices.filter((notice) => notice.kind !== "turn"),
    };
  }
  return { cards, battlefields, score, turn, conquest, notices };
}
