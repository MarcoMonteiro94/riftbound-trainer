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

import { IllegalIntentError } from "./errors";
import type { IntentInput } from "./intents";
import { facedownCardsOf } from "./zones";
import {
  SEATS,
  cardInstanceId,
  opponentOf,
  type CardInstance,
  type CardInstanceId,
  type GameState,
  type PlayerZones,
  type Seat,
} from "./types";

/** `defId` of a card the viewer cannot see. Never a real print id. */
export const HIDDEN_DEF_ID = "__hidden__";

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
  readonly viewer: Seat;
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

/** The zones `viewer` cannot see, in a fixed order. */
function hiddenZones(state: GameState, viewer: Seat): HiddenZone[] {
  const zones: HiddenZone[] = [];
  const push = (owner: Seat, controller: Seat, zone: string, cards: readonly CardInstanceId[]) => {
    const seen = cards.filter((id) => state.cards[id]?.seenBy?.includes(viewer)).sort(byId);
    const hidden = cards.filter((id) => !state.cards[id]?.seenBy?.includes(viewer));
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
    const player = state.players[owner];
    push(owner, owner, "mainDeck", player.mainDeck);
    push(owner, owner, "runeDeck", player.runeDeck);
    if (owner !== viewer) push(owner, owner, "hand", player.hand);
  }
  const seesFacedown = state.effects.some(
    (effect) => effect.op.kind === "seeFacedown" && effect.target === viewer,
  );
  state.battlefields.forEach((bf, index) => {
    const hidden = facedownCardsOf(bf).filter((id) => {
      const card = state.cards[id];
      return card !== undefined && card.controller !== viewer;
    });
    if (hidden.length === 0 || seesFacedown) return;
    const first = state.cards[hidden[0]!]!;
    push(first.owner, first.controller, `facedown.${index}`, hidden);
  });
  return zones;
}

function buildView(state: GameState, viewer: Seat): View {
  const allIds = new Set<string>(Object.keys(state.cards));
  // The opponent's collection (cards outside the game) is not part of the
  // viewer's world: its cards and references to them vanish (they read as retired ids).
  for (const id of state.players[opponentOf(viewer)].collection ?? []) allIds.delete(id);
  const zones = new Map<string, HiddenZone>();
  const zoneOf = new Map<CardInstanceId, string>();
  const handles = new Map<string, CardInstanceId>();
  for (const zone of hiddenZones(state, viewer)) {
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
 * `state` as `viewer` may see it: same shape, hidden cards replaced by
 * handles, rng and nextInstance scrubbed. Deterministic, and identical for any
 * two states that differ only in which real cards sit in the zones hidden from
 * `viewer`.
 */
export function projectState(state: GameState, viewer: Seat): GameState {
  const view = buildView(state, viewer);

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
                    "source" in state.pendingDecision.params)
                ? Object.fromEntries(
                    Object.entries(state.pendingDecision.params).filter(
                      // #639: `source` may be a card still in its player's hand.
                      ([key]) => key !== "totalMight" && key !== "source",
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

  // Everything but `cards` goes through the generic walk, so a new field is
  // hidden by default. Handles are not ids of the match, so the projected
  // zones pass through unchanged.
  const { hiddenFinalizedCards, ...publicState } = state;
  void hiddenFinalizedCards;
  const swept = mapCardIds(
    {
      ...publicState,
      cards: {},
      players,
      battlefields,
      chain,
      pendingTriggers,
      pendingDecision,
      replacements: state.replacements.filter((effect) => effect.script === undefined),
      abilityUses: Object.fromEntries(
        Object.entries(state.abilityUses).filter(([key]) =>
          view.visible.has(key.split(":", 1)[0] as CardInstanceId),
        ),
      ),
      // As chaves levam o defId (`seat:defId:abilityId`): o oponente não as vê.
      turnCounters: {
        ...state.turnCounters,
        abilityPlayed: Object.fromEntries(
          Object.entries(state.turnCounters.abilityPlayed).filter(([key]) =>
            key.startsWith(`${viewer}:`),
          ),
        ),
      },
      // #606: the opponent's battlefield options and pick stay secret until both chose (487.4).
      ...(state.setup === undefined
        ? {}
        : {
            setup: {
              ...state.setup,
              options: { ...state.setup.options, [opponentOf(viewer)]: [] },
              picks: { ...state.setup.picks, [opponentOf(viewer)]: null },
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
