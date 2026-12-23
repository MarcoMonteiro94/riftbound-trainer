/**
 * The canonical payment of a cost (357.1.a, 430.3): which rune Add abilities
 * the engine activates, on top of a Rune Pool, to pay it. Used by
 * `legalIntents` for `playCard` and by a trigger's cost (383.3.b), whose
 * "yes" is viable only when the pool and the runes can pay.
 */

import { current, isDraft, produce, type Draft } from "immer";
import type { PayWithEntry, RuneActivation } from "./intents";
import type { EngineRules } from "./chain";
import { isIllegalIntentError, rejecter } from "./errors";
import { activatePayWith } from "./rune-abilities";
import { playTiming } from "./play";
import { locateCard } from "./zones";
import {
  domainsPaying,
  fullestDomain,
  paymentOrder,
  resolveSymbols,
  OTHER_SPEND_CONTEXT,
  usablePool,
  type ResolvedPowerSymbol,
} from "./runes";
import {
  DOMAINS,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type Cost,
  type Domain,
  type GameState,
  type Seat,
  type SpendContext,
} from "./types";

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
  context: SpendContext = OTHER_SPEND_CONTEXT,
): RuneActivation[] | null {
  const pool = usablePool(state.runePools[seat], context);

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
export function runesOf(state: GameState, seat: Seat, defs: CardDefinitionMap): RuneInfo[] {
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

/**
 * A conservative automatic payment for a yes/no cost. Prefer runes; then try
 * public, unconditional, fixed Add abilities with a simple exhaust/recycle
 * cost, once each in stable order. More involved Adds remain explicit payWith
 * entries; automatic discovery must not inspect hidden cards or choices.
 * `useKill` also tries Adds that kill their source (Gold), after every other
 * one: a cost paid at resolution has no window to activate them by hand.
 */
export function decisionPayment(
  state: GameState,
  seat: Seat,
  cost: Cost,
  defs: CardDefinitionMap,
  cardDomains: readonly Domain[],
  rules: EngineRules,
  context: SpendContext = OTHER_SPEND_CONTEXT,
  { useKill = false }: { readonly useKill?: boolean } = {},
): PayWithEntry[] | null {
  const runes = canonicalPayment(state, seat, cost, defs, cardDomains, context);
  if (runes !== null) return runes;
  const start = isDraft(state) ? (current(state as Draft<GameState>) as GameState) : state;
  let preview = start;
  const chosen: PayWithEntry[] = [];
  const timing = playTiming(state, seat);
  const kills = (card: { readonly defId: string }) =>
    Number(
      defs[card.defId]?.abilities?.some(
        (ability) => ability.kind === "activated" && ability.cost.killSelf,
      ) ?? false,
    );
  /** `from` after the Add abilities of `entries`, or null when one is not usable. */
  const activated = (from: GameState, entries: readonly PayWithEntry[]): GameState | null => {
    try {
      return produce(from, (draft) => {
        activatePayWith(draft, seat, entries, timing, { defs, rules, reject: rejecter(null) });
      });
    } catch (error) {
      if (isIllegalIntentError(error)) return null;
      throw error;
    }
  };
  /** `entries` without the ones the payment does not need, plus the runes. */
  const pruned = (entries: readonly PayWithEntry[]): PayWithEntry[] => {
    let kept = [...entries];
    for (const entry of entries) {
      const without = kept.filter((other) => other !== entry);
      const after = activated(start, without);
      if (after && canonicalPayment(after, seat, cost, defs, cardDomains, context) !== null) {
        kept = without;
      }
    }
    const after = activated(start, kept)!;
    return [...kept, ...canonicalPayment(after, seat, cost, defs, cardDomains, context)!];
  };
  for (const source of Object.values(state.cards).sort(
    (a, b) => kills(a) - kills(b) || compareIds(a.id, b.id),
  )) {
    const zone = locateCard(state, source.id)?.zone;
    if (
      source.controller !== seat ||
      !["base", "battlefield", "legendZone", "battlefieldCard"].includes(zone ?? "")
    )
      continue;
    const def = defs[source.defId];
    if (def === undefined || def.type === "rune") continue;
    for (const ability of def.abilities ?? []) {
      if (
        ability.kind !== "activated" ||
        ability.condition ||
        ability.alternativeCosts ||
        ability.effect.kind !== "add"
      )
        continue;
      if (ability.effect.energy !== undefined && typeof ability.effect.energy !== "number")
        continue;
      if (ability.effect.universal !== undefined && typeof ability.effect.universal !== "number")
        continue;
      const allowed = useKill
        ? ["exhaustSelf", "recycleSelf", "killSelf"]
        : ["exhaustSelf", "recycleSelf"];
      if (Object.keys(ability.cost).some((key) => !allowed.includes(key))) continue;
      if (!ability.cost.exhaustSelf && !ability.cost.recycleSelf) continue;
      const entry = { sourceId: source.id, abilityId: ability.id };
      const next = activated(preview, [entry]);
      if (next === null) continue;
      preview = next;
      chosen.push(entry);
      const rest = canonicalPayment(preview, seat, cost, defs, cardDomains, context);
      if (rest === null) continue;
      // At resolution nothing that added nothing needed is activated (a Gold
      // is lost for good).
      return useKill ? pruned(chosen) : [...chosen, ...rest];
    }
  }
  return null;
}
