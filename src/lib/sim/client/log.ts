/**
 * The turn log: the engine's `GameEvent`s as readable English lines in the
 * official vocabulary of DESIGN.md (#110, #150). Seats read from the viewer's
 * side ("You", "Opponent"); numbers are digits.
 *
 * Pure and React-free, so the panel (#121) and tests share it. It only uses
 * what the viewer may know:
 *
 * - `view` is the viewer's projection (`projectState(state, viewer)`), taken
 *   right after the events. A card is named when the view shows it, when an
 *   event made it public (`cardPlayed` carries its print; a killed unit is
 *   named through its public trash id) and otherwise gets a generic noun
 *   ("a unit"), never its raw id.
 * - A draw is named only for its own seat; the opponent's shows the count.
 *
 * Format each intent's events as they arrive, with the view after that
 * intent: a card's id changes when it changes zones (124), so a later view
 * may no longer know an earlier id. A whole log formatted at once still reads
 * well, with generic nouns where an id was retired.
 *
 * The header of a turn is the `turnStarted` line ("Turn 3 · You"): one per
 * turn, since the engine starts each turn once. Lines before any header in
 * `events` belong to the turn before the first one started there.
 */

import { DEFAULT_SEAT_NAMES } from "./seat-names";
import { playerTurnNumbers } from "./turn-number";
import {
  HIDDEN_DEF_ID,
  visibleCards,
  type CardDefinitionMap,
  type CardInstanceId,
  type Domain,
  type GameEvent,
  type GamePhase,
  type GameState,
  type Location,
  type Seat,
  type TurnStep,
} from "@/lib/sim/engine";

export type LogKind = GameEvent["kind"];

export interface LogEntry {
  /** The turn the line belongs to; 0 during setup (mulligans). */
  readonly turn: number;
  /** The seat that acted or is concerned, when there is one. */
  readonly seat: Seat | null;
  readonly kind: LogKind;
  readonly text: string;
  /** The cards the line names, for the UI to highlight; never a hidden card. */
  readonly cardRefs: readonly CardInstanceId[];
  /**
   * The name each `cardRefs` item has in `text` (same order), so the UI can tell
   * the name apart in the line.
   */
  readonly cardNames: readonly string[];
  /**
   * Bookkeeping (phases, steps, Cleanups, decisions) a compact log may hide.
   * Turn headers are not minor.
   */
  readonly minor: boolean;
  /**
   * Only on a Rune's Add line (`runeActivated`): who acted ("You") and what it
   * added, so `mergePayments` can fold consecutive lines into one (#732).
   */
  readonly payment?: RunePayment;
}

/** What Rune lines added: Energy and Power by domain, in order of appearance. */
export interface RunePayment {
  readonly actor: string;
  readonly energy: number;
  readonly power: readonly (readonly [Domain, number])[];
}

export interface LogContext {
  /** The viewer's projection right after the events. */
  readonly view: GameState;
  readonly defs: CardDefinitionMap;
  readonly viewer: Seat;
  /**
   * The print (`defId`) the viewer saw for card ids of the events when they
   * happened (`seenCards`, #669). It names a card the current `view` no longer
   * shows under that id: a Rune recycled to the Rune Deck, a unit that died.
   */
  readonly seen?: SeenCards;
  /** How the other seat is named: "Bot" against the bot (#749); "Opponent" by default. */
  readonly opponentName?: "Opponent" | "Bot";
  /** Neutral spectator log: "Player 1"/"Player 2" instead of "You"/"Opponent". */
  readonly spectator?: boolean;
  /**
   * Seats named by their player name instead of "You"/"Opponent" (replays,
   * #1364). A named viewer reads in the third person.
   */
  readonly playerNames?: Readonly<Partial<Record<Seat, string>>>;
}

/** Card id → the `defId` a seat saw for it (never a hidden card). */
export type SeenCards = Readonly<Record<string, string>>;

/** Every card id an event names, at any depth. */
function eventCardIds(
  events: readonly GameEvent[],
  isCard: (value: string) => boolean,
): Set<CardInstanceId> {
  const ids = new Set<CardInstanceId>();
  const walk = (value: unknown): void => {
    if (typeof value === "string") {
      if (isCard(value)) ids.add(value as CardInstanceId);
    } else if (Array.isArray(value)) {
      for (const item of value) walk(item);
    } else if (value !== null && typeof value === "object") {
      for (const item of Object.values(value)) walk(item);
    }
  };
  walk(events);
  return ids;
}

/**
 * What `viewer` saw of the cards `events` name, in the full states right
 * before and right after them (#669): the print of each id the viewer could
 * see in either one (the state after wins). Kept with each log entry, it lets
 * a log formatted later still name a card that has since changed zones or
 * been hidden. Hidden cards never enter it.
 */
export function seenCards(
  before: GameState,
  after: GameState,
  events: readonly GameEvent[],
  viewer: Seat,
): SeenCards {
  const ids = eventCardIds(events, (value) => value in before.cards || value in after.cards);
  const seen: Record<string, string> = {};
  if (ids.size === 0) return seen;
  for (const state of [before, after]) {
    const visible = visibleCards(state, viewer);
    for (const cid of ids) {
      if (!visible.has(cid)) continue;
      const defId = state.cards[cid]?.defId;
      if (defId !== undefined && defId !== HIDDEN_DEF_ID) seen[cid] = defId;
    }
  }
  return seen;
}

export interface LogTurn {
  readonly turn: number;
  /** The "Turn N · You" line; null for setup and for a turn begun before the log. */
  readonly header: LogEntry | null;
  readonly entries: readonly LogEntry[];
}

const PHASES: Readonly<Record<GamePhase, string>> = {
  awaken: "Awaken",
  beginning: "Beginning",
  channel: "Channel",
  draw: "Draw",
  main: "Main",
  ending: "Ending",
};

const STEPS: Readonly<Record<TurnStep, string>> = {
  beginning: "Beginning",
  scoring: "Scoring",
  ending: "Ending",
  expiration: "Expiration",
};

const DOMAIN_NAMES: Readonly<Record<Domain, string>> = {
  fury: "Fury",
  calm: "Calm",
  mind: "Mind",
  body: "Body",
  chaos: "Chaos",
  order: "Order",
};

/** How long an effect lasts, in the words of the cards ("this turn"); "" when it is for good. */
function durationPhrase(duration: string, seat: Seat, viewer?: Seat, spectator = false): string {
  switch (duration) {
    case "thisTurn":
      return "this turn";
    case "thisCombat":
      return "this combat";
    case "untilEndOfNextTurn":
      return "until the end of next turn";
    case "untilYourNextTurn":
      return `until ${spectator ? "their" : viewer === undefined || seat === viewer ? "your" : "their"} next turn`;
    case "untilYourNextEndingPhase":
      return `until ${spectator ? "their" : viewer === undefined || seat === viewer ? "your" : "their"} next Ending Phase`;
    default:
      return "";
  }
}

const plural = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`;

function list(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

interface SeatWords {
  who(seat: Seat): string;
  whom(seat: Seat): string;
  whose(seat: Seat): string;
  has(seat: Seat): string;
  own(seat: Seat): string;
}

/** How the log names the seats: from the viewer's side, never "p1"/"p2". */
function seatWords(
  viewer: Seat,
  other: "Opponent" | "Bot" = "Opponent",
  spectator = false,
  names: Readonly<Partial<Record<Seat, string>>> = {},
): SeatWords {
  if (spectator) {
    const name = (seat: Seat) => names[seat] ?? DEFAULT_SEAT_NAMES[seat];
    return {
      who: (seat) => name(seat),
      whom: (seat) => name(seat),
      whose: (seat) => `${name(seat)}'s`,
      has: (seat) => `${name(seat)} has`,
      own: () => "their",
    };
  }
  const you = (seat: Seat) => seat === viewer && names[seat] === undefined;
  const them = (seat: Seat) => names[seat] ?? other;
  return {
    /** Subject: "You" or "Opponent". */
    who: (seat: Seat) => (you(seat) ? "You" : them(seat)),
    /** Object: "you" or "Opponent". */
    whom: (seat: Seat) => (you(seat) ? "you" : them(seat)),
    /** Possessive: "your" or "Opponent's". */
    whose: (seat: Seat) => (you(seat) ? "your" : `${them(seat)}'s`),
    /** "you have" or "Opponent has". */
    has: (seat: Seat) => (you(seat) ? "you have" : `${them(seat)} has`),
    /** "your" or "their", after the seat was named. */
    own: (seat: Seat) => (you(seat) ? "your" : "their"),
  };
}

/**
 * The public names known for card ids: the cards `viewer` may see in `view`
 * plus what events made public. `visibleCards` keeps a full state passed by
 * mistake from naming a hidden card.
 */
function knownNames(
  events: readonly GameEvent[],
  { view, defs, viewer, seen, spectator }: LogContext,
): Map<CardInstanceId, string> {
  const names = new Map<CardInstanceId, string>();
  const nameOfDef = (defId: string): string | undefined =>
    defId === HIDDEN_DEF_ID ? undefined : defs[defId]?.name;
  if (spectator === true) {
    // The spectator view only carries public cards plus hidden handles.
    for (const [cid, card] of Object.entries(view.cards)) {
      const name = nameOfDef(card.defId);
      if (name !== undefined) names.set(cid as CardInstanceId, name);
    }
  } else {
    for (const cid of visibleCards(view, viewer)) {
      const name = nameOfDef(view.cards[cid]!.defId);
      if (name !== undefined) names.set(cid, name);
    }
  }
  // What the viewer saw when the events happened names ids the view retired.
  for (const [cid, defId] of Object.entries(seen ?? {})) {
    const name = nameOfDef(defId);
    if (name !== undefined) names.set(cid as CardInstanceId, name);
  }
  for (const event of events) {
    if (event.kind === "cardPlayed" || event.kind === "tokenCeasedToExist") {
      const name = nameOfDef(event.defId);
      if (name !== undefined) names.set(event.card, name);
    }
    if (event.kind === "revealed") {
      event.cards.forEach((cid, i) => {
        const name = nameOfDef(event.defIds[i] ?? HIDDEN_DEF_ID);
        if (name !== undefined) names.set(cid, name);
      });
    }
  }
  // A killed, banished or returned unit and its new card are the same card (124):
  // either name tells the other. Both were public.
  for (const event of events) {
    const pair =
      event.kind === "unitKilled"
        ? [event.unit, event.trashId]
        : event.kind === "banished"
          ? [event.card, event.banishedId]
          : event.kind === "returnedToHand"
            ? [event.card, event.handId]
            : null;
    if (pair === null) continue;
    const name = names.get(pair[1]!) ?? names.get(pair[0]!);
    if (name === undefined) continue;
    for (const cid of pair) names.set(cid!, name);
  }
  return names;
}

/**
 * The `seen` of several log entries for `viewer`, in one map (card ids are
 * unique for the whole game), for formatting their events together.
 */
export function mergeSeen(
  entries: readonly { readonly seen?: Readonly<Partial<Record<Seat, SeenCards>>> }[],
  viewer: Seat,
): SeenCards {
  const merged: Record<string, string> = {};
  for (const entry of entries) Object.assign(merged, entry.seen?.[viewer]);
  return merged;
}

function unknownKind(event: never): never {
  throw new Error(`formatEvents: no format for event kind ${(event as GameEvent).kind}`);
}

/**
 * The log lines of `events`, one per event, in order. Throws on an event kind
 * it does not know, so a new kind cannot slip through unformatted.
 */
export function formatEvents(events: readonly GameEvent[], context: LogContext): LogEntry[] {
  const { viewer } = context;
  const spectator = context.spectator === true;
  const ownSeat = (seat: Seat) => !spectator && seat === viewer;
  const { who, whom, whose, has, own } = seatWords(
    viewer,
    context.opponentName,
    spectator,
    context.playerNames,
  );
  const names = knownNames(events, context);
  const boardRefs = new Map<CardInstanceId, CardInstanceId>();
  for (const event of events) {
    if (event.kind === "playedCardEntered") boardRefs.set(event.source, event.card);
  }
  const started = events.filter((event) => event.kind === "turnStarted").length;
  const playerTurns = playerTurnNumbers(events, context.view.turn);
  let turn = Math.max(0, context.view.turn.number - started);

  /** Name a card and remember it was referred to, or fall back to `noun`. */
  const refsOf = () => {
    const refs: CardInstanceId[] = [];
    const refNames: string[] = [];
    const card = (cardId: CardInstanceId | null | undefined, noun: string): string => {
      const name = cardId == null ? undefined : names.get(cardId);
      if (name === undefined) return noun;
      if (!refs.includes(cardId!)) {
        refs.push(cardId!);
        refNames.push(name);
      }
      return name;
    };
    return { refs, refNames, card };
  };

  // `leftBoard` underlies a kill, banishment or return that already has its own line.
  const coveredByLeave = new Set<CardInstanceId>();
  for (const event of events) {
    if (event.kind === "unitKilled") coveredByLeave.add(event.unit);
    else if (event.kind === "banished" || event.kind === "returnedToHand") {
      coveredByLeave.add(event.card);
    }
  }
  const entries: LogEntry[] = [];
  for (const event of events) {
    if (event.kind === "leftBoard" && coveredByLeave.has(event.card)) continue;
    if (event.kind === "turnStarted") turn = event.number;
    const { refs, refNames, card } = refsOf();
    const bf = (cardId: CardInstanceId) => card(cardId, "a Battlefield");
    const place = (location: Location) =>
      location.kind === "base" ? `${whose(location.seat)} Base` : bf(location.id);
    let seat: Seat | null = null;
    let minor = false;
    let payment: RunePayment | undefined;
    let text: string;

    switch (event.kind) {
      case "turnStarted":
        seat = event.turnPlayer;
        text = `Turn ${playerTurns.get(event) ?? event.number} · ${who(event.turnPlayer)}${event.extra ? " · Additional Turn" : ""}`;
        break;
      case "phaseStarted":
        minor = true;
        text = `${PHASES[event.phase]} phase`;
        break;
      case "stepStarted":
        minor = true;
        text = `${STEPS[event.step]} step`;
        break;
      case "burnOut":
        seat = event.seat;
        text =
          event.recycled === 0
            ? `${who(event.seat)} burned out with an empty trash and ` +
              `${whom(event.pointTo)} gained 1 point`
            : `${who(event.seat)} burned out: ${plural(event.recycled, "card", "cards")} ` +
              `went from the trash back to the deck and ${whom(event.pointTo)} gained 1 point`;
        break;
      case "gameEnded":
        seat = event.winner;
        text =
          event.reason === "concede"
            ? `${who(event.winner)} won: ${whom(event.winner === "p1" ? "p2" : "p1")} conceded`
            : `${who(event.winner)} won the game`;
        break;
      case "runeActivated": {
        seat = event.seat;
        const rune = card(event.rune, "a Rune");
        const added =
          "energy" in event.added
            ? `${event.added.energy} Energy`
            : `${event.added.amount} ${DOMAIN_NAMES[event.added.power]} Power`;
        const verb = event.ability === "exhaust" ? "exhausted" : "recycled";
        text = `${who(event.seat)} ${verb} ${rune} and added ${added}`;
        payment = {
          actor: who(event.seat),
          energy: "energy" in event.added ? event.added.energy : 0,
          power: "energy" in event.added ? [] : [[event.added.power, event.added.amount]],
        };
        break;
      }
      case "cardPlayed":
        seat = event.seat;
        // 829: a spell played from the Trash through Flow.
        text = `${who(event.seat)} played ${card(event.card, "a card")}${
          event.playedVia === "flow" ? " with Flow" : ""
        }`;
        break;
      case "cardResolved":
        // Engine-internal trigger event (420.4.a), not shown in the public log.
        seat = event.seat;
        minor = true;
        text = `${card(event.card, "A card")} finished resolving`;
        break;
      case "playedCardEntered":
        seat = event.seat;
        minor = true;
        text = `${card(event.card, "A card")} entered the Board`;
        break;
      case "abilityActivated":
        seat = event.seat;
        text =
          event.source === null
            ? `${who(event.seat)} used an ability`
            : `${who(event.seat)} used an ability of ${card(event.source, "a card")}`;
        break;
      case "attached":
        seat = event.seat;
        text = `${who(event.seat)} attached ${card(event.card, "a card")} to ${card(event.unit, "a card")}`;
        break;
      case "cardsDrawn": {
        seat = event.seat;
        // 108.7.c: only the drawer sees what it drew, whatever view is given.
        const drawnNames = ownSeat(event.seat)
          ? event.cards.map((cardId) => names.get(cardId))
          : [];
        if (drawnNames.length > 0 && drawnNames.every((name) => name !== undefined)) {
          text = `${who(event.seat)} drew ${list(event.cards.map((cardId) => card(cardId, "")))}`;
        } else {
          text = `${who(event.seat)} drew ${plural(event.cards.length, "card", "cards")}`;
        }
        break;
      }
      case "mulliganChosen":
        seat = event.seat;
        text = `${who(event.seat)} locked in ${own(event.seat)} mulligan`;
        break;
      case "mulligan":
        seat = event.seat;
        text =
          event.count === 0
            ? `${who(event.seat)} kept ${own(event.seat)} opening hand`
            : `${who(event.seat)} mulliganed ${plural(event.count, "card", "cards")}`;
        break;
      case "battlefieldChosen":
        seat = event.seat;
        text = `${who(event.seat)} chose a battlefield`;
        break;
      case "battlefieldsRevealed": {
        const named = event.battlefields.map((entry) => card(entry.card, "a battlefield"));
        text = named.length > 0 ? `Battlefields revealed: ${list(named)}` : "Battlefields revealed";
        break;
      }
      case "coinToss":
        seat = event.winner;
        text = event.previousLoser
          ? `${who(event.winner)} got to choose the turn order`
          : `${who(event.winner)} won the coin toss`;
        break;
      case "turnOrderChosen":
        seat = event.seat;
        text = `${who(event.seat)} chose to go ${event.order}`;
        break;
      case "optionalSkipped": {
        seat = event.seat;
        const source = event.source === undefined ? undefined : names.get(event.source);
        text = `${source === undefined ? "An optional effect" : `${source}'s optional effect`} was skipped: nothing valid to choose`;
        break;
      }
      case "decisionRequested":
        seat = event.seat;
        minor = true;
        text =
          event.decision === "yesNo"
            ? `${who(event.seat)} may use an optional effect`
            : `${who(event.seat)} must make a decision`;
        break;
      case "decided":
        seat = event.seat;
        minor = true;
        text =
          event.decision === "yesNo" && event.answer !== undefined
            ? `${who(event.seat)} ${event.answer ? "used" : "skipped"} the optional effect`
            : `${who(event.seat)} decided`;
        break;
      case "targeted": {
        seat = event.seat;
        const targets = list(event.targets.map((target) => card(target, "a card")));
        const source = event.source === null ? "" : card(event.source, "");
        // An ability's source is the card acting (#762): it is the subject, not the player.
        text =
          source === ""
            ? `${who(event.seat)} targeted ${targets}`
            : event.sourceType === "ability"
              ? `${source}'s ability targeted ${targets}`
              : `${who(event.seat)} targeted ${targets} with ${source}`;
        break;
      }
      case "mightGiven": {
        seat = event.seat;
        const sign = event.amount > 0 ? "+" : "";
        const span = durationPhrase(event.duration, event.seat, viewer, spectator);
        text =
          `${card(event.source, "a card")} gave ${sign}${event.amount} Might to ` +
          `${card(event.unit, "a unit")}${span === "" ? "" : ` ${span}`}`;
        break;
      }
      case "countered": {
        seat = event.seat;
        const noun = event.itemKind === "card" ? "spell" : "ability";
        const name = event.itemKind === "card" ? card(event.source, "") : "";
        text = `${whose(event.seat)} ${name === "" ? noun : name} was countered`;
        break;
      }
      case "chainItemRemoved":
        seat = event.seat;
        text = `${whose(event.seat)} triggered ability left the chain: no legal targets`;
        break;
      case "cleanup":
        minor = true;
        text =
          event.special === "combat"
            ? "Combat Cleanup"
            : event.special === "ending"
              ? "Ending Cleanup"
              : "Cleanup";
        break;
      case "tokenCeasedToExist": {
        seat = event.seat;
        minor = true;
        const name = card(event.card, "");
        text = name === "" ? "A token ceased to exist" : `${name} token ceased to exist`;
        break;
      }
      case "leftBoard":
        // The permanent's next zone logs the move itself; nothing extra to say.
        minor = true;
        text = `${card(event.card, "A card")} left the board`;
        break;
      case "unitKilled": {
        seat = event.owner;
        // Refer to the trash card: the unit's board id is retired (124).
        const unit = card(event.trashId, "") || card(event.unit, "unit");
        const by = card(event.attributedTo, "");
        const cause = event.cause === "lethal" ? " to lethal damage" : "";
        const killer = by === "" ? "" : ` (by ${by})`;
        text = `${whose(event.owner)} ${unit} died${cause}${killer}`;
        break;
      }
      case "battlefieldControlLost":
        seat = event.seat;
        text = `${who(event.seat)} lost control of ${bf(event.battlefield)}`;
        break;
      case "recalled":
        seat = event.seat;
        text = `${card(event.card, "a card")} returned to ${whose(event.seat)} Base`;
        break;
      case "cardHidden":
        seat = event.seat;
        text = `${who(event.seat)} hid a card at ${bf(event.battlefield)}`;
        break;
      case "hiddenRemoved":
        seat = event.owner;
        text = `${whose(event.owner)} hidden card at ${bf(event.battlefield)} went to the trash`;
        break;
      case "pointsGained":
        seat = event.seat;
        text = `${who(event.seat)} gained ${plural(event.amount, "point", "points")}`;
        break;
      case "pointsLost":
        seat = event.seat;
        text = `${who(event.seat)} lost ${plural(event.amount, "point", "points")}`;
        break;
      case "scored":
        seat = event.seat;
        text =
          event.method === "conquer"
            ? `${who(event.seat)} conquered ${bf(event.battlefield)} and scored`
            : `${who(event.seat)} held ${bf(event.battlefield)} and scored`;
        break;
      case "finalPointDenied":
        seat = event.seat;
        text =
          `${who(event.seat)} conquered ${bf(event.battlefield)} without having scored every ` +
          `Battlefield: a draw instead of the final point`;
        break;
      case "controlEstablished":
        seat = event.seat;
        text = `${who(event.seat)} took control of ${bf(event.battlefield)}`;
        break;
      case "showdownStaged":
        text = `Showdown staged at ${bf(event.battlefield)}`;
        break;
      case "showdownStarted":
        seat = event.focus;
        text = `Showdown at ${bf(event.battlefield)}: ${has(event.focus)} Focus`;
        break;
      case "focusPassed":
        seat = event.from;
        text = `${who(event.from)} passed Focus to ${whom(event.to)}`;
        break;
      case "showdownEnded":
        seat = event.passedBy ?? null;
        text =
          event.passedBy === undefined
            ? `Showdown at ${bf(event.battlefield)} ended`
            : `${who(event.passedBy)} passed Focus; Showdown at ${bf(event.battlefield)} ended`;
        break;
      case "combatStaged":
        text = `Combat staged at ${bf(event.battlefield)}`;
        break;
      case "combatStarted":
        seat = event.attacker;
        text =
          `${who(event.attacker)} attacked ${whom(event.defender)} ` +
          `at ${bf(event.battlefield)}`;
        break;
      case "combatDamageAssigned":
        seat = event.seat;
        text =
          `${who(event.seat)} assigned damage: ` +
          list(event.assignments.map((a) => `${a.amount} to ${card(a.unit, "a unit")}`));
        break;
      case "damageDealt": {
        seat = event.responsible;
        const target = card(event.target, "a unit");
        const source = card(event.source, "");
        text =
          source === ""
            ? `${target} took ${event.amount} damage`
            : `${source} dealt ${event.amount} damage to ${target}`;
        break;
      }
      case "damagePrevented": {
        seat = event.responsible;
        text = `${event.amount} damage to ${card(event.target, "a unit")} was prevented`;
        break;
      }
      case "unitDesignated":
        seat = event.seat;
        text =
          `${card(event.unit, "a unit")} became ` +
          `${event.role === "attacker" ? "an Attacker" : "a Defender"} at ${bf(event.battlefield)}`;
        break;
      case "unitsHealed": {
        const healed = event.units.map((unit) => card(unit, "a unit"));
        text = healed.length === 1 ? `${healed[0]} was healed` : `${list(healed)} were healed`;
        break;
      }
      case "combatEnded":
        if (event.result === "noResult") {
          text = `The Combat at ${bf(event.battlefield)} ended with no winner`;
        } else {
          seat = event.result.winner;
          text = `${who(event.result.winner)} won the Combat at ${bf(event.battlefield)}`;
        }
        break;
      case "unitMoved":
        text =
          `${card(event.unit, "a unit")} moved from ${place(event.from)} ` +
          `to ${place(event.to)}`;
        break;
      case "controllerChanged":
        seat = event.to;
        text =
          `${who(event.to)} took control of ${card(event.card, "a card")} ` +
          `from ${whom(event.from)}`;
        break;
      case "exhausted":
        seat = event.by;
        text = `${card(event.card, "a card")} was exhausted`;
        break;
      case "readied":
        seat = event.by;
        text = `${who(event.by)} readied ${card(event.card, "a card")}`;
        break;
      case "becameEmpowered":
        seat = event.by;
        text = `${card(event.card, "a card")} became Empowered`;
        break;
      case "stunned":
        seat = event.by;
        text = `${card(event.unit, "a unit")} was stunned`;
        break;
      case "becameMighty":
        text = `${card(event.unit, "A unit")} became Mighty`;
        break;
      case "mightChanged":
        minor = true;
        seat = context.view.cards[event.unit]?.controller ?? null;
        text = `${card(event.unit, "a unit")}'s Might changed from ${event.from} to ${event.to}`;
        break;
      case "countersChanged": {
        seat = event.by;
        const target = card(event.card, "a card");
        const amount = Math.abs(event.added);
        const what =
          event.counter === "buff"
            ? plural(amount, "buff", "buffs")
            : plural(amount, `${event.counter} counter`, `${event.counter} counters`);
        text =
          event.added > 0
            ? `${target} gained ${what}`
            : `${target} ${event.spent ? "spent" : "lost"} ${what}`;
        break;
      }
      case "xpChanged":
        seat = event.seat;
        text =
          event.amount > 0
            ? `${who(event.seat)} gained ${event.amount} XP`
            : `${who(event.seat)} spent ${-event.amount} XP`;
        break;
      case "runesChanneled":
        seat = event.seat;
        {
          const named = event.runes.map((rune) => card(rune, ""));
          text =
            named.length > 0 && named.every((name) => name !== "")
              ? `${who(event.seat)} channeled ${list(named)}`
              : `${who(event.seat)} channeled ${plural(event.runes.length, "Rune", "Runes")}`;
        }
        break;
      case "drew": {
        seat = event.seat;
        const drawn = ownSeat(event.seat) ? event.cards.map((cid) => card(cid, "a card")) : [];
        text =
          drawn.length > 0
            ? `${who(event.seat)} drew ${list(drawn)}`
            : `${who(event.seat)} drew ${plural(event.cards.length, "card", "cards")}`;
        break;
      }
      case "discarded":
        seat = event.seat;
        text =
          `${who(event.seat)} discarded ${list(event.cards.map((cid) => card(cid, "a card")))}` +
          (event.random ? " at random" : "");
        break;
      case "recycled":
        seat = event.seat;
        text = `${who(event.seat)} recycled ${plural(event.count, "card", "cards")}`;
        break;
      case "banished":
        seat = event.owner;
        text = `${card(event.banishedId, "a card")} was banished`;
        break;
      case "returnedToHand":
        seat = event.owner;
        text = `${card(event.card, "a card")} returned to ${whose(event.owner)} hand`;
        break;
      case "revealed":
        seat = event.seat;
        text = `${who(event.seat)} revealed ${list(event.cards.map((cid) => card(cid, "a card")))}`;
        break;
      case "looked":
        seat = event.seat;
        text =
          `${who(event.seat)} looked at the top ${plural(event.count, "card", "cards")} of ` +
          `${event.owner === event.seat ? own(event.seat) : whose(event.owner)} deck`;
        break;
      case "predicted":
        seat = event.seat;
        text =
          `${who(event.seat)} predicted ${plural(event.count, "card", "cards")} and recycled ` +
          `${event.recycled}`;
        break;
      case "burned":
        seat = event.seat;
        text =
          `${who(event.seat)} burned ${plural(event.cards.length, "card", "cards")} ` +
          `from ${own(event.seat)} deck`;
        break;
      default:
        return unknownKind(event);
    }

    // A line opening with a generic noun or "your" ("a unit …") starts capitalized.
    if (/^(?:a|your) /.test(text)) text = `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
    entries.push({
      turn,
      seat,
      kind: event.kind,
      text,
      cardRefs: refs.map((ref) => boardRefs.get(ref) ?? ref),
      cardNames: refNames,
      minor,
      ...(payment === undefined ? {} : { payment }),
    });
  }
  return entries;
}

/** "You paid 4: 2 Energy + 2 Fury Power". */
function paymentText(payment: RunePayment): string {
  const parts: string[] = [];
  if (payment.energy > 0) parts.push(`${payment.energy} Energy`);
  for (const [domain, amount] of payment.power)
    parts.push(`${amount} ${DOMAIN_NAMES[domain]} Power`);
  const total = payment.energy + payment.power.reduce((sum, [, amount]) => sum + amount, 0);
  return `${payment.actor} paid ${total}: ${parts.join(" + ")}`;
}

/**
 * Folds `next`, a Rune's Add line, into `previous`, the line right before it in
 * the same turn and by the same seat (#732). Returns null when they do not fold
 * (`previous` is not a Rune line). Paying a card's cost makes one such line per
 * Rune; together they read "You paid 4: 2 Energy + 2 Fury Power".
 */
export function mergePayments(previous: LogEntry, next: LogEntry): LogEntry | null {
  const a = previous.payment;
  const b = next.payment;
  if (a === undefined || b === undefined) return null;
  if (previous.turn !== next.turn || previous.seat !== next.seat || a.actor !== b.actor)
    return null;
  const power = new Map<Domain, number>(a.power);
  for (const [domain, amount] of b.power) power.set(domain, (power.get(domain) ?? 0) + amount);
  const payment: RunePayment = {
    actor: a.actor,
    energy: a.energy + b.energy,
    power: [...power],
  };
  // A merged line names no Rune: the Runes are bookkeeping, the cost is the point.
  return {
    ...previous,
    text: paymentText(payment),
    cardRefs: [],
    cardNames: [],
    minor: previous.minor && next.minor,
    payment,
  };
}

/**
 * Group log lines by turn, in order: each group holds its header (when the
 * log has it) and the other lines of that turn.
 */
export function groupLogByTurn(entries: readonly LogEntry[]): LogTurn[] {
  const groups: { turn: number; header: LogEntry | null; entries: LogEntry[] }[] = [];
  for (const entry of entries) {
    let group = groups.at(-1);
    if (group === undefined || group.turn !== entry.turn) {
      group = { turn: entry.turn, header: null, entries: [] };
      groups.push(group);
    }
    if (entry.kind === "turnStarted" && group.header === null) group.header = entry;
    else group.entries.push(entry);
  }
  return groups;
}
