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
  type RunePool,
  type Seat,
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

/**
 * Pay `cost` from `pool` (131, 356.6). Pure: returns the pool left after
 * paying, or an `IllegalIntentError` (`cannot_pay_cost`, carrying the cost) if
 * the pool cannot cover it; the input is never mutated. The error's `intent`
 * field holds the cost: a reducer that pays should rethrow it through its own
 * `reject(error.code, error.message)` so the rejection carries the intent.
 *
 * Spending order, which is deterministic:
 * 1. Energy comes only from the pool's Energy; Power never pays Energy.
 * 2. Each Power symbol of a domain comes from that domain's Power first.
 * 3. Only what a domain's Power cannot cover comes from universal Power
 *    (163.2.b). Universal Power is interchangeable, so the order in which
 *    domains draw on it does not change the result.
 *
 * A negative Energy amount (after reductions) is paid as 0 (357.1).
 */
export function payCost(pool: RunePool, cost: Cost): RunePool | IllegalIntentError {
  if (!Number.isInteger(cost.energy)) {
    throw new RangeError(`payCost: energy must be an integer, got ${cost.energy}`);
  }
  const fail = (message: string) => new IllegalIntentError("cannot_pay_cost", message, cost);

  const energyDue = Math.max(0, cost.energy);
  if (pool.energy < energyDue) {
    return fail(`Needs ${energyDue} Energy, but the pool has ${pool.energy}`);
  }

  const due = {} as Record<Domain, number>;
  for (const domain of DOMAINS) due[domain] = 0;
  for (const domain of cost.power) {
    if (!Object.hasOwn(due, domain)) throw new RangeError(`payCost: unknown domain ${domain}`);
    due[domain] += 1;
  }

  const power = { ...pool.power };
  let universal = pool.universal;
  for (const domain of DOMAINS) {
    const fromDomain = Math.min(due[domain], power[domain]);
    power[domain] -= fromDomain;
    const shortfall = due[domain] - fromDomain;
    if (shortfall > universal) {
      return fail(
        `Needs ${due[domain]} [${DOMAIN_SYMBOLS[domain]}], but the pool has ` +
          `${pool.power[domain]} and not enough universal Power`,
      );
    }
    universal -= shortfall;
  }

  return { energy: pool.energy - energyDue, power, universal };
}
