/**
 * Modelo de leitura da mesa: transforma a projeção de um assento
 * (`projectState`) em dados planos que os componentes da mesa recebem por
 * props. Puro: lê o estado e as definições, não muda nada. Tudo que o jogador
 * vê sai daqui em inglês com o vocabulário oficial.
 */

import {
  BUFF_COUNTER,
  DEFAULT_RULES,
  HIDDEN_DEF_ID,
  isHandle,
  isUnitLike as isUnitLikeInState,
  keywordsOf,
  opponentOf,
  resolveMight,
  sumCombatMight,
  victoryScoreOf,
  type CardDefinitionMap,
  type CardInstanceId,
  type CardType,
  type Domain,
  type EffectProvider,
  type GameState,
  isBaronPit,
  type KeywordInstance,
  type PowerSymbol,
  type RunePool,
  type Seat,
  type TurnPhase,
} from "@/lib/sim/engine";
import {
  findCatalogCard,
  findTokenPrint,
  tokenCreatorCard,
  tokenFallbackRules,
} from "@/lib/sim/cards";
import { normalizeSeatCosmetics, type SeatCosmetics } from "@/lib/cosmetics";
import { showdownSummary, spectatorSeatName } from "./combat";
import type { SeatNames } from "./seat-names";

export interface MightView {
  readonly printed: number;
  /** Effective Might after the 4 layers (143.2.a.1); may be negative. */
  readonly effective: number;
}

export interface CardView {
  readonly id: string;
  /** The viewer cannot see this card (hand of the opponent, a hidden facedown card). */
  readonly hidden: boolean;
  readonly name: string;
  readonly type: CardType | null;
  readonly domains: readonly Domain[];
  readonly energyCost: number | null;
  readonly powerCost: readonly PowerSymbol[];
  /** Units and unit gears (Orianna, Upgrade!!!). */
  readonly might: MightView | null;
  readonly damage: number;
  readonly exhausted: boolean;
  readonly stunned: boolean;
  /** Buff counters on it (701). */
  readonly buffs: number;
  /** Display labels of its current keywords ("Assault 2", "Tank"). */
  readonly keywords: readonly string[];
  readonly owner: Seat;
  readonly controller: Seat;
  /** For a Card Attached to a unit: the unit it is attached to (718). */
  readonly attachedTo?: string | null;
  /** Names of the cards Attached to this card (435.1.c). */
  readonly attachments?: readonly string[];
  /** In a Facedown Zone and visible to the viewer only (their own facedown card). */
  readonly facedown?: boolean;
  /**
   * Official art (catalog). Null for a hidden card, a facedown one (the art
   * would reveal it) and a card without art: the UI then draws the text tile.
   */
  readonly imageUrl: string | null;
  /** A token (Recruit, Sand Soldier…): without art the table draws a placeholder (#754). */
  readonly token?: boolean;
  /** Tags of the card ("Shurima"), shown by the token placeholder. */
  readonly tags?: readonly string[];
  /**
   * Printless token: art of the creator card (Azir for Sand Soldier), cropped behind
   * the drawn token frame (#865). Absent for printed tokens and ordinary cards.
   */
  readonly tokenBackdropUrl?: string | null;
  /** Printed rules text of the card (catalog), for the large preview; empty when hidden. */
  readonly rulesText: readonly string[];
  /** Accessible name: "Annie - Fiery, unit, cost 5, 4 Might, ready". */
  readonly label: string;
  /**
   * Units only: the gear attached to it (Equip, Quick-Draw), drawn on the unit
   * instead of as loose cards; `attachments` keeps their names. Absent when
   * nothing is attached (#618).
   */
  readonly equipped?: readonly CardView[];
}

export interface RuneView {
  readonly id: string;
  readonly domain: Domain | null;
  readonly exhausted: boolean;
  readonly label: string;
  /** Printed name of the rune card ("Fury Rune"). */
  readonly name: string;
  /** Official rune card art from the catalog; null when the deck uses a synthetic rune. */
  readonly imageUrl: string | null;
}

export interface RuneDeckView {
  readonly name: string;
  readonly imageUrl: string | null;
}

export interface PlayerView {
  readonly seat: Seat;
  readonly isViewer: boolean;
  /** "You" or "Opponent". */
  readonly title: string;
  readonly points: number;
  readonly legend: CardView | null;
  readonly champion: readonly CardView[];
  /** Permanents at the Base, runes excluded. */
  readonly base: readonly CardView[];
  readonly runes: readonly RuneView[];
  readonly pool: RunePool;
  /** The hand; every card is `hidden` for the opponent's. */
  readonly hand: readonly CardView[];
  readonly mainDeckCount: number;
  /**
   * The Main Deck, top first, when the practice mode reveals it (#123); null
   * otherwise. Only the opponent's is ever revealed.
   */
  readonly mainDeck: readonly CardView[] | null;
  readonly runeDeckCount: number;
  /** The rune printed on the Rune Deck (for its art and name); null without a catalog rune. */
  readonly runeDeckCard: RuneDeckView | null;
  readonly trash: readonly CardView[];
  readonly banishmentCount: number;
  /** The Banishment is public: its cards, so a playable one can be offered (420.1.a). */
  readonly banishment: readonly CardView[];
  /** Cosméticos do assento (playmat/cardback), já com fallback Archive Gold. */
  readonly cosmetics?: SeatCosmetics;
}

export type BattlefieldStatus = "controlled" | "contested" | "uncontrolled";

export interface BattlefieldView {
  readonly id: string;
  readonly name: string;
  readonly controller: Seat | null;
  readonly contestedBy: Seat | null;
  readonly status: BattlefieldStatus;
  /** Short status text: "Controlled by you", "Contested", "Uncontrolled". */
  readonly statusText: string;
  /** The battlefield's own rule when it has one (the Baron Pit token), else null. */
  readonly note: string | null;
  /** The Showdown or Combat ongoing here, if any. */
  readonly showdown: "Showdown" | "Combat" | null;
  /** Who is in it, when there is one: "Attacker: You · Defender: Opponent · Focus: You". */
  readonly showdownDetail: string | null;
  /** Units by side, the viewer's first. */
  readonly yourUnits: readonly CardView[];
  readonly opponentUnits: readonly CardView[];
  /**
   * Total Might of each side's units here, from their Effective Might (buffs and
   * modifiers included), a negative Might counting as 0 (143.2.c, 467.2.a). Null
   * when that side has no unit here.
   */
  readonly yourMight: number | null;
  readonly opponentMight: number | null;
  readonly gear: readonly CardView[];
  /** The Facedown Zone: null when empty. */
  readonly facedown: CardView | null;
}

/** The Might badge of one side of a battlefield: null without units there. */
function sideMight(units: readonly CardView[]): number | null {
  if (units.length === 0) return null;
  const cards = units.flatMap((unit) => [unit, ...(unit.equipped ?? [])]);
  return sumCombatMight(cards.map((card) => card.might?.effective ?? 0));
}

export interface TableView {
  readonly viewer: Seat;
  readonly turnNumber: number;
  readonly turnPlayer: Seat;
  readonly phase: TurnPhase;
  /** "Turn 3 · Your turn · Main Phase". */
  readonly turnText: string;
  readonly victoryScore: number;
  readonly you: PlayerView;
  readonly opponent: PlayerView;
  readonly battlefields: readonly BattlefieldView[];
}

const PHASE_NAMES: Readonly<Record<TurnPhase, string>> = {
  battlefield: "Battlefields",
  turnOrder: "Turn order",
  mulligan: "Mulligan",
  ready: "Setup",
  awaken: "Awaken Phase",
  beginning: "Beginning Phase",
  channel: "Channel Phase",
  draw: "Draw Phase",
  main: "Main Phase",
  ending: "Ending Phase",
};

const KEYWORD_NAMES: Readonly<Record<string, string>> = {
  quickDraw: "Quick-Draw",
  showOff: "Show Off",
  weaponmaster: "Weaponmaster",
};

/** "assault" → "Assault", "quickDraw" → "Quick-Draw". */
export function keywordName(id: string): string {
  return KEYWORD_NAMES[id] ?? id.charAt(0).toUpperCase() + id.slice(1);
}

function keywordLabel(keyword: KeywordInstance): string {
  const name = keywordName(keyword.id);
  return typeof keyword.value === "number" ? `${name} ${keyword.value}` : name;
}

/** The accessible name of a visible card: name, type, cost, Might and its states. */
export function cardLabel(card: {
  readonly name: string;
  readonly type: CardType | null;
  readonly energyCost: number | null;
  readonly might: MightView | null;
  readonly exhausted: boolean;
  readonly damage: number;
  readonly buffs: number;
  readonly stunned: boolean;
  readonly keywords: readonly string[];
  readonly attachedTo?: string | null;
  readonly attachments?: readonly string[];
}): string {
  const parts = [card.name];
  if (card.type !== null) parts.push(card.type);
  if (card.energyCost !== null) parts.push(`cost ${card.energyCost}`);
  if (card.might !== null) parts.push(`${card.might.effective} Might`);
  parts.push(card.exhausted ? "exhausted" : "ready");
  if (card.damage > 0) parts.push(`${card.damage} damage`);
  if (card.buffs === 1) parts.push("buffed");
  else if (card.buffs > 1) parts.push(`${card.buffs} buffs`);
  if (card.stunned) parts.push("stunned");
  if (card.keywords.length > 0) parts.push(card.keywords.join(", "));
  if (card.attachedTo !== undefined && card.attachedTo !== null) parts.push("attached");
  if (card.attachments !== undefined && card.attachments.length > 0)
    parts.push(`with ${card.attachments.join(", ")} attached`);
  return parts.join(", ");
}

export const HIDDEN_CARD_LABEL = "Hidden card";

interface Ctx {
  readonly state: GameState;
  readonly defs: CardDefinitionMap;
  readonly providers: readonly EffectProvider[];
  /** Alt art por assento: nome canônico → URL oficial (só do deck do assento). */
  readonly cardArts?: Partial<Record<Seat, Readonly<Record<string, string>>>>;
}

function cardView(ctx: Ctx, id: CardInstanceId): CardView {
  const instance = ctx.state.cards[id];
  if (!instance) throw new Error(`table view: unknown card ${id}`);
  const def =
    instance.defId === HIDDEN_DEF_ID || isHandle(id) ? undefined : ctx.defs[instance.defId];
  if (def === undefined && instance.defId !== HIDDEN_DEF_ID && !isHandle(id)) {
    throw new Error(`table view: no definition ${instance.defId} for ${id}`);
  }
  if (def === undefined) {
    return {
      id,
      hidden: true,
      name: HIDDEN_CARD_LABEL,
      type: null,
      domains: [],
      energyCost: null,
      powerCost: [],
      might: null,
      damage: 0,
      exhausted: instance.exhausted,
      stunned: false,
      buffs: 0,
      keywords: [],
      owner: instance.owner,
      controller: instance.controller,
      attachedTo: null,
      attachments: [],
      imageUrl: null,
      rulesText: [],
      label: HIDDEN_CARD_LABEL,
    };
  }
  const might = isUnitLikeInState(ctx.state, def, id)
    ? (({ printed, effective }) => ({ printed, effective }))(
        resolveMight(ctx.state, ctx.defs, id, ctx.providers),
      )
    : null;
  const keywords = keywordsOf(ctx.state, ctx.defs, id, ctx.providers).map(keywordLabel);
  // A token has no print of its own name; it shows the print of its front face (#642).
  const printed =
    findCatalogCard(def.name) ?? (instance.token ? findTokenPrint(def.name) : undefined);
  const creator = printed === undefined && instance.token ? tokenCreatorCard(def.name) : undefined;
  const tokenBackdropUrl =
    creator === undefined ? null : (findCatalogCard(creator)?.imageUrl ?? null);
  const attachments = (instance.attachments ?? []).flatMap((attachment) => {
    const attached = ctx.state.cards[attachment];
    const attachedDef = attached ? ctx.defs[attached.defId] : undefined;
    return attachedDef ? [attachedDef.name] : [];
  });
  const base = {
    name: def.name,
    type: def.type,
    energyCost: def.energyCost,
    might,
    exhausted: instance.exhausted,
    damage: instance.damage,
    buffs: instance.counters?.[BUFF_COUNTER] ?? 0,
    stunned: instance.stunned === true,
    keywords,
    attachedTo: instance.attachedTo ?? null,
    attachments,
  };
  return {
    ...base,
    id,
    hidden: false,
    type: def.type,
    domains: def.domains,
    energyCost: def.energyCost,
    powerCost: def.powerCost,
    owner: instance.owner,
    controller: instance.controller,
    attachedTo: base.attachedTo,
    attachments: base.attachments,
    imageUrl: ctx.cardArts?.[instance.owner]?.[def.name] ?? printed?.imageUrl ?? null,
    rulesText: printed?.rulesText ?? (instance.token ? tokenFallbackRules(def.name) : []),
    ...(instance.token
      ? { token: true, tags: def.tags, ...(tokenBackdropUrl === null ? {} : { tokenBackdropUrl }) }
      : {}),
    label: cardLabel(base),
  };
}

/**
 * The cards of one zone (Base, a battlefield's units and gear) with each gear
 * attached to a unit of that zone moved onto the unit: `units` get their
 * `equipped`, `loose` keeps the rest (#618).
 */
function withAttachments(
  ctx: Ctx,
  unitIds: readonly CardInstanceId[],
  otherIds: readonly CardInstanceId[],
): { readonly units: readonly CardView[]; readonly loose: readonly CardView[] } {
  const hosts = new Set(unitIds);
  const hostOf = (id: CardInstanceId) => {
    const host = ctx.state.cards[id]?.attachedTo;
    return host !== undefined && hosts.has(host) ? host : undefined;
  };
  const attached = new Map<CardInstanceId, CardView[]>();
  const loose: CardView[] = [];
  for (const id of otherIds) {
    const host = hostOf(id);
    if (host === undefined) loose.push(cardView(ctx, id));
    else attached.set(host, [...(attached.get(host) ?? []), cardView(ctx, id)]);
  }
  const units = unitIds.map((id) => {
    const unit = cardView(ctx, id);
    const gear = attached.get(id);
    if (gear === undefined) return unit;
    return { ...unit, equipped: gear };
  });
  return { units, loose };
}

function runeView(ctx: Ctx, id: CardInstanceId): RuneView {
  const card = cardView(ctx, id);
  return {
    id,
    domain: card.domains[0] ?? null,
    exhausted: card.exhausted,
    label: `${card.name}${card.exhausted ? ", exhausted" : ", ready"}`,
    name: card.name,
    imageUrl: card.imageUrl,
  };
}

/** The catalog art for a rune definition: its printed name, else the rune whose domain matches. */
function runeDeckCard(
  ctx: Ctx,
  runes: readonly RuneView[],
  legend: CardView | null,
  chosenName: string | undefined,
): RuneDeckView | null {
  if (chosenName !== undefined) {
    const printed = findCatalogCard(chosenName);
    return printed?.imageUrl ? { name: chosenName, imageUrl: printed.imageUrl } : null;
  }
  const channeled = runes.find((rune) => rune.imageUrl !== null);
  if (channeled) return { name: channeled.name, imageUrl: channeled.imageUrl };
  const runeDefs = Object.values(ctx.defs).filter((def) => def.type === "rune");
  const domains = new Set<Domain>(legend?.domains ?? []);
  const ordered = [
    ...runeDefs.filter((def) => def.domains.some((domain) => domains.has(domain))),
    ...runeDefs,
  ];
  for (const def of ordered) {
    const printed = findCatalogCard(def.name);
    if (printed?.imageUrl) return { name: def.name, imageUrl: printed.imageUrl };
  }
  return null;
}

/** A card in a Facedown Zone: the viewer sees it only because they control it (107.3.f). */
function facedownView(card: CardView): CardView {
  return card.hidden
    ? card
    : { ...card, facedown: true, imageUrl: null, label: `${card.label}, facedown` };
}

const whose = (seat: Seat, viewer: Seat) => (seat === viewer ? "you" : "the opponent");

function playerView(
  ctx: Ctx,
  seat: Seat,
  viewer: Seat,
  revealDeck = false,
  runeDeckNames?: Partial<Record<Seat, string>>,
  opponentName: string = "Opponent",
  spectator = false,
  cosmetics: SeatCosmetics = normalizeSeatCosmetics(undefined),
  seatNames?: SeatNames,
): PlayerView {
  const zones = ctx.state.players[seat];
  const view = (id: CardInstanceId) => cardView(ctx, id);
  const isRune = (id: CardInstanceId) => {
    const card = ctx.state.cards[id];
    return card !== undefined && ctx.defs[card.defId]?.type === "rune";
  };
  const legendId = zones.legendZone[0];
  const legend = legendId === undefined ? null : view(legendId);
  const runes = zones.base.filter(isRune).map((id) => runeView(ctx, id));
  return {
    seat,
    isViewer: seat === viewer,
    title: spectator ? spectatorSeatName(seat, seatNames) : seat === viewer ? "You" : opponentName,
    points: zones.points,
    legend,
    champion: zones.championZone.map(view),
    base: baseCards(
      ctx,
      zones.base.filter((id) => !isRune(id)),
    ),
    runes,
    pool: ctx.state.runePools[seat],
    hand: zones.hand.map(view),
    mainDeckCount: zones.mainDeck.length,
    mainDeck: revealDeck ? zones.mainDeck.map(view) : null,
    runeDeckCount: zones.runeDeck.length,
    runeDeckCard: runeDeckCard(ctx, runes, legend, runeDeckNames?.[seat]),
    trash: zones.trash.map(view),
    banishmentCount: zones.banishment.length,
    banishment: zones.banishment.map(view),
    cosmetics,
  };
}

/** Whether `id` is a unit or a unit gear (printed, Orianna, Upgrade!!!). */
function isUnitLike(ctx: Ctx, id: CardInstanceId): boolean {
  const def = ctx.defs[ctx.state.cards[id]?.defId ?? ""];
  return isUnitLikeInState(ctx.state, def, id);
}

/**
 * Splits a zone's cards into its units and the rest: a unit gear is a unit,
 * unless it is Attached to a unit of the same zone, where it rides on it (#618).
 */
function splitZone(
  ctx: Ctx,
  ids: readonly CardInstanceId[],
): { readonly units: readonly CardInstanceId[]; readonly others: readonly CardInstanceId[] } {
  const inZone = new Set(ids);
  const onHost = (id: CardInstanceId) => {
    const host = ctx.state.cards[id]?.attachedTo;
    return host != null && inZone.has(host) && isUnitLike(ctx, host);
  };
  const units: CardInstanceId[] = [];
  const others: CardInstanceId[] = [];
  for (const id of ids) {
    if (isUnitLike(ctx, id) && !onHost(id)) units.push(id);
    else others.push(id);
  }
  return { units, others };
}

/** The Base in its order, a gear attached to a unit there drawn on the unit (#618). */
function baseCards(ctx: Ctx, ids: readonly CardInstanceId[]): readonly CardView[] {
  const { units: unitIds, others } = splitZone(ctx, ids);
  const { units, loose } = withAttachments(ctx, unitIds, others);
  const byId = new Map([...units, ...loose].map((card) => [card.id, card]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

export interface TableViewOptions {
  /**
   * List the opponent's Main Deck (`PlayerView.mainDeck`). Only meaningful
   * with the full state: the practice mode's "reveal" (#123).
   */
  readonly revealOpponentDeck?: boolean;
  /** Prompted rune deck names per seat (from the match config), for the Rune Deck art. */
  readonly runeDeckNames?: Partial<Record<Seat, string>>;
  /** How the other seat is named in the Showdown line: "Bot" against the bot (#749). */
  readonly opponentName?: string;
  /** Spectator view (#929): neutral "Player 1"/"Player 2" labels, no "You"/"Opponent". */
  readonly spectator?: boolean;
  /** Nomes dos jogadores para o espectador (#1366); sem eles, "Player 1/2". */
  readonly seatNames?: SeatNames;
  /** Cosméticos dos assentos (playmat/cardback); default Archive Gold. */
  readonly cosmetics?: Partial<Record<Seat, SeatCosmetics>>;
  /** Alt art por assento: nome → URL oficial (nunca para cartas ocultas). */
  readonly cardArts?: Partial<Record<Seat, Readonly<Record<string, string>>>>;
}

/**
 * The table as `viewer` sees it. `state` should be `projectState(full, viewer)`;
 * hidden cards (placeholders) come out as `hidden` card views. The practice
 * mode may pass the full state instead to reveal the opponent's hidden cards.
 */
export function buildTableView(
  state: GameState,
  defs: CardDefinitionMap,
  viewer: Seat,
  providers: readonly EffectProvider[] = DEFAULT_RULES.effectProviders,
  options: TableViewOptions = {},
): TableView {
  const ctx: Ctx = {
    state,
    defs,
    providers,
    ...(options.cardArts === undefined ? {} : { cardArts: options.cardArts }),
  };
  const summary = showdownSummary(
    state,
    defs,
    viewer,
    options.opponentName,
    options.spectator === true,
    options.seatNames,
  );
  const seatLabel = (seat: Seat) => spectatorSeatName(seat, options.seatNames);
  const view = (id: CardInstanceId) => cardView(ctx, id);
  const battlefields = state.battlefields.map((bf): BattlefieldView => {
    const status: BattlefieldStatus =
      bf.contestedBy !== null
        ? "contested"
        : bf.controller !== null
          ? "controlled"
          : "uncontrolled";
    const statusText =
      status === "contested"
        ? "Contested"
        : status === "controlled"
          ? `Controlled by ${options.spectator === true ? seatLabel(bf.controller!) : whose(bf.controller!, viewer)}`
          : "Uncontrolled";
    const { units: unitIds, others } = splitZone(ctx, [...bf.units, ...bf.gear]);
    const { units, loose: gear } = withAttachments(ctx, unitIds, others);
    const yourUnits = units.filter((unit) => unit.controller === viewer);
    const opponentUnits = units.filter((unit) => unit.controller !== viewer);
    const name = defs[state.cards[bf.card]?.defId ?? ""]?.name ?? "Battlefield";
    return {
      id: bf.card,
      name,
      controller: bf.controller,
      contestedBy: bf.contestedBy,
      status,
      statusText,
      note: isBaronPit(state, bf.card) ? "Units can move here from anywhere." : null,
      showdown:
        state.showdown === null || state.showdown.battlefield !== bf.card
          ? null
          : state.showdown.kind === "combat"
            ? "Combat"
            : "Showdown",
      showdownDetail:
        summary === null || summary.battlefield !== bf.card
          ? null
          : [
              summary.attacker && `Attacker: ${summary.attacker}`,
              summary.defender && `Defender: ${summary.defender}`,
              `Focus: ${summary.focus ?? "None"}`,
              summary.passed && `${summary.passed} passed`,
            ]
              .filter(Boolean)
              .join(" · "),
      yourUnits,
      opponentUnits,
      yourMight: sideMight(yourUnits),
      opponentMight: sideMight(opponentUnits),
      gear,
      facedown: bf.facedown === null ? null : facedownView(view(bf.facedown)),
    };
  });
  const { turn } = state;
  const turnWhose =
    options.spectator === true
      ? `${seatLabel(turn.turnPlayer)}'s turn`
      : turn.turnPlayer === viewer
        ? "Your turn"
        : `${options.opponentName ?? "Opponent"}'s turn`;
  return {
    viewer,
    turnNumber: turn.number,
    turnPlayer: turn.turnPlayer,
    phase: turn.phase,
    turnText:
      turn.number === 0
        ? PHASE_NAMES[turn.phase]
        : `Turn ${turn.turnsStarted?.[turn.turnPlayer] ?? turn.number} · ${turnWhose} · ${PHASE_NAMES[turn.phase]}`,
    victoryScore: victoryScoreOf(state, defs, providers),
    you: playerView(
      ctx,
      viewer,
      viewer,
      false,
      options.runeDeckNames,
      options.opponentName,
      options.spectator === true,
      normalizeSeatCosmetics(options.cosmetics?.[viewer]),
      options.seatNames,
    ),
    opponent: playerView(
      ctx,
      opponentOf(viewer),
      viewer,
      options.revealOpponentDeck === true,
      options.runeDeckNames,
      options.opponentName,
      options.spectator === true,
      normalizeSeatCosmetics(options.cosmetics?.[opponentOf(viewer)]),
      options.seatNames,
    ),
    battlefields,
  };
}
