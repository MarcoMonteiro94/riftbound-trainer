/**
 * Auto-pay: pick a good way to pay a cost with `seat`'s Rune Pool and runes,
 * so the UI can play a card without asking which runes to use (#109). The
 * engine's `canonicalPayment` finds any payment; this one prefers, in order:
 *
 * 1. what the Rune Pool already holds (Energy, domain and universal Power);
 * 2. as few recycles as possible: no rune is recycled when exhausting is
 *    enough, and each recycle pays a Power symbol (417.5.a);
 * 3. the domains the cards in `keepFor` (the rest of the hand) still need
 *    this turn: first runes of those domains left on the board to recycle,
 *    then ready ones;
 * 4. no ready rune lost: a rune recycled for Power is one already exhausted
 *    or exhausted in this payment for Energy, when there is one;
 * 5. lowest ids: of equivalent payments, the one using the lowest rune ids.
 *
 * Pure: the cost comes already computed by the engine (`prospectiveCost`).
 * Each candidate is checked with the engine's own `payCost` on the pool the
 * activations would leave, so every payment returned is one `playCard`
 * accepts.
 */

import {
  DOMAINS,
  domainsPaying,
  IllegalIntentError,
  OTHER_SPEND_CONTEXT,
  payCost,
  resolveSymbols,
  usablePool,
  type CardDefinitionMap,
  type CardInstanceId,
  type Cost,
  type Domain,
  type GameState,
  type RuneActivation,
  type Seat,
  type SpendContext,
} from "@/lib/sim/engine";

export interface AutoPayOptions {
  /** Domains of the card being paid for, to read [C] (135.2.e.6). */
  readonly cardDomains?: readonly Domain[];
  /**
   * Cards (usually the rest of the hand) whose Power domains the payment
   * should leave on the board when it can.
   */
  readonly keepFor?: readonly CardInstanceId[];
  /** What the cost is paid for, so restricted resources count when allowed (430.3). */
  readonly context?: SpendContext;
}

/** The runes of one domain (or of no single domain) in `seat`'s Base. */
interface RuneGroup {
  readonly domain: Domain | null;
  /** Ready runes, in id order. */
  readonly ready: readonly CardInstanceId[];
  /** Exhausted runes, in id order. */
  readonly exhausted: readonly CardInstanceId[];
}

interface Candidate {
  readonly payment: RuneActivation[];
  readonly score: readonly number[];
  readonly ids: readonly string[];
}

/**
 * The `payWith` that pays `cost` for `seat` (see the module comment), or null
 * when the pool and the runes `seat` controls in their Base cannot cover it.
 * Exhausts come first (by id), then recycles (by id). An empty list means the
 * pool already covers the cost.
 */
export function autoPay(
  state: GameState,
  seat: Seat,
  cost: Cost,
  defs: CardDefinitionMap,
  options: AutoPayOptions = {},
): RuneActivation[] | null {
  const cardDomains = options.cardDomains ?? [];
  const context = options.context ?? OTHER_SPEND_CONTEXT;
  const pool = usablePool(state.runePools[seat], context);
  const groups = runeGroups(state, seat, defs);
  const recyclable = groups.filter((group) => group.domain !== null);
  const symbolCount = cost.power.length;

  const energyDue = Math.max(0, Math.max(0, cost.energy) - pool.energy);
  const readyCount = groups.reduce((sum, group) => sum + group.ready.length, 0);
  if (energyDue > readyCount) return null;

  // 1–2. The fewest recycles (per domain) the pool needs to cover the Power.
  const pays = (recycles: readonly number[]) => {
    const power = { ...pool.power };
    recyclable.forEach((group, i) => (power[group.domain!] += recycles[i]!));
    const left = payCost(
      { energy: pool.energy + energyDue, power, universal: pool.universal },
      cost,
      cardDomains,
      { context },
    );
    return !(left instanceof IllegalIntentError);
  };
  let recycleOptions: number[][] = [];
  for (let total = 0; total <= symbolCount && recycleOptions.length === 0; total++) {
    recycleOptions = splits(
      total,
      recyclable.map((group) => group.ready.length + group.exhausted.length),
    ).filter(pays);
  }
  if (recycleOptions.length === 0) return null;

  const need = domainsNeeded(state, defs, options.keepFor ?? []);
  const exhaustOptions = splits(
    energyDue,
    groups.map((group) => group.ready.length),
  );

  let best: Candidate | null = null;
  for (const recycles of recycleOptions) {
    for (const exhausts of exhaustOptions) {
      const candidate = build(groups, recyclable, recycles, exhausts, need);
      if (best === null || better(candidate, best)) best = candidate;
    }
  }
  return best!.payment;
}

/** `seat`'s runes in their Base by domain (`DOMAINS` order), then the rest. */
function runeGroups(state: GameState, seat: Seat, defs: CardDefinitionMap): RuneGroup[] {
  const byDomain = new Map<
    Domain | null,
    { ready: CardInstanceId[]; exhausted: CardInstanceId[] }
  >();
  for (const id of state.players[seat].base) {
    const card = state.cards[id];
    const def = card && Object.hasOwn(defs, card.defId) ? defs[card.defId] : undefined;
    if (!card || def?.type !== "rune" || card.controller !== seat) continue;
    // 164.2: only a rune of exactly one domain recycles for Power.
    const domain = def.domains.length === 1 ? def.domains[0]! : null;
    const group = byDomain.get(domain) ?? { ready: [], exhausted: [] };
    (card.exhausted ? group.exhausted : group.ready).push(id);
    byDomain.set(domain, group);
  }
  return [...DOMAINS, null].flatMap((domain) => {
    const group = byDomain.get(domain);
    if (!group) return [];
    return [
      { domain, ready: group.ready.sort(compareIds), exhausted: group.exhausted.sort(compareIds) },
    ];
  });
}

/**
 * How many runes of each domain the Power of `cardIds` asks for: one per
 * symbol of a fixed domain, one for each domain a [C] of a multi-domain
 * card accepts. [A] asks for none in particular.
 */
function domainsNeeded(
  state: GameState,
  defs: CardDefinitionMap,
  cardIds: readonly CardInstanceId[],
): Map<Domain, number> {
  const need = new Map<Domain, number>();
  for (const id of cardIds) {
    const card = state.cards[id];
    const def = card && Object.hasOwn(defs, card.defId) ? defs[card.defId] : undefined;
    if (!def) continue;
    for (const symbol of resolveSymbols({ power: def.powerCost }, def.domains)) {
      if (symbol.kind === "any") continue;
      for (const domain of domainsPaying(symbol)) need.set(domain, (need.get(domain) ?? 0) + 1);
    }
  }
  return need;
}

/** The concrete runes and the score of one way to split exhausts and recycles. */
function build(
  groups: readonly RuneGroup[],
  recyclable: readonly RuneGroup[],
  recycles: readonly number[],
  exhausts: readonly number[],
  need: ReadonlyMap<Domain, number>,
): Candidate {
  const toExhaust: CardInstanceId[] = [];
  const toRecycle: CardInstanceId[] = [];
  let lostReady = 0;
  let keptForHand = 0;
  let readyForHand = 0;
  for (const [g, group] of groups.entries()) {
    const exhaust = group.ready.slice(0, exhausts[g]!);
    toExhaust.push(...exhaust);
    const r = group.domain === null ? -1 : recyclable.indexOf(group);
    const recycleCount = r < 0 ? 0 : recycles[r]!;
    // Recycle already exhausted runes, then the ones just exhausted, then ready ones.
    const order = [...group.exhausted, ...exhaust, ...group.ready.slice(exhaust.length)];
    toRecycle.push(...order.slice(0, recycleCount));
    const lost = Math.max(0, recycleCount - group.exhausted.length - exhaust.length);
    lostReady += lost;
    if (group.domain !== null) {
      const wanted = need.get(group.domain) ?? 0;
      const left = group.ready.length + group.exhausted.length - recycleCount;
      const readyLeft = group.ready.length - exhaust.length - lost;
      keptForHand += Math.min(wanted, left);
      readyForHand += Math.min(wanted, readyLeft);
    }
  }
  toExhaust.sort(compareIds);
  toRecycle.sort(compareIds);
  return {
    payment: [
      ...toExhaust.map((runeId): RuneActivation => ({ runeId, ability: "exhaust" })),
      ...toRecycle.map((runeId): RuneActivation => ({ runeId, ability: "recycle" })),
    ],
    score: [-keptForHand, -readyForHand, lostReady],
    ids: [...toExhaust, ...toRecycle],
  };
}

function better(a: Candidate, b: Candidate): boolean {
  for (const [i, value] of a.score.entries()) {
    if (value !== b.score[i]) return value < b.score[i]!;
  }
  for (let i = 0; i < Math.min(a.ids.length, b.ids.length); i++) {
    const order = compareIds(a.ids[i]!, b.ids[i]!);
    if (order !== 0) return order < 0;
  }
  return a.ids.length < b.ids.length;
}

/** Every way to split `total` into parts, the i-th at most `limits[i]`. */
function splits(total: number, limits: readonly number[]): number[][] {
  const out: number[][] = [];
  const go = (i: number, left: number, parts: number[]) => {
    if (i === limits.length) {
      if (left === 0) out.push(parts);
      return;
    }
    const rest = limits.slice(i + 1).reduce((sum, limit) => sum + limit, 0);
    for (let n = Math.max(0, left - rest); n <= Math.min(left, limits[i]!); n++) {
      go(i + 1, left - n, [...parts, n]);
    }
  };
  go(0, total, []);
  return out;
}

/** Ids in numeric order (`c2` before `c10`): shorter first, then by code unit. */
function compareIds(a: string, b: string): number {
  return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
}
