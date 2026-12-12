/**
 * The intents a seat may submit right now: for the UI to grey out actions and
 * for bots. Each candidate is confirmed with `checkIntent`, so every intent
 * returned is accepted by `applyIntent` on the same state.
 *
 * Only the player with Priority takes Discretionary Actions (312.1, 411.1);
 * a mulligan is a Limited Action made when the game asks for it (117). With a
 * chain the state is Closed and only Reactions may be played (309.1.a, 159.2);
 * the Turn Player ends the turn in a Neutral Open State (316.9); a player may
 * concede at any time (650); while a decision is pending only the deciding
 * seat's `decide` and `concede` are accepted (333–335, 412). The candidates below mirror these checks only to
 * skip work: the reducers remain the authority.
 *
 * In a Showdown the player with Focus passes it instead of ending the turn,
 * and only Actions and Reactions may be played (308.1.a, 347).
 *
 * Pure and deterministic, with a fixed order: decide, mulligan, startGame,
 * passPriority or passFocus or endTurn, playCard, activateRune, standardMove,
 * concede. A `playCard` carries one payment: the canonical one of
 * `canonicalPayment`, not every combination of runes. A `standardMove` moves
 * one ready unit to one Destination, plus one canonical group per
 * battlefield: every ready unit in the Base together (144.3), not every
 * subset. Intents never carry `expectedSeq`.
 */

import { checkIntent } from "./apply-intent";
import type { EngineRules } from "./chain";
import { DEFAULT_RULES } from "./rules";
import { MAX_MULLIGAN } from "./config";
import { decisionKind } from "./decisions";
import type { IntentInput, RuneActivation } from "./intents";
import { timingOf } from "./keywords";
import { prospectiveCost } from "./play";
import {
  domainsPaying,
  fullestDomain,
  paymentOrder,
  resolveSymbols,
  type ResolvedPowerSymbol,
} from "./runes";
import { locationOf, validUnitPlayLocations } from "./query";
import {
  DOMAINS,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type Cost,
  type Domain,
  type GameState,
  type Location,
  type Seat,
} from "./types";

export function legalIntents(
  state: GameState,
  seat: Seat,
  defs: CardDefinitionMap,
  rules: EngineRules = DEFAULT_RULES,
): IntentInput[] {
  if (state.status.kind === "finished") return [];
  const candidates: IntentInput[] = [
    ...decideCandidates(state, seat, rules),
    ...mulliganCandidates(state, seat),
    ...startGameCandidates(state, seat),
    ...priorityCandidates(state, seat, defs, rules),
    { type: "concede", seat },
  ];
  return candidates.filter((intent) => checkIntent(state, intent, defs, rules).ok);
}

/**
 * 412: the deciding seat answers a pending decision with one of its options.
 * Kinds whose options describe the choice instead of listing the answers (a
 * damage split) offer their own `candidates`, a sample of the legal answers;
 * the UI or bot may build any other legal one.
 */
function decideCandidates(state: GameState, seat: Seat, rules: EngineRules): IntentInput[] {
  const decision = state.pendingDecision;
  if (decision === null || decision.seat !== seat) return [];
  const kind = decisionKind(decision.kind, rules);
  const answers = kind.candidates ? kind.candidates(state, decision) : decision.options;
  return answers.map((answer) => ({
    type: "decide",
    seat,
    decisionId: decision.id,
    answer,
  }));
}

/** 117.1: every subset of 0 to 2 hand cards, smallest first, in hand order. */
function mulliganCandidates(state: GameState, seat: Seat): IntentInput[] {
  if (state.turn.phase !== "mulligan" || state.turn.mulliganSeat !== seat) return [];
  const hand = state.players[seat].hand;
  const subsets: CardInstanceId[][] = [[]];
  for (let size = 1; size <= MAX_MULLIGAN; size++) {
    const pick = (from: number, chosen: CardInstanceId[]) => {
      if (chosen.length === size) {
        subsets.push(chosen);
        return;
      }
      for (let i = from; i < hand.length; i++) pick(i + 1, [...chosen, hand[i]!]);
    };
    pick(0, []);
  }
  return subsets.map((cardIds) => ({ type: "mulligan", seat, cardIds }));
}

/** 118: the First Player starts the game once both mulligans are done. */
function startGameCandidates(state: GameState, seat: Seat): IntentInput[] {
  return state.turn.phase === "ready" && state.turn.firstPlayer === seat
    ? [{ type: "startGame", seat }]
    : [];
}

/** Discretionary Actions: none without Priority (312.1). */
function priorityCandidates(
  state: GameState,
  seat: Seat,
  defs: CardDefinitionMap,
  rules: EngineRules,
): IntentInput[] {
  if (state.status.kind !== "playing" || state.chain.priority !== seat) return [];
  const candidates: IntentInput[] = [];
  const closed = state.chain.items.length > 0;
  const showdown = state.showdown !== null;
  if (closed) candidates.push({ type: "passPriority", seat });
  else if (showdown) candidates.push({ type: "passFocus", seat });
  else if (state.turn.turnPlayer === seat) candidates.push({ type: "endTurn", seat });

  const zones = state.players[seat];
  for (const cardId of [...zones.hand, ...zones.championZone]) {
    const def = definitionOf(state, defs, cardId);
    if (!def || (def.type !== "unit" && def.type !== "gear" && def.type !== "spell")) continue;
    const timing = timingOf(state, defs, cardId, rules.effectProviders);
    if (closed && timing !== "reaction") continue; // 309.1.a, 159.2
    if (showdown && timing === "normal") continue; // 308.1.a
    const cost = prospectiveCost(state, seat, cardId, def, defs, rules);
    if (cost === null) continue;
    const payWith = canonicalPayment(state, seat, cost, defs, def.domains);
    if (payWith === null) continue;
    const pay = payWith.length > 0 ? { payWith } : {};
    if (def.type === "unit") {
      for (const location of validUnitPlayLocations(state, seat)) {
        candidates.push({ type: "playCard", seat, cardId, location, ...pay });
      }
    } else {
      candidates.push({ type: "playCard", seat, cardId, ...pay });
    }
  }

  for (const rune of runesOf(state, seat, defs)) {
    if (!rune.exhausted)
      candidates.push({ type: "activateRune", seat, runeId: rune.id, ability: "exhaust" });
    candidates.push({ type: "activateRune", seat, runeId: rune.id, ability: "recycle" });
  }
  candidates.push(...standardMoveCandidates(state, seat, defs));
  return candidates;
}

/**
 * 144: each ready unit `seat` controls on the board (by id) to each other
 * Location (its Base, then the battlefields in order), then every ready unit
 * in the Base together to each battlefield when there are two or more. Only
 * the Turn Player in a Neutral Open State may Standard Move (144.1); the
 * Origin → Destination rules are left to `checkIntent`.
 */
function standardMoveCandidates(
  state: GameState,
  seat: Seat,
  defs: CardDefinitionMap,
): IntentInput[] {
  if (
    state.turn.turnPlayer !== seat ||
    state.turn.phase !== "main" ||
    state.showdown !== null ||
    state.chain.items.length > 0
  ) {
    return [];
  }
  const destinations: Location[] = [
    { kind: "base", seat },
    ...state.battlefields.map((bf): Location => ({ kind: "battlefield", id: bf.card })),
  ];
  const ready = (id: CardInstanceId) => {
    const card = state.cards[id];
    return (
      card !== undefined &&
      card.controller === seat &&
      !card.exhausted &&
      definitionOf(state, defs, id)?.type === "unit"
    );
  };
  const inBase = state.players[seat].base.filter(ready).sort(compareIds);
  const units = [...inBase, ...state.battlefields.flatMap((bf) => bf.units.filter(ready))].sort(
    compareIds,
  );

  const candidates: IntentInput[] = [];
  for (const unit of units) {
    const from = locationOf(state, unit);
    for (const destination of destinations) {
      if (from !== null && sameLocation(from, destination)) continue;
      candidates.push({ type: "standardMove", seat, unitIds: [unit], destination });
    }
  }
  if (inBase.length > 1) {
    for (const destination of destinations) {
      if (destination.kind !== "battlefield") continue;
      candidates.push({ type: "standardMove", seat, unitIds: inBase, destination });
    }
  }
  return candidates;
}

function sameLocation(a: Location, b: Location): boolean {
  if (a.kind === "base") return b.kind === "base" && a.seat === b.seat;
  return b.kind === "battlefield" && a.id === b.id;
}

/* ---------------------------------------------------------------- */
/*  Canonical payment                                               */
/* ---------------------------------------------------------------- */

interface RuneInfo {
  readonly id: CardInstanceId;
  readonly domain: Domain | null;
  readonly exhausted: boolean;
}

/**
 * The rune activations the engine pays `cost` with for a card of
 * `cardDomains`, on top of what `seat`'s Rune Pool already holds (357.1.a,
 * 430.3), or null when the runes `seat` controls in their Base cannot cover
 * it. Deterministic:
 *
 * 1. The pool's domain Power pays what it can, in `payCost`'s order (fixed
 *    domains, then [C] of a multi-domain card, then [A]; the fullest domain
 *    when several fit).
 * 2. The Power symbols left are matched to runes they accept, as many as
 *    possible, in the same order (a symbol may take a rune another one
 *    holds if that one can move to another rune). Universal Power pays the
 *    symbols no rune can cover, then saves recycles on the others in that
 *    order (163.2.b); what is left is due from recycling runes.
 * 3. Energy the pool cannot cover comes from exhausting ready runes: runes of
 *    a domain still due for Power first, then by id.
 * 4. Each Power due recycles a rune of its domain: exhausted ones first (a
 *    rune just exhausted in step 3 gives Energy and Power), then by id.
 *
 * The activations come exhausts first, then recycles. An empty list means
 * the pool already covers the cost.
 */
export function canonicalPayment(
  state: GameState,
  seat: Seat,
  cost: Cost,
  defs: CardDefinitionMap,
  cardDomains: readonly Domain[] = [],
): RuneActivation[] | null {
  const pool = state.runePools[seat];

  const runes = runesOf(state, seat, defs);
  const runeCount = new Map<Domain, number>();
  for (const rune of runes) {
    if (rune.domain !== null) runeCount.set(rune.domain, (runeCount.get(rune.domain) ?? 0) + 1);
  }

  // 1. What the pool's domain Power covers.
  const symbols = resolveSymbols(cost, cardDomains);
  const power = { ...pool.power };
  const unpaid: ResolvedPowerSymbol[] = [];
  for (const index of paymentOrder(symbols)) {
    const symbol = symbols[index]!;
    const domain = fullestDomain(domainsPaying(symbol), power);
    if (domain === undefined) unpaid.push(symbol);
    else power[domain] -= 1;
  }

  // 2. Match the rest to runes; universal Power covers the unmatched first.
  const matched = matchToRunes(unpaid, runeCount);
  let universal = pool.universal;
  const uncovered = matched.filter((domain) => domain === null).length;
  if (uncovered > universal) return null;
  universal -= uncovered;
  const recyclesDue = new Map<Domain, number>();
  for (const domain of matched) {
    if (domain === null) continue;
    if (universal > 0) {
      universal -= 1;
      continue;
    }
    recyclesDue.set(domain, (recyclesDue.get(domain) ?? 0) + 1);
  }
  // Recycles in `DOMAINS` order.
  const recyclesByDomain = new Map<Domain, number>();
  for (const domain of DOMAINS) {
    const count = recyclesDue.get(domain);
    if (count !== undefined) recyclesByDomain.set(domain, count);
  }

  const energyDue = Math.max(0, cost.energy - pool.energy);
  if (energyDue === 0 && recyclesByDomain.size === 0) return [];

  const needed = (rune: RuneInfo) => rune.domain !== null && recyclesByDomain.has(rune.domain);
  const toExhaust = runes
    .filter((rune) => !rune.exhausted)
    .sort((a, b) => Number(needed(b)) - Number(needed(a)) || compareIds(a.id, b.id))
    .slice(0, energyDue);
  if (toExhaust.length < energyDue) return null;
  const exhausted = new Set(toExhaust.map((rune) => rune.id));
  const isExhausted = (rune: RuneInfo) => rune.exhausted || exhausted.has(rune.id);

  const toRecycle: RuneInfo[] = [];
  for (const [domain, count] of recyclesByDomain) {
    const chosen = runes
      .filter((rune) => rune.domain === domain)
      .sort((a, b) => Number(isExhausted(b)) - Number(isExhausted(a)) || compareIds(a.id, b.id))
      .slice(0, count);
    if (chosen.length < count) return null;
    toRecycle.push(...chosen);
  }

  return [
    ...[...toExhaust]
      .sort((a, b) => compareIds(a.id, b.id))
      .map((rune): RuneActivation => ({ runeId: rune.id, ability: "exhaust" })),
    ...toRecycle.map((rune): RuneActivation => ({ runeId: rune.id, ability: "recycle" })),
  ];
}

/**
 * For each symbol, in order, the domain of the rune whose recycle pays it, or
 * null if none is left: a maximum matching of symbols to runes (`runeCount`
 * runes per domain), found with augmenting paths so an earlier symbol gives
 * up its rune for another of its domains when a later one needs it. Each
 * symbol tries its domains with the most runes left first, ties by
 * `DOMAINS` order.
 */
function matchToRunes(
  symbols: readonly ResolvedPowerSymbol[],
  runeCount: ReadonlyMap<Domain, number>,
): (Domain | null)[] {
  const assigned: (Domain | null)[] = symbols.map(() => null);
  const used = new Map<Domain, number>();
  const free = (domain: Domain) => (runeCount.get(domain) ?? 0) - (used.get(domain) ?? 0);

  const augment = (index: number, visited: Set<Domain>): boolean => {
    const candidates = DOMAINS.filter(
      (domain) =>
        domainsPaying(symbols[index]!).includes(domain) && (runeCount.get(domain) ?? 0) > 0,
    ).sort((a, b) => free(b) - free(a) || DOMAINS.indexOf(a) - DOMAINS.indexOf(b));
    for (const domain of candidates) {
      if (visited.has(domain)) continue;
      visited.add(domain);
      if (free(domain) > 0) {
        assigned[index] = domain;
        used.set(domain, (used.get(domain) ?? 0) + 1);
        return true;
      }
      for (const [other, holds] of assigned.entries()) {
        if (other === index || holds !== domain) continue;
        // `other` moves to another rune; `index` takes its place on `domain`.
        assigned[other] = null;
        used.set(domain, (used.get(domain) ?? 0) - 1);
        if (augment(other, visited)) {
          assigned[index] = domain;
          used.set(domain, (used.get(domain) ?? 0) + 1);
          return true;
        }
        assigned[other] = domain;
        used.set(domain, (used.get(domain) ?? 0) + 1);
      }
    }
    return false;
  };

  for (const index of symbols.keys()) augment(index, new Set());
  return assigned;
}

/**
 * The runes `seat` controls in their Base, in id order, with the domain their
 * recycle ability adds (null unless the rune has exactly one domain, 164.2).
 */
function runesOf(state: GameState, seat: Seat, defs: CardDefinitionMap): RuneInfo[] {
  const runes: RuneInfo[] = [];
  for (const id of state.players[seat].base) {
    const card = state.cards[id];
    const def = definitionOf(state, defs, id);
    if (!card || def?.type !== "rune" || card.controller !== seat) continue;
    const domain = def.domains.length === 1 ? def.domains[0]! : null;
    runes.push({ id, domain, exhausted: card.exhausted });
  }
  return runes.sort((a, b) => compareIds(a.id, b.id));
}

function definitionOf(
  state: GameState,
  defs: CardDefinitionMap,
  id: CardInstanceId,
): CardDefinition | undefined {
  const defId = state.cards[id]?.defId;
  return defId !== undefined && Object.hasOwn(defs, defId) ? defs[defId] : undefined;
}

/** Ids in numeric order (`c2` before `c10`): shorter first, then by code unit. */
function compareIds(a: string, b: string): number {
  return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
}
