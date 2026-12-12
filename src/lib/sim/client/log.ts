/**
 * The turn log: the engine's `GameEvent`s as readable pt-BR lines (#110).
 *
 * Pure and React-free, so the panel (#121) and tests share it. It only uses
 * what the viewer may know:
 *
 * - `view` is the viewer's projection (`projectState(state, viewer)`), taken
 *   right after the events. A card is named when the view shows it, when an
 *   event made it public (`cardPlayed` carries its print; a killed unit is
 *   named through its public trash id) and otherwise gets a generic noun
 *   ("uma unidade"), never its raw id.
 * - A draw is named only for its own seat; the opponent's shows the count.
 *
 * Format each intent's events as they arrive, with the view after that
 * intent: a card's id changes when it changes zones (124), so a later view
 * may no longer know an earlier id. A whole log formatted at once still reads
 * well, with generic nouns where an id was retired.
 *
 * The header of a turn is the `turnStarted` line ("Turno 3 — p1"): one per
 * turn, since the engine starts each turn once. Lines before any header in
 * `events` belong to the turn before the first one started there.
 */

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
   * Bookkeeping (phases, steps, Cleanups, decisions) a compact log may hide.
   * Turn headers are not minor.
   */
  readonly minor: boolean;
}

export interface LogContext {
  /** The viewer's projection right after the events. */
  readonly view: GameState;
  readonly defs: CardDefinitionMap;
  readonly viewer: Seat;
}

export interface LogTurn {
  readonly turn: number;
  /** The "Turno N — pX" line; null for setup and for a turn begun before the log. */
  readonly header: LogEntry | null;
  readonly entries: readonly LogEntry[];
}

const PHASES: Readonly<Record<GamePhase, string>> = {
  awaken: "de Despertar",
  beginning: "de Início",
  channel: "de Canalização",
  draw: "de Compra",
  main: "Principal",
  ending: "Final",
};

const STEPS: Readonly<Record<TurnStep, string>> = {
  beginning: "Início",
  scoring: "Pontuação",
  ending: "Final",
  expiration: "Expiração",
};

const DOMAIN_NAMES: Readonly<Record<Domain, string>> = {
  fury: "Fúria",
  calm: "Calma",
  mind: "Mente",
  body: "Corpo",
  chaos: "Caos",
  order: "Ordem",
};

const plural = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`;

function list(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} e ${items.at(-1)}`;
}

/**
 * The public names known for card ids: the cards `viewer` may see in `view`
 * plus what events made public. `visibleCards` keeps a full state passed by
 * mistake from naming a hidden card.
 */
function knownNames(
  events: readonly GameEvent[],
  { view, defs, viewer }: LogContext,
): Map<CardInstanceId, string> {
  const names = new Map<CardInstanceId, string>();
  const nameOfDef = (defId: string): string | undefined =>
    defId === HIDDEN_DEF_ID ? undefined : defs[defId]?.name;
  for (const cid of visibleCards(view, viewer)) {
    const name = nameOfDef(view.cards[cid]!.defId);
    if (name !== undefined) names.set(cid, name);
  }
  for (const event of events) {
    if (event.kind === "cardPlayed") {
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
  // A killed or banished unit and its new card are the same card (124):
  // either name tells the other. Both were public.
  for (const event of events) {
    const pair =
      event.kind === "unitKilled"
        ? [event.unit, event.trashId]
        : event.kind === "banished"
          ? [event.card, event.banishedId]
          : null;
    if (pair === null) continue;
    const name = names.get(pair[1]!) ?? names.get(pair[0]!);
    if (name === undefined) continue;
    for (const cid of pair) names.set(cid!, name);
  }
  return names;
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
  const names = knownNames(events, context);
  const started = events.filter((event) => event.kind === "turnStarted").length;
  let turn = Math.max(0, context.view.turn.number - started);

  /** Name a card and remember it was referred to, or fall back to `noun`. */
  const refsOf = () => {
    const refs: CardInstanceId[] = [];
    const card = (cardId: CardInstanceId | null | undefined, noun: string): string => {
      const name = cardId == null ? undefined : names.get(cardId);
      if (name === undefined) return noun;
      if (!refs.includes(cardId!)) refs.push(cardId!);
      return name;
    };
    return { refs, card };
  };

  const entries: LogEntry[] = [];
  for (const event of events) {
    if (event.kind === "turnStarted") turn = event.number;
    const { refs, card } = refsOf();
    const bf = (cardId: CardInstanceId) => card(cardId, "um campo de batalha");
    const place = (location: Location) =>
      location.kind === "base" ? `a base de ${location.seat}` : bf(location.id);
    let seat: Seat | null = null;
    let minor = false;
    let text: string;

    switch (event.kind) {
      case "turnStarted":
        seat = event.turnPlayer;
        text = `Turno ${event.number} — ${event.turnPlayer}`;
        break;
      case "phaseStarted":
        minor = true;
        text = `Fase ${PHASES[event.phase]}`;
        break;
      case "stepStarted":
        minor = true;
        text = `Etapa de ${STEPS[event.step]}`;
        break;
      case "burnOut":
        seat = event.seat;
        text =
          event.recycled === 0
            ? `${event.seat} sofreu Burn Out com o descarte vazio e ${event.pointTo} ganhou 1 ponto`
            : `${event.seat} sofreu Burn Out: ${plural(event.recycled, "carta", "cartas")} do ` +
              `descarte ${event.recycled === 1 ? "voltou" : "voltaram"} ao baralho e ` +
              `${event.pointTo} ganhou 1 ponto`;
        break;
      case "gameEnded":
        seat = event.winner;
        text =
          event.reason === "concede"
            ? `${event.winner} venceu: o oponente desistiu`
            : `${event.winner} venceu a partida`;
        break;
      case "runeActivated": {
        seat = event.seat;
        const rune = card(event.rune, "uma runa");
        const added =
          "energy" in event.added
            ? `${event.added.energy} de Energia`
            : `${event.added.amount} de Poder de ${DOMAIN_NAMES[event.added.power]}`;
        const verb = event.ability === "exhaust" ? "esgotou" : "reciclou";
        text = `${event.seat} ${verb} ${rune} e adicionou ${added}`;
        break;
      }
      case "cardPlayed":
        seat = event.seat;
        text = `${event.seat} jogou ${card(event.card, "uma carta")}`;
        break;
      case "cardsDrawn": {
        seat = event.seat;
        // 108.7.c: only the drawer sees what it drew, whatever view is given.
        const drawnNames =
          event.seat === viewer ? event.cards.map((cardId) => names.get(cardId)) : [];
        if (drawnNames.length > 0 && drawnNames.every((name) => name !== undefined)) {
          text = `${event.seat} comprou ${list(event.cards.map((cardId) => card(cardId, "")))}`;
        } else {
          text = `${event.seat} comprou ${plural(event.cards.length, "carta", "cartas")}`;
        }
        break;
      }
      case "mulligan":
        seat = event.seat;
        text =
          event.count === 0
            ? `${event.seat} manteve a mão inicial`
            : `${event.seat} trocou ${plural(event.count, "carta", "cartas")} (mulligan)`;
        break;
      case "decisionRequested":
        seat = event.seat;
        minor = true;
        text = `${event.seat} precisa tomar uma decisão`;
        break;
      case "decided":
        seat = event.seat;
        minor = true;
        text = `${event.seat} decidiu`;
        break;
      case "cleanup":
        minor = true;
        text =
          event.special === "combat"
            ? "Limpeza de Combate"
            : event.special === "ending"
              ? "Limpeza Final"
              : "Limpeza";
        break;
      case "unitKilled": {
        seat = event.owner;
        // Refer to the trash card: the unit's board id is retired (124).
        const unit = card(event.trashId, "") || card(event.unit, "uma unidade");
        const by = card(event.attributedTo, "");
        const cause = event.cause === "lethal" ? " por dano letal" : "";
        text = `${unit} de ${event.owner} morreu${cause}${by === "" ? "" : ` (por ${by})`}`;
        break;
      }
      case "battlefieldControlLost":
        seat = event.seat;
        text = `${event.seat} perdeu o controle de ${bf(event.battlefield)}`;
        break;
      case "recalled":
        seat = event.seat;
        text = `${card(event.card, "uma carta")} voltou para a base de ${event.seat}`;
        break;
      case "hiddenRemoved":
        seat = event.owner;
        text = `A carta oculta de ${event.owner} em ${bf(event.battlefield)} foi para o descarte`;
        break;
      case "pointsGained":
        seat = event.seat;
        text = `${event.seat} ganhou ${plural(event.amount, "ponto", "pontos")}`;
        break;
      case "pointsLost":
        seat = event.seat;
        text = `${event.seat} perdeu ${plural(event.amount, "ponto", "pontos")}`;
        break;
      case "scored":
        seat = event.seat;
        text =
          event.method === "conquer"
            ? `${event.seat} conquistou ${bf(event.battlefield)} e pontuou`
            : `${event.seat} manteve ${bf(event.battlefield)} e pontuou`;
        break;
      case "finalPointDenied":
        seat = event.seat;
        text =
          `${event.seat} conquistou ${bf(event.battlefield)} sem ter pontuado em todos os ` +
          `campos de batalha e compra em vez de ganhar o ponto final`;
        break;
      case "controlEstablished":
        seat = event.seat;
        text = `${event.seat} passou a controlar ${bf(event.battlefield)}`;
        break;
      case "showdownStaged":
        text = `Confronto preparado em ${bf(event.battlefield)}`;
        break;
      case "showdownStarted":
        seat = event.focus;
        text = `Confronto em ${bf(event.battlefield)}: ${event.focus} tem o Foco`;
        break;
      case "focusPassed":
        seat = event.from;
        text = `${event.from} passou o Foco para ${event.to}`;
        break;
      case "showdownEnded":
        text = `Fim do confronto em ${bf(event.battlefield)}`;
        break;
      case "combatStaged":
        text = `Combate preparado em ${bf(event.battlefield)}`;
        break;
      case "combatStarted":
        seat = event.attacker;
        text = `${event.attacker} atacou ${event.defender} em ${bf(event.battlefield)}`;
        break;
      case "combatDamageAssigned":
        seat = event.seat;
        text =
          `${event.seat} distribuiu o dano: ` +
          list(event.assignments.map((a) => `${a.amount} em ${card(a.unit, "uma unidade")}`));
        break;
      case "damageDealt": {
        seat = event.responsible;
        const target = card(event.target, "uma unidade");
        const source = card(event.source, "");
        text =
          source === ""
            ? `${target} sofreu ${event.amount} de dano`
            : `${source} causou ${event.amount} de dano a ${target}`;
        break;
      }
      case "unitsHealed": {
        const healed = event.units.map((unit) => card(unit, "uma unidade"));
        text = healed.length === 1 ? `${healed[0]} foi curada` : `${list(healed)} foram curadas`;
        break;
      }
      case "combatEnded":
        if (event.result === "noResult") {
          text = `O combate em ${bf(event.battlefield)} terminou sem vencedor`;
        } else {
          seat = event.result.winner;
          text = `${event.result.winner} venceu o combate em ${bf(event.battlefield)}`;
        }
        break;
      case "unitMoved":
        text =
          `${card(event.unit, "uma unidade")} moveu de ${place(event.from)} ` +
          `para ${place(event.to)}`;
        break;
      case "controllerChanged":
        seat = event.to;
        text = `${event.to} tomou o controle de ${card(event.card, "uma carta")} de ${event.from}`;
        break;
      case "exhausted":
        seat = event.by;
        text = `${card(event.card, "uma carta")} foi exaurida`;
        break;
      case "readied":
        seat = event.by;
        text = `${card(event.card, "uma carta")} foi preparada`;
        break;
      case "stunned":
        seat = event.by;
        text = `${card(event.unit, "uma unidade")} foi atordoada`;
        break;
      case "countersChanged": {
        seat = event.by;
        const target = card(event.card, "uma carta");
        const amount = Math.abs(event.added);
        const what =
          event.counter === "buff"
            ? plural(amount, "bônus", "bônus")
            : plural(amount, `marcador ${event.counter}`, `marcadores ${event.counter}`);
        text =
          event.added > 0
            ? `${target} recebeu ${what}`
            : `${target} ${event.spent ? "gastou" : "perdeu"} ${what}`;
        break;
      }
      case "xpChanged":
        seat = event.seat;
        text =
          event.amount > 0
            ? `${event.seat} ganhou ${event.amount} XP`
            : `${event.seat} gastou ${-event.amount} XP`;
        break;
      case "runesChanneled":
        seat = event.seat;
        text = `${event.seat} canalizou ${plural(event.runes.length, "runa", "runas")}`;
        break;
      case "drew": {
        seat = event.seat;
        const drawn = event.seat === viewer ? event.cards.map((cid) => card(cid, "uma carta")) : [];
        text =
          drawn.length > 0
            ? `${event.seat} comprou ${list(drawn)}`
            : `${event.seat} comprou ${plural(event.cards.length, "carta", "cartas")}`;
        break;
      }
      case "discarded":
        seat = event.seat;
        text =
          `${event.seat} descartou ${list(event.cards.map((cid) => card(cid, "uma carta")))}` +
          (event.random ? " ao acaso" : "");
        break;
      case "recycled":
        seat = event.seat;
        text = `${event.seat} reciclou ${plural(event.count, "carta", "cartas")}`;
        break;
      case "banished":
        seat = event.owner;
        text = `${card(event.banishedId, "uma carta")} foi banida`;
        break;
      case "returnedToHand":
        seat = event.owner;
        text = `${card(event.card, "uma carta")} voltou para a mão de ${event.owner}`;
        break;
      case "revealed":
        seat = event.seat;
        text = `${event.seat} revelou ${list(event.cards.map((cid) => card(cid, "uma carta")))}`;
        break;
      case "looked":
        seat = event.seat;
        text =
          `${event.seat} olhou ${plural(event.count, "carta", "cartas")} do topo do baralho` +
          (event.owner === event.seat ? "" : ` de ${event.owner}`);
        break;
      case "predicted":
        seat = event.seat;
        text =
          `${event.seat} previu ${plural(event.count, "carta", "cartas")} e reciclou ` +
          `${event.recycled}`;
        break;
      case "burned":
        seat = event.seat;
        text = `${event.seat} queimou ${plural(event.cards.length, "carta", "cartas")} do baralho`;
        break;
      default:
        return unknownKind(event);
    }

    // A line opening with a generic noun ("uma unidade …") starts capitalized.
    if (/^u/.test(text)) text = `U${text.slice(1)}`;
    entries.push({ turn, seat, kind: event.kind, text, cardRefs: refs, minor });
  }
  return entries;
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
