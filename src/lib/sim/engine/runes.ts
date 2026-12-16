/**
 * Runes and the Rune Pool (161–167), channeling (431) and paying a cost (131).
 *
 * A rune is not a permanent (161): it sits in its controller's base and is
 * recycled back to the Rune Deck. What a rune's Add ability produces goes to
 * the controller's Rune Pool (166), which every player loses at the start of
 * each Main Phase and at the end of each turn (167). When those moments happen
 * belongs to the turn structure, which calls `emptyRunePools`.
 */

import type { Draft } from "immer";
import { IllegalIntentError } from "./errors";
import { moveCard } from "./zones";
import {
  DOMAINS,
  DOMAIN_SYMBOLS,
  type CardInstanceId,
  type Cost,
  type Domain,
  type GameState,
  type ResourceRestriction,
  type ResourceUse,
  type RestrictedResource,
  type RunePool,
  type Seat,
  type SpendContext,
} from "./types";

/** A pool with nothing in it. */
export function emptyRunePool(): RunePool {
  const power = {} as Record<Domain, number>;
  for (const domain of DOMAINS) power[domain] = 0;
  return { energy: 0, power, universal: 0 };
}

/** 167: every player's pool empties; anything unspent is lost. */
export function emptyRunePools(draft: Draft<GameState>): void {
  for (const seat of Object.keys(draft.runePools) as Seat[]) {
    draft.runePools[seat] = emptyRunePool();
  }
}

/* ---------------------------------------------------------------- */
/*  Restricted resources (430, 381)                                 */
/* ---------------------------------------------------------------- */

/** A payment for something the restrictions do not name (effect costs, Hide…). */
export const OTHER_SPEND_CONTEXT: SpendContext = Object.freeze({
  use: { kind: "other" as const },
  inShowdown: false,
});

/** The payment context for `use` in `state` (a Showdown is ongoing or not). */
export function spendContext(state: Pick<GameState, "showdown">, use: ResourceUse): SpendContext {
  return { use, inShowdown: state.showdown !== null };
}

/** Whether `restriction` lets its resource pay a cost with this `context`. */
export function restrictionAllows(
  restriction: ResourceRestriction,
  context: SpendContext,
): boolean {
  switch (restriction) {
    case "spells":
      return context.use.kind === "playCard" && context.use.cardType === "spell";
    case "gearOrGearAbilities":
      return (
        (context.use.kind === "playCard" && context.use.cardType === "gear") ||
        ((context.use.kind === "activatedAbility" || context.use.kind === "triggeredAbility") &&
          context.use.sourceType === "gear")
      );
    case "unitsOrUnitAbilities":
      return (
        (context.use.kind === "playCard" && context.use.cardType === "unit") ||
        (context.use.kind === "activatedAbility" && context.use.sourceType === "unit")
      );
    case "unitsOrGear":
      return (
        context.use.kind === "playCard" &&
        (context.use.cardType === "unit" || context.use.cardType === "gear")
      );
    case "showdowns":
      return context.inShowdown;
  }
}

/** The resources of `pool` that may pay a cost in `context`, as one plain pool. */
export function usablePool(pool: RunePool, context: SpendContext = OTHER_SPEND_CONTEXT): RunePool {
  const restricted = (pool.restricted ?? []).filter((entry) =>
    restrictionAllows(entry.only, context),
  );
  if (restricted.length === 0) {
    return { energy: pool.energy, power: { ...pool.power }, universal: pool.universal };
  }
  const power = { ...pool.power };
  let energy = pool.energy;
  let universal = pool.universal;
  for (const entry of restricted) {
    energy += entry.energy;
    universal += entry.universal;
    for (const domain of DOMAINS) power[domain] += entry.power[domain] ?? 0;
  }
  return { energy, power, universal };
}

/**
 * Applies to `pool` the amounts consumed (`before` minus `after`, both usable
 * pools): unrestricted resources first, then allowed restricted entries in
 * Add order. Disallowed entries stay untouched.
 */
function deductPool(
  pool: RunePool,
  before: RunePool,
  after: RunePool,
  context: SpendContext,
): RunePool {
  let energyTaken = before.energy - after.energy;
  let universalTaken = before.universal - after.universal;
  const powerTaken = {} as Record<Domain, number>;
  for (const domain of DOMAINS) {
    powerTaken[domain] = before.power[domain] - after.power[domain];
  }

  let energy = pool.energy;
  let universal = pool.universal;
  const power = { ...pool.power };
  const take = (amount: number, taken: number) => {
    const used = Math.min(amount, taken);
    return [amount - used, taken - used] as const;
  };
  [energy, energyTaken] = take(energy, energyTaken);
  [universal, universalTaken] = take(universal, universalTaken);
  for (const domain of DOMAINS) {
    [power[domain], powerTaken[domain]] = take(power[domain], powerTaken[domain]);
  }

  const restricted: RestrictedResource[] = [];
  for (const entry of pool.restricted ?? []) {
    if (!restrictionAllows(entry.only, context)) {
      restricted.push(entry);
      continue;
    }
    let entryEnergy = entry.energy;
    let entryUniversal = entry.universal;
    const entryPower: Partial<Record<Domain, number>> = {};
    for (const domain of DOMAINS) {
      let amount = entry.power[domain] ?? 0;
      [amount, powerTaken[domain]] = take(amount, powerTaken[domain]);
      if (amount > 0) entryPower[domain] = amount;
    }
    [entryEnergy, energyTaken] = take(entryEnergy, energyTaken);
    [entryUniversal, universalTaken] = take(entryUniversal, universalTaken);
    if (entryEnergy > 0 || entryUniversal > 0 || Object.keys(entryPower).length > 0) {
      restricted.push({
        only: entry.only,
        energy: entryEnergy,
        power: entryPower,
        universal: entryUniversal,
      });
    }
  }
  return {
    energy,
    power,
    universal,
    ...(restricted.length === 0 ? {} : { restricted }),
  };
}

export interface ChannelOptions {
  /** Channel the runes exhausted instead of ready (431.2.a). */
  readonly exhausted?: boolean;
}

/**
 * 431: move up to `n` runes from the top of `seat`'s Rune Deck to that
 * player's base, ready unless `exhausted` is asked (431.2.a). With fewer than
 * `n` runes left it channels as many as there are (431.3). Returns the new ids
 * of the channeled runes in deck order (they become new objects, 124).
 * The runes enter the board, so the caller marks a Cleanup (319.6).
 */
export function channel(
  draft: Draft<GameState>,
  seat: Seat,
  n: number,
  options: ChannelOptions = {},
): CardInstanceId[] {
  if (!Number.isInteger(n) || n < 0) {
    throw new RangeError(`channel: count must be a non-negative integer, got ${n}`);
  }
  const channeled: CardInstanceId[] = [];
  for (let i = 0; i < n; i++) {
    const top = draft.players[seat].runeDeck[0];
    if (top === undefined) break;
    const id = moveCard(draft, top, { zone: "base", seat }, { controller: seat });
    if (options.exhausted) draft.cards[id]!.exhausted = true;
    channeled.push(id);
  }
  return channeled;
}

/* ---------------------------------------------------------------- */
/*  Power symbols                                                   */
/* ---------------------------------------------------------------- */

/**
 * A Power symbol read against the paying card (135.2.e.4–135.2.e.6):
 * - `domain`: only that domain's Power (or universal) pays it;
 * - `anyOf`: Power of any of these domains pays it ([C] of a multi-domain
 *   card, 135.2.e.6.c);
 * - `any`: Power of any domain pays it ([A], 135.2.e.5.a, and [C] of a card
 *   without a domain, 135.2.e.6.b).
 * Universal Power pays every kind (163.2.b).
 */
export type ResolvedPowerSymbol =
  | { readonly kind: "domain"; readonly domain: Domain }
  | { readonly kind: "anyOf"; readonly domains: readonly Domain[] }
  | { readonly kind: "any" };

/** Where one Power symbol is paid from: a domain's Power or universal Power. */
export type PowerSource = Domain | "universal";

const isDomain = (value: unknown): value is Domain =>
  typeof value === "string" && (DOMAINS as readonly string[]).includes(value);

/**
 * The Power symbols of `cost`, in order, read for a card of `cardDomains`.
 * [C] is the card's domain on a single-domain card (135.2.e.6), [A] on a card
 * without a domain (135.2.e.6.b) and any of its domains on a multi-domain
 * card (135.2.e.6.c, listed in `DOMAINS` order). An unknown symbol or domain
 * is an engine bug and throws.
 */
export function resolveSymbols(
  cost: Pick<Cost, "power">,
  cardDomains: readonly Domain[],
): ResolvedPowerSymbol[] {
  for (const domain of cardDomains) {
    if (!isDomain(domain)) throw new RangeError(`resolveSymbols: unknown domain ${domain}`);
  }
  const own = DOMAINS.filter((domain) => cardDomains.includes(domain));
  return cost.power.map((symbol): ResolvedPowerSymbol => {
    if (isDomain(symbol)) return { kind: "domain", domain: symbol };
    if (symbol === "A") return { kind: "any" };
    if (symbol === "C") {
      if (own.length === 0) return { kind: "any" };
      if (own.length === 1) return { kind: "domain", domain: own[0]! };
      return { kind: "anyOf", domains: own };
    }
    throw new RangeError(`resolveSymbols: unknown Power symbol ${String(symbol)}`);
  });
}

/** The domains whose Power pays `symbol` (universal Power always does). */
export function domainsPaying(symbol: ResolvedPowerSymbol): readonly Domain[] {
  switch (symbol.kind) {
    case "domain":
      return [symbol.domain];
    case "anyOf":
      return symbol.domains;
    case "any":
      return DOMAINS;
  }
}

const TIER: Readonly<Record<ResolvedPowerSymbol["kind"], number>> = {
  domain: 0,
  anyOf: 1,
  any: 2,
};

/**
 * The order the automatic allocation pays symbols in: fixed domains first
 * (by `DOMAINS`), then the card's domain sets, then [A]. Each symbol only
 * takes Power the earlier ones could not use, so the order never makes a
 * payable cost fail. Returns the indexes into `symbols`.
 */
export function paymentOrder(symbols: readonly ResolvedPowerSymbol[]): number[] {
  const rank = (symbol: ResolvedPowerSymbol) =>
    TIER[symbol.kind] * DOMAINS.length +
    (symbol.kind === "domain" ? DOMAINS.indexOf(symbol.domain) : 0);
  return symbols
    .map((symbol, index) => ({ index, rank: rank(symbol) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(({ index }) => index);
}

/**
 * Of `domains`, the one with the most Power left in `power` (ties by
 * `DOMAINS` order), or undefined when none has any.
 */
export function fullestDomain(
  domains: readonly Domain[],
  power: Readonly<Record<Domain, number>>,
): Domain | undefined {
  let best: Domain | undefined;
  for (const domain of DOMAINS) {
    if (!domains.includes(domain) || power[domain] <= 0) continue;
    if (best === undefined || power[domain] > power[best]) best = domain;
  }
  return best;
}

function describeSymbol(symbol: ResolvedPowerSymbol): string {
  switch (symbol.kind) {
    case "domain":
      return `[${DOMAIN_SYMBOLS[symbol.domain]}]`;
    case "anyOf":
      return `[C] (${symbol.domains.map((domain) => DOMAIN_SYMBOLS[domain]).join(" or ")})`;
    case "any":
      return "[A]";
  }
}

/* ---------------------------------------------------------------- */
/*  Paying a cost                                                   */
/* ---------------------------------------------------------------- */

export interface PayCostOptions {
  /**
   * Where each Power symbol of the cost is paid from, one entry per symbol in
   * cost order. Without it the engine picks (see `payCost`).
   */
  readonly allocation?: readonly PowerSource[];
  /**
   * What the cost is paid for (356, 430.3): restricted resources only pay
   * the uses their restriction allows. Defaults to an unrestricted `other`
   * use, so restricted resources are not spent.
   */
  readonly context?: SpendContext;
}

/**
 * Pay `cost` for a card of `cardDomains` from `pool` (131, 135.2.e, 356.6).
 * Pure: returns the pool left after paying, or an `IllegalIntentError`
 * (`cannot_pay_cost`, carrying the cost) if the pool cannot cover it; the
 * input is never mutated. The error's `intent` field holds the cost: a
 * reducer that pays should rethrow it through its own
 * `reject(error.code, error.message)` so the rejection carries the intent.
 *
 * Energy comes only from the pool's Energy; Power never pays Energy. A
 * negative Energy amount (after reductions) is paid as 0 (357.1).
 *
 * The rules do not say which Power pays a symbol when several could, so
 * without an `allocation` the engine picks, deterministically:
 * 1. Symbols are paid fixed domains first, then [C] of a multi-domain card,
 *    then [A] (`paymentOrder`).
 * 2. Each symbol takes domain Power before universal Power (163.2.b): it
 *    never spends universal Power while Power of a domain it accepts is left.
 * 3. When several domains would do, it takes the one with the most Power
 *    left in the pool, ties by `DOMAINS` order (`fullestDomain`).
 * This pays every cost that can be paid: a fixed symbol has no choice, and
 * the [C] symbols of one card all accept the same domains, so taking domain
 * Power whenever it fits never leaves a later symbol short.
 *
 * With an `allocation`, each symbol is paid from the source it names; an
 * allocation that names a source the symbol does not accept, one the pool
 * does not hold, or has the wrong length cannot pay.
 */
export function payCost(
  pool: RunePool,
  cost: Cost,
  cardDomains: readonly Domain[] = [],
  options: PayCostOptions = {},
): RunePool | IllegalIntentError {
  if (!Number.isInteger(cost.energy)) {
    throw new RangeError(`payCost: energy must be an integer, got ${cost.energy}`);
  }
  const context = options.context ?? OTHER_SPEND_CONTEXT;
  const usable = usablePool(pool, context);
  const symbols = resolveSymbols(cost, cardDomains);
  const fail = (message: string) => new IllegalIntentError("cannot_pay_cost", message, cost);

  const energyDue = Math.max(0, cost.energy);
  if (usable.energy < energyDue) {
    return fail(`Needs ${energyDue} Energy, but the pool has ${usable.energy}`);
  }

  const power = { ...usable.power };
  let universal = usable.universal;
  const { allocation } = options;
  let after: RunePool;

  if (allocation !== undefined) {
    if (allocation.length !== symbols.length) {
      return fail(
        `The allocation names ${allocation.length} source(s) for ${symbols.length} Power symbol(s)`,
      );
    }
    for (const [index, symbol] of symbols.entries()) {
      const source = allocation[index]!;
      if (source === "universal") {
        if (universal <= 0) return fail(`No universal Power left for ${describeSymbol(symbol)}`);
        universal -= 1;
        continue;
      }
      if (!domainsPaying(symbol).includes(source)) {
        return fail(
          `${DOMAIN_SYMBOLS[source] ?? source} Power cannot pay ${describeSymbol(symbol)}`,
        );
      }
      if (power[source] <= 0) {
        return fail(`No [${DOMAIN_SYMBOLS[source]}] Power left for ${describeSymbol(symbol)}`);
      }
      power[source] -= 1;
    }
    after = { energy: usable.energy - energyDue, power, universal };
    return deductPool(pool, usable, after, context);
  }

  for (const index of paymentOrder(symbols)) {
    const symbol = symbols[index]!;
    const domain = fullestDomain(domainsPaying(symbol), power);
    if (domain !== undefined) {
      power[domain] -= 1;
    } else if (universal > 0) {
      universal -= 1;
    } else {
      return fail(
        `Needs ${symbols.map(describeSymbol).join("")}, but the pool has no Power left for ${describeSymbol(symbol)}`,
      );
    }
  }

  after = { energy: usable.energy - energyDue, power, universal };
  return deductPool(pool, usable, after, context);
}
