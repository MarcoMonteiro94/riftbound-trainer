/**
 * Per-seat views of a match: what one player may know (128.3–128.5).
 *
 * The server holds the full `GameState`; each client only ever receives
 * `projectState(state, seat)`, the same type with every card the seat cannot
 * see replaced by a placeholder, so everything that reads a `GameState`
 * keeps working on it unchanged.
 *
 * ## Visibility for viewer V
 *
 * - **Secret (hidden from everyone):** both Main Decks (108.4.e) and both
 *   Rune Decks (108.5.d), V's own included. The Main Deck size is public
 *   (108.4.d); the Rune Deck keeps its length in the projection too.
 *   A private observation (`seenBy`) makes that object visible only to its
 *   viewers until it receives a new id (124). Grants themselves stay private.
 * - **Private:** a collection (outside the game) is seen only by its owner and left out of the
 *   opponent's projection. A hand is seen only by its owner (108.7.c); its size is
 *   public (108.7.e). A facedown card is seen only by its controller
 *   (107.3.f); the occupied Facedown Zone stays visible to both.
 * - **Public:** everything else — Base and battlefields (107.1.d, 107.2.c),
 *   the chain (108.1.b), trash (108.2.d), Champion Zone (108.3.e),
 *   banishment (108.6.e) and the Legend Zone. The Showdown State is public
 *   too: `showdown` (battlefield, kind, Focus, passes, the Combat with its
 *   Attacker, Defender and unit designations), each battlefield's `staged`
 *   marks, `scoredThisTurn` and `conqueredThisTurn`. They name only board cards, so the walk below
 *   keeps them as they are. `finalizedThisTurn` is public too and never names
 *   a hidden card (`moveCard` turns it to `null`). Non-script replacements and continuous effects
 *   are public too; a `sourceId` naming a hidden
 *   card is relabelled by the walk.
 *
 * ## Placeholders
 *
 * - A hidden zone keeps its length; seen cards come first in id order (their
 *   actual positions remain secret), and the rest become **handles**
 *   `?${owner}:${zone}:${index}`, `index` being the position in the zone. The
 *   zones are `mainDeck`, `runeDeck`, `hand` and `facedown.<battlefield>`.
 *   Handles are re-derived on every projection: a card that moves between
 *   hidden zones simply gets a new one, so it cannot be tracked.
 * - `cards` lists only visible ids plus one `{ defId: HIDDEN_DEF_ID, owner }`
 *   entry per handle, so the projection still passes `assertConservation`.
 * - A hidden card referenced anywhere else is **relabelled**: the k-th
 *   distinct hidden card of a zone met in a projection becomes the k-th handle
 *   of that zone. The label says nothing about where the real card is, so
 *   permuting a hidden zone never changes a projection. A generic deep walk
 *   does this for every field except the zones and `cards`, so a new field is
 *   hidden by default.
 * - The walk also rewrites ids **inside text** (a log line, a message, an
 *   object key): a token shaped like an instance id (`c<digits>`, not glued
 *   to a letter or digit before it or a digit after it) that names a hidden
 *   card gets the same label it would get as a bare value; one that names no
 *   card of the match (a retired id) becomes `?`. Over-matching only costs
 *   readability, so the rule errs that way.
 * - `rng` is scrubbed to `{ state: 0 }` and `nextInstance` to `0`. A
 *   projection is a view, not a state to step: `applyIntent` on it is not
 *   supported (minting would collide with a visible id and throw).
 *
 * The projection never shows an unseen deck card's id. `createGame` still hands ids
 * out as a random permutation, so an id met elsewhere (in text, before a card
 * was drawn) is not tied to a deck position or a decklist slot either.
 *
 * A pending decision (412) shows its id, kind, deciding seat and parameters
 * to both seats; its options only to the deciding seat (the other sees one
 * `null` per option: how many, not which, 128 and 107.3.f; always two for a
 * `yesNo`) and its
 * continuation data (`resume`) to neither.
 *
 * Public reveal events and deck-search rules are separate from private observations.
 */

import type { ApplyResult } from "./apply-intent";
import { IllegalIntentError } from "./errors";
import type { IntentInput, IntentType } from "./intents";
import { facedownCardsOf } from "./zones";
import {
  SEATS,
  cardInstanceId,
  opponentOf,
  type CardInstance,
  type CardInstanceId,
  type GameEvent,
  type GameState,
  type Location,
  type PlayerZones,
  type Seat,
  type TargetedSnapshot,
} from "./types";

/** `defId` of a card the viewer cannot see. Never a real print id. */
export const HIDDEN_DEF_ID = "__hidden__";

/** Placeholder card id in a projected event for a card the viewer cannot see. */
export const HIDDEN_CARD_ID = "?";

/** Whether `id` is a placeholder (`?owner:zone:index`) rather than a real card id. */
export function isHandle(id: string): boolean {
  return id.startsWith("?");
}

/** One zone hidden from the viewer. */
interface HiddenZone {
  readonly key: string;
  readonly owner: Seat;
  /** Controller shown on the placeholders (the facedown card's controller). */
  readonly controller: Seat;
  readonly cards: readonly CardInstanceId[];
  readonly handles: readonly CardInstanceId[];
  readonly projected: readonly CardInstanceId[];
}

interface View {
  /** The viewing seat, or null for a spectator (who sees neither seat's secrets). */
  readonly viewer: Seat | null;
  readonly allIds: ReadonlySet<string>;
  readonly visible: ReadonlySet<CardInstanceId>;
  readonly zones: ReadonlyMap<string, HiddenZone>;
  /** Zone key of every hidden card. */
  readonly zoneOf: ReadonlyMap<CardInstanceId, string>;
  /** Positional handle → real id. */
  readonly handles: ReadonlyMap<string, CardInstanceId>;
}

function handleOf(owner: Seat, zone: string, index: number): CardInstanceId {
  return cardInstanceId(`?${owner}:${zone}:${index}`);
}

const byId = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The zones `viewer` cannot see, in a fixed order. `openSpectator` (#929) is
 * the open watch view: both hands and both decks stay visible; only hidden
 * facedowns remain secret (collections are still left out).
 */
function hiddenZones(state: GameState, viewer: Seat | null, openSpectator = false): HiddenZone[] {
  const zones: HiddenZone[] = [];
  const seenByViewer = (id: CardInstanceId): boolean =>
    viewer !== null && state.cards[id]?.seenBy?.includes(viewer) === true;
  const push = (owner: Seat, controller: Seat, zone: string, cards: readonly CardInstanceId[]) => {
    const seen = cards.filter(seenByViewer).sort(byId);
    const hidden = cards.filter((id) => !seenByViewer(id));
    const handles = hidden.map((_, index) => handleOf(owner, zone, seen.length + index));
    zones.push({
      key: `${owner}:${zone}`,
      owner,
      controller,
      cards: hidden,
      handles,
      // Knowing a card does not grant knowledge of its current deck position.
      projected: [...seen, ...handles],
    });
  };
  for (const owner of SEATS) {
    if (openSpectator) continue;
    const player = state.players[owner];
    push(owner, owner, "mainDeck", player.mainDeck);
    push(owner, owner, "runeDeck", player.runeDeck);
    if (viewer === null || owner !== viewer) push(owner, owner, "hand", player.hand);
  }
  const seesFacedown =
    viewer !== null &&
    state.effects.some((effect) => effect.op.kind === "seeFacedown" && effect.target === viewer);
  state.battlefields.forEach((bf, index) => {
    const hidden = facedownCardsOf(bf).filter((id) => {
      const card = state.cards[id];
      return card !== undefined && (viewer === null || card.controller !== viewer);
    });
    if (hidden.length === 0 || seesFacedown) return;
    const first = state.cards[hidden[0]!]!;
    push(first.owner, first.controller, `facedown.${index}`, hidden);
  });
  return zones;
}

function buildView(state: GameState, viewer: Seat | null, openSpectator = false): View {
  const allIds = new Set<string>(Object.keys(state.cards));
  // A collection (cards outside the game) is private to its owner and not part
  // of the opponent's world (a spectator sees neither): its cards and
  // references to them vanish (they read as retired ids).
  const hiddenCollections: readonly Seat[] = viewer === null ? SEATS : [opponentOf(viewer)];
  for (const seat of hiddenCollections) {
    for (const id of state.players[seat].collection ?? []) allIds.delete(id);
  }
  const zones = new Map<string, HiddenZone>();
  const zoneOf = new Map<CardInstanceId, string>();
  const handles = new Map<string, CardInstanceId>();
  for (const zone of hiddenZones(state, viewer, openSpectator)) {
    zones.set(zone.key, zone);
    zone.cards.forEach((card, index) => {
      zoneOf.set(card, zone.key);
      handles.set(zone.handles[index]!, card);
    });
  }
  const visible = new Set<CardInstanceId>();
  for (const cid of allIds) {
    if (!zoneOf.has(cid as CardInstanceId)) visible.add(cid as CardInstanceId);
  }
  return { viewer, allIds, visible, zones, zoneOf, handles };
}

/**
 * Relabels hidden cards for references outside the zones: the k-th distinct
 * hidden card of a zone met becomes that zone's k-th handle.
 */
function relabeler(view: View): (id: CardInstanceId) => CardInstanceId {
  const assigned = new Map<CardInstanceId, CardInstanceId>();
  const used = new Map<string, number>();
  return (cid) => {
    if (view.visible.has(cid)) return cid;
    const known = assigned.get(cid);
    if (known) return known;
    const key = view.zoneOf.get(cid);
    const zone = key === undefined ? undefined : view.zones.get(key);
    if (key === undefined || zone === undefined) {
      throw new Error(`Projection bug: hidden card ${cid} is in no hidden zone`);
    }
    const k = used.get(key) ?? 0;
    used.set(key, k + 1);
    const label = zone.handles[k];
    if (label === undefined) throw new Error(`Projection bug: zone ${key} ran out of handles`);
    assigned.set(cid, label);
    return label;
  };
}

/** Shape of a real card instance id (see `mintInstanceId`). */
const INSTANCE_ID = /^c\d+$/;

/** An instance-id-shaped token inside text (see `mintInstanceId`). */
const ID_TOKEN = /(?<![A-Za-z0-9])c\d+(?!\d)/g;

/** What a retired id (no card of the match) becomes in the projection. */
const RETIRED_ID = "?";

/**
 * `text` with every card id of the match passed through `map`: the whole
 * string when it is an id, otherwise each id-shaped token inside it. Id-shaped
 * text that names no card of the match becomes `RETIRED_ID`.
 */
function mapText(
  text: string,
  allIds: ReadonlySet<string>,
  map: (id: CardInstanceId) => string,
): string {
  if (allIds.has(text)) return map(text as CardInstanceId);
  if (INSTANCE_ID.test(text)) return RETIRED_ID;
  return text.replace(ID_TOKEN, (token) =>
    allIds.has(token) ? map(token as CardInstanceId) : RETIRED_ID,
  );
}

/**
 * Deep copy of `value` with every card id of the match passed through `map`,
 * in values and object keys, whole or inside text. Other values are kept.
 */
function mapCardIds(
  value: unknown,
  allIds: ReadonlySet<string>,
  map: (id: CardInstanceId) => string,
): unknown {
  if (typeof value === "string") return mapText(value, allIds, map);
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((item) => mapCardIds(item, allIds, map));
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    out[mapText(key, allIds, map)] = mapCardIds(item, allIds, map);
  }
  return out;
}

function projectPlayer(state: GameState, owner: Seat, view: View): PlayerZones {
  const player = state.players[owner];
  const zone = (name: string, real: readonly CardInstanceId[]) =>
    view.zones.get(`${owner}:${name}`)?.projected ?? real;
  // The collection is private to its owner: the opponent's one is left out.
  const { collection, ...rest } = player;
  return {
    ...rest,
    ...(owner === view.viewer && collection !== undefined ? { collection } : {}),
    mainDeck: zone("mainDeck", player.mainDeck),
    runeDeck: zone("runeDeck", player.runeDeck),
    hand: zone("hand", player.hand),
  };
}

/** Visibility grants are server data, including on otherwise public cards. */
function withoutSeenBy(card: CardInstance): CardInstance {
  const copy = { ...card };
  delete (copy as { seenBy?: readonly Seat[] }).seenBy;
  return copy;
}

/** The real ids `viewer` may see in `state` (see the module header). */
export function visibleCards(state: GameState, viewer: Seat): ReadonlySet<CardInstanceId> {
  return buildView(state, viewer).visible;
}

/**
 * The shared walk behind `projectState` and `projectSpectatorState`: `viewer`
 * is the seat whose view it is, or null for a spectator.
 */
function projectFor(state: GameState, viewer: Seat | null, openSpectator = false): GameState {
  const view = buildView(state, viewer, openSpectator);

  const entries: [CardInstanceId, CardInstance][] = [...view.visible].map((cid) => [
    cid,
    withoutSeenBy(state.cards[cid]!),
  ]);
  for (const zone of view.zones.values()) {
    for (const handle of zone.handles) {
      entries.push([
        handle,
        {
          id: handle,
          defId: HIDDEN_DEF_ID,
          owner: zone.owner,
          controller: zone.controller,
          exhausted: false,
          damage: 0,
          damageBy: {},
          lastDamage: null,
        },
      ]);
    }
  }
  const relabel = relabeler(view);
  const cards: Record<CardInstanceId, CardInstance> = {};
  for (const [cid, card] of entries.sort(([a], [b]) => byId(a, b))) {
    // Damage marks are public; a last-damage source that is now hidden or
    // retired is relabelled like any other reference.
    cards[cid] =
      card.lastDamage === null
        ? card
        : {
            ...card,
            lastDamage: mapCardIds(
              card.lastDamage,
              view.allIds,
              relabel,
            ) as CardInstance["lastDamage"],
          };
  }

  const players = Object.fromEntries(
    SEATS.map((seat) => [seat, projectPlayer(state, seat, view)]),
  ) as Record<Seat, PlayerZones>;
  const projectHidden = (id: CardInstanceId): CardInstanceId => {
    for (const zone of view.zones.values()) {
      const index = zone.cards.indexOf(id);
      if (index >= 0) return zone.handles[index]!;
    }
    return id;
  };
  const battlefields = state.battlefields.map((bf) => {
    if (bf.facedown === null && (bf.facedownExtra ?? []).length === 0) return bf;
    return {
      ...bf,
      facedown: bf.facedown === null ? null : projectHidden(bf.facedown),
      ...(bf.facedownExtra === undefined
        ? {}
        : { facedownExtra: bf.facedownExtra.map(projectHidden) }),
    };
  });

  // A pending decision is public (who decides what, among how many); its
  // options are seen only by the deciding seat, and its continuation data by
  // nobody. A "you may" always shows two options: one would tell that "yes"
  // is not viable (a hand with no legal card, 128).
  const hiddenOptions = (decision: NonNullable<GameState["pendingDecision"]>) =>
    decision.kind === "yesNo" ? [null, null] : decision.options.map(() => null);
  const pendingDecision =
    state.pendingDecision === null
      ? null
      : {
          ...state.pendingDecision,
          options:
            state.pendingDecision.seat === viewer
              ? state.pendingDecision.options
              : hiddenOptions(state.pendingDecision),
          params:
            state.pendingDecision.seat !== viewer &&
            state.pendingDecision.params.replacement === true
              ? { replacement: true }
              : state.pendingDecision.seat !== viewer &&
                  ("totalMight" in state.pendingDecision.params ||
                    "deflect" in state.pendingDecision.params ||
                    "source" in state.pendingDecision.params ||
                    "units" in state.pendingDecision.params ||
                    "earlier" in state.pendingDecision.params)
                ? Object.fromEntries(
                    Object.entries(state.pendingDecision.params).filter(
                      // #639: `source` may be a card still in its player's hand.
                      // #1418: `units` says what that card chose to move.
                      ([key]) =>
                        !["totalMight", "deflect", "source", "earlier", "units"].includes(key),
                    ),
                  )
                : state.pendingDecision.params,
          resume: {},
        };

  // An ability on the Chain (or a pending trigger) whose source is hidden from
  // the viewer must not name that card's definition: the source id is
  // relabelled by the walk and the definition becomes the hidden placeholder
  // (a trigger from a Main Deck card, Nocturne - Horrifying).
  //
  // A retired id (`?` in the view) may be a card that moved to another hidden
  // zone (its definition is still secret) or a public token that ceased to
  // exist (Bomb's Deploy/Deathknell, 186.1: the definition is public). Hide the
  // payload only if a hidden card with that definition still exists.
  const hiddenDefIds = new Set<string>();
  for (const id of view.zoneOf.keys()) {
    const card = state.cards[id];
    if (card !== undefined) hiddenDefIds.add(card.defId);
  }
  const hiddenSource = (id: CardInstanceId | undefined, defId: unknown): boolean => {
    if (id === undefined) return false;
    if (view.zoneOf.has(id) || (id !== "?" && isHandle(id))) return true;
    if (view.visible.has(id)) return false;
    return typeof defId === "string" && hiddenDefIds.has(defId);
  };
  const hidePayload = (payload: Record<string, unknown>): Record<string, unknown> => {
    if (typeof payload.defId !== "string") return payload;
    const { ability: _ability, ...rest } = payload;
    void _ability;
    return { ...rest, defId: HIDDEN_DEF_ID };
  };
  const chain = {
    ...state.chain,
    items: state.chain.items.map((item) => {
      const payload = item.payload as unknown as Record<string, unknown>;
      if (!hiddenSource(item.sourceId, payload.defId)) return item;
      const { abilityId: _abilityId, ...rest } = item;
      void _abilityId;
      return {
        ...rest,
        payload: hidePayload(payload) as never,
      };
    }),
  };
  const pendingTriggers = state.pendingTriggers.map((trigger) => {
    if (!hiddenSource(trigger.sourceId, trigger.defId)) return trigger;
    const { ability: _ability, ...rest } = trigger;
    void _ability;
    return { ...rest, defId: HIDDEN_DEF_ID };
  });
  const pendingKillTriggers =
    state.pendingKillTriggers === undefined
      ? undefined
      : state.pendingKillTriggers.map((watch) =>
          hiddenSource(watch.sourceId, watch.defId) ? { ...watch, defId: null } : watch,
        );

  // Everything but `cards` goes through the generic walk, so a new field is
  // hidden by default. Handles are not ids of the match, so the projected
  // zones pass through unchanged.
  const {
    hiddenFinalizedCards,
    hiddenMulligan,
    pendingKillTriggers: _pendingKillTriggers,
    ...publicState
  } = state;
  void _pendingKillTriggers;
  void hiddenFinalizedCards;
  void hiddenMulligan;
  const swept = mapCardIds(
    {
      ...publicState,
      cards: {},
      players,
      battlefields,
      chain,
      pendingTriggers,
      ...(pendingKillTriggers === undefined ? {} : { pendingKillTriggers }),
      pendingDecision,
      replacements: state.replacements.filter((effect) => effect.script === undefined),
      abilityUses:
        viewer === null
          ? {}
          : Object.fromEntries(
              Object.entries(state.abilityUses).filter(([key]) =>
                view.visible.has(key.split(":", 1)[0] as CardInstanceId),
              ),
            ),
      // As chaves levam o defId (`seat:defId:abilityId`): o oponente não as vê.
      turnCounters: {
        ...state.turnCounters,
        abilityPlayed:
          viewer === null
            ? {}
            : Object.fromEntries(
                Object.entries(state.turnCounters.abilityPlayed).filter(([key]) =>
                  key.startsWith(`${viewer}:`),
                ),
              ),
      },
      // #606: the opponent's battlefield options and pick stay secret until both chose (487.4);
      // a spectator sees neither seat's options or pick.
      ...(state.setup === undefined
        ? {}
        : {
            setup: {
              ...state.setup,
              options:
                viewer === null
                  ? { p1: [], p2: [] }
                  : { ...state.setup.options, [opponentOf(viewer)]: [] },
              picks:
                viewer === null
                  ? { p1: null, p2: null }
                  : { ...state.setup.picks, [opponentOf(viewer)]: null },
            },
          }),
      rng: { state: 0 },
      nextInstance: 0,
    },
    view.allIds,
    relabel,
  ) as GameState;
  return { ...swept, cards };
}

/**
 * `state` as `viewer` may see it: same shape, hidden cards replaced by
 * handles, rng and nextInstance scrubbed. Deterministic, and identical for any
 * two states that differ only in which real cards sit in the zones hidden from
 * `viewer`.
 */
export function projectState(state: GameState, viewer: Seat): GameState {
  return projectFor(state, viewer);
}

/**
 * `state` as a spectator may see it (#929: open watch): both hands and both
 * decks stay visible with their real cards, while both collections are left
 * out, hidden facedown zones keep their placeholders, private observations
 * (`seenBy`) are stripped, setup options/picks and pending decision options
 * are hidden for both seats, ability-use bookkeeping (`abilityUses`,
 * `abilityPlayed`) is empty, `rng` and `nextInstance` are scrubbed and
 * `hiddenFinalizedCards` is omitted. Deterministic; identical for any two
 * states that differ only in hidden facedowns or collections.
 */
export function projectSpectatorState(state: GameState): GameState {
  return projectFor(state, null, true);
}

/**
 * Server side: check the card references in an intent `seat` submitted
 * against its view of `state`, and map them back to real ids. `seat` must be
 * the authenticated seat, not the one the intent claims.
 *
 * No handle resolves yet: every zone a seat can name a card in is either
 * visible to it (including privately seen cards) or Secret, so a handle is
 * always rejected. Relabelled references share the handle format and are not
 * positions, so when a later phase lets a seat pick from a hidden zone (deck
 * search, Phase 3) it needs its own positional namespace here.
 *
 * A real id the seat cannot see is rejected exactly like an id that does not
 * exist, as `invalid_reference`, so probing an id tells nothing about where
 * that card is or whether it still exists.
 */
export function resolveHandles(state: GameState, seat: Seat, intent: IntentInput): IntentInput {
  const view = buildView(state, seat);
  const resolve = (value: unknown): unknown => {
    if (typeof value === "string") {
      const reference = isHandle(value) || INSTANCE_ID.test(value) || view.allIds.has(value);
      if (reference && !view.visible.has(value as CardInstanceId)) {
        throw new IllegalIntentError(
          "invalid_reference",
          `Unknown card reference ${value}`,
          intent,
        );
      }
      return value;
    }
    if (value === null || typeof value !== "object") return value;
    if (Array.isArray(value)) return value.map(resolve);
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, resolve(item)]));
  };
  return resolve(intent) as IntentInput;
}

/* ---------------------------------------------------------------- */
/*  Online log projection (Phase 7)                                 */
/* ---------------------------------------------------------------- */

/** One log entry redacted for a viewer: minimal intent, scrubbed events, and what it saw. */
export interface ProjectedLogEntry {
  /** Only what groups and labels the log line; never cardIds, payWith or answer. */
  readonly intent: { readonly type: IntentType; readonly seat: Seat };
  /** Events with hidden ids replaced by the placeholder and hidden source defIds scrubbed. */
  readonly events: readonly GameEvent[];
  /** The definition of each card id the viewer saw in the events (never a hidden card). */
  readonly seen: Readonly<Record<string, string>>;
}

const HIDDEN_CARD = HIDDEN_CARD_ID as CardInstanceId;

function unknownEventKind(event: never): never {
  throw new Error(`projectEvents: no projection for event kind ${(event as GameEvent).kind}`);
}

/**
 * `events` as `viewer` may know them, from the states right before and right
 * after (a card visible in either one keeps its id). Hidden card ids become
 * `HIDDEN_CARD_ID`, keeping list lengths; defIds of hidden sources become
 * `HIDDEN_DEF_ID`. Public payloads (`cardPlayed.defId`, `revealed.defIds`) stay.
 */
export function projectEvents(
  before: GameState,
  after: GameState,
  events: readonly GameEvent[],
  viewer: Seat,
): readonly GameEvent[] {
  const visible = new Set<CardInstanceId>();
  for (const cid of visibleCards(before, viewer)) visible.add(cid);
  for (const cid of visibleCards(after, viewer)) visible.add(cid);
  return projectEventsForVisible(before, after, events, visible);
}

/**
 * `events` as an open spectator may know them (#929): both hands and decks
 * keep their real ids and defIds; collections and hidden facedowns stay hidden.
 */
export function projectSpectatorEvents(
  before: GameState,
  after: GameState,
  events: readonly GameEvent[],
): readonly GameEvent[] {
  const visible = new Set<CardInstanceId>();
  for (const state of [before, after]) {
    for (const cid of buildView(state, null, true).visible) visible.add(cid);
  }
  return projectEventsForVisible(before, after, events, visible);
}

function projectEventsForVisible(
  before: GameState,
  after: GameState,
  events: readonly GameEvent[],
  visible: ReadonlySet<CardInstanceId>,
): readonly GameEvent[] {
  // DefIds that only hidden cards carry in either state: a source with no
  // card id (or a looked-back payload) still must not name one of these.
  const visibleDefs = new Set<string>();
  const hiddenOnlyDefs = new Set<string>();
  for (const state of [before, after]) {
    for (const [rawId, card] of Object.entries(state.cards)) {
      if (visible.has(rawId as CardInstanceId)) visibleDefs.add(card.defId);
      else hiddenOnlyDefs.add(card.defId);
    }
  }
  for (const defId of visibleDefs) hiddenOnlyDefs.delete(defId);

  const mapId = (cid: CardInstanceId): CardInstanceId => (visible.has(cid) ? cid : HIDDEN_CARD);
  const mapNullableId = (cid: CardInstanceId | null): CardInstanceId | null =>
    cid === null ? null : mapId(cid);
  const mapIds = (cids: readonly CardInstanceId[]): readonly CardInstanceId[] => cids.map(mapId);
  const mapLocation = (location: Location): Location =>
    location.kind === "battlefield" ? { ...location, id: mapId(location.id) } : location;
  const scrubSourceDef = (source: CardInstanceId | null, defId: string): string => {
    if (source === null) return hiddenOnlyDefs.has(defId) ? HIDDEN_DEF_ID : defId;
    return visible.has(source) ? defId : HIDDEN_DEF_ID;
  };
  const scrubCard = (card: CardInstance): CardInstance => {
    const { seenBy: _seenBy, ...rest } = card;
    void _seenBy;
    const { lastDamage } = rest;
    return {
      ...rest,
      id: mapId(rest.id),
      ...(visible.has(rest.id) ? {} : { defId: HIDDEN_DEF_ID }),
      ...(rest.attachedTo === undefined ? {} : { attachedTo: mapId(rest.attachedTo) }),
      ...(rest.attachments === undefined ? {} : { attachments: mapIds(rest.attachments) }),
      lastDamage:
        lastDamage === null
          ? null
          : {
              ...lastDamage,
              source: mapNullableId(lastDamage.source),
              ...(lastDamage.sources === undefined ? {} : { sources: mapIds(lastDamage.sources) }),
            },
    };
  };
  const mapSnapshot = (snapshot: TargetedSnapshot): TargetedSnapshot => ({
    ...snapshot,
    target: mapId(snapshot.target),
    ...(snapshot.defId === undefined
      ? {}
      : { defId: visible.has(snapshot.target) ? snapshot.defId : HIDDEN_DEF_ID }),
  });

  const project = (event: GameEvent): GameEvent => {
    switch (event.kind) {
      case "turnStarted":
      case "phaseStarted":
      case "stepStarted":
      case "burnOut":
      case "gameEnded":
      case "battlefieldChosen":
      case "coinToss":
      case "turnOrderChosen":
      case "mulliganChosen":
      case "mulligan":
      case "decisionRequested":
      case "decided":
      case "chainItemRemoved":
      case "cleanup":
      case "pointsGained":
      case "pointsLost":
      case "recycled":
      case "predicted":
      case "xpChanged":
        return event;
      case "runeActivated":
        return { ...event, rune: mapId(event.rune) };
      case "cardPlayed":
      case "cardResolved":
        return { ...event, card: mapId(event.card) };
      case "playedCardEntered":
        return { ...event, source: mapId(event.source), card: mapId(event.card) };
      case "abilityActivated":
        return {
          ...event,
          source: mapNullableId(event.source),
          defId: scrubSourceDef(event.source, event.defId),
        };
      case "attached":
        return { ...event, card: mapId(event.card), unit: mapId(event.unit) };
      case "cardsDrawn":
        return { ...event, cards: mapIds(event.cards) };
      case "battlefieldsRevealed":
        return {
          ...event,
          battlefields: event.battlefields.map((entry) => ({
            ...entry,
            card: mapId(entry.card),
          })),
        };
      case "optionalSkipped":
        return event.source === undefined ? event : { ...event, source: mapId(event.source) };
      case "targeted":
        return {
          ...event,
          source: mapNullableId(event.source),
          targets: mapIds(event.targets),
          ...(event.snapshot === undefined ? {} : { snapshot: event.snapshot.map(mapSnapshot) }),
          ...(event.sourceDefId === undefined
            ? {}
            : { sourceDefId: scrubSourceDef(event.source, event.sourceDefId) }),
        };
      case "countered":
        return { ...event, source: mapNullableId(event.source) };
      case "tokenCeasedToExist":
        return { ...event, card: mapId(event.card) };
      case "unitKilled":
        return {
          ...event,
          unit: mapId(event.unit),
          trashId: mapId(event.trashId),
          attributedTo: mapNullableId(event.attributedTo),
          ...(event.attributedToAll === undefined
            ? {}
            : { attributedToAll: mapIds(event.attributedToAll) }),
          ...(event.lookBack === undefined
            ? {}
            : {
                lookBack: {
                  card: scrubCard(event.lookBack.card),
                  where: event.lookBack.where,
                },
              }),
        };
      case "battlefieldControlLost":
        return { ...event, battlefield: mapId(event.battlefield) };
      case "recalled":
        return { ...event, card: mapId(event.card) };
      case "cardHidden":
        return { ...event, battlefield: mapId(event.battlefield) };
      case "hiddenRemoved":
        return {
          ...event,
          battlefield: mapId(event.battlefield),
          trashId: mapId(event.trashId),
        };
      case "scored":
        return { ...event, battlefield: mapId(event.battlefield) };
      case "finalPointDenied":
        return { ...event, battlefield: mapId(event.battlefield) };
      case "controlEstablished":
        return { ...event, battlefield: mapId(event.battlefield) };
      case "showdownStaged":
        return { ...event, battlefield: mapId(event.battlefield) };
      case "showdownStarted":
        return { ...event, battlefield: mapId(event.battlefield) };
      case "focusPassed":
        return { ...event, battlefield: mapId(event.battlefield) };
      case "showdownEnded":
        return { ...event, battlefield: mapId(event.battlefield) };
      case "combatStaged":
        return { ...event, battlefield: mapId(event.battlefield) };
      case "combatStarted":
        return { ...event, battlefield: mapId(event.battlefield) };
      case "unitDesignated":
        return {
          ...event,
          battlefield: mapId(event.battlefield),
          unit: mapId(event.unit),
        };
      case "combatDamageAssigned":
        return {
          ...event,
          battlefield: mapId(event.battlefield),
          assignments: event.assignments.map((assignment) => ({
            ...assignment,
            unit: mapId(assignment.unit),
          })),
        };
      case "damagePrevented":
        return { ...event, target: mapId(event.target), source: mapNullableId(event.source) };
      case "damageDealt":
        return {
          ...event,
          target: mapId(event.target),
          source: mapNullableId(event.source),
          ...(event.sources === undefined ? {} : { sources: mapIds(event.sources) }),
        };
      case "unitsHealed":
        return { ...event, units: mapIds(event.units) };
      case "combatEnded":
        return { ...event, battlefield: mapId(event.battlefield) };
      case "unitMoved":
        return {
          ...event,
          unit: mapId(event.unit),
          from: mapLocation(event.from),
          to: mapLocation(event.to),
        };
      case "controllerChanged":
        return { ...event, card: mapId(event.card) };
      case "exhausted":
        return { ...event, card: mapId(event.card) };
      case "readied":
        return { ...event, card: mapId(event.card) };
      case "becameEmpowered":
        return { ...event, card: mapId(event.card) };
      case "stunned":
        return { ...event, unit: mapId(event.unit) };
      case "mightChanged":
        return { ...event, unit: mapId(event.unit) };
      case "mightGiven":
        return { ...event, source: mapId(event.source), unit: mapId(event.unit) };
      case "becameMighty":
        return { ...event, unit: mapId(event.unit) };
      case "countersChanged":
        return { ...event, card: mapId(event.card) };
      case "runesChanneled":
        return { ...event, runes: mapIds(event.runes) };
      case "drew":
        return { ...event, cards: mapIds(event.cards) };
      case "discarded":
        return { ...event, cards: mapIds(event.cards) };
      case "banished":
        return { ...event, card: mapId(event.card), banishedId: mapId(event.banishedId) };
      case "returnedToHand":
        return { ...event, card: mapId(event.card), handId: mapId(event.handId) };
      case "revealed":
        return { ...event, cards: mapIds(event.cards) };
      case "looked":
        return { ...event, cards: mapIds(event.cards) };
      case "burned":
        return { ...event, cards: mapIds(event.cards) };
      case "leftBoard":
        return { ...event, card: mapId(event.card) };
      default:
        return unknownEventKind(event);
    }
  };
  return events.map(project);
}

/**
 * What `viewer` saw of every card id the events name, in the full states
 * right before and right after (the state after wins). Hidden cards never
 * enter it. Same contract as the client log's `seenCards` (#669).
 */
export function seenCardsFor(
  before: GameState,
  after: GameState,
  events: readonly GameEvent[],
  viewer: Seat,
): Readonly<Record<string, string>> {
  const ids = new Set<string>();
  const walk = (value: unknown): void => {
    if (typeof value === "string") {
      if (value in before.cards || value in after.cards) ids.add(value);
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) walk(item);
      return;
    }
    if (value !== null && typeof value === "object") {
      for (const item of Object.values(value)) walk(item);
    }
  };
  walk(events);
  const seen: Record<string, string> = {};
  if (ids.size === 0) return seen;
  for (const state of [before, after]) {
    const visible = visibleCards(state, viewer);
    for (const id of ids) {
      const cid = id as CardInstanceId;
      if (!visible.has(cid)) continue;
      const defId = state.cards[cid]?.defId;
      if (defId !== undefined && defId !== HIDDEN_DEF_ID) seen[id] = defId;
    }
  }
  return seen;
}

/** The redacted log entry of one applied intent, from `before` and the result. */
export function projectLogEntry(
  before: GameState,
  result: ApplyResult,
  viewer: Seat,
): ProjectedLogEntry {
  return {
    intent: { type: result.intent.type, seat: result.intent.seat },
    events: projectEvents(before, result.state, result.events, viewer),
    seen: seenCardsFor(before, result.state, result.events, viewer),
  };
}
