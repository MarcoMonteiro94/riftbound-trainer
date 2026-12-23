/**
 * Pure derivation of the online response window (issue #992, Option A of
 * #989): when the opponent has an item on top of the Chain and the screen's
 * seat has a legal playable response, the Respond dialog is the surface of
 * that window. Reads only the seat's projected view and its own legal intents
 * (never the other seat's view), with no React, clock or storage; the UI only
 * renders what this returns and dispatches the engine's own intents.
 */

import { cardInstanceId } from "@/lib/sim/engine";
import { moveSummary } from "../decision";
import type {
  CardDefinition,
  CardDefinitionMap,
  CardInstanceId,
  CardType,
  ChainItem,
  Domain,
  GameState,
  IntentInput,
  Seat,
} from "@/lib/sim/engine";

/** The legal intents that count as responding to the Chain item. */
export type ResponseIntent = Extract<
  IntentInput,
  { readonly type: "playCard" | "hide" | "activateAbility" }
>;

export type PassPriorityIntent = Extract<IntentInput, { readonly type: "passPriority" }>;

export interface ResponseTop {
  readonly itemId: string;
  readonly kind: ChainItem["kind"];
  readonly controller: Seat;
  readonly sourceId: CardInstanceId | null;
  /** Card name of the source; "Game" for an ability with no source. */
  readonly name: string;
  readonly type: CardType | null;
  readonly domains: readonly Domain[];
  readonly timing: "Reaction" | "Action" | null;
  readonly cost: string | null;
  /** Ability origin ("triggered" / "add"), when the top item is an ability. */
  readonly abilityOrigin: ChainItem["origin"] | null;
  /** Targets with the destination each Move chose (355.4): "Poro to Base"; null without one. */
  readonly moves: string | null;
}

export interface ResponseOption {
  /** Stable key within the window: the card id, or source + ability id. */
  readonly key: string;
  readonly kind: "card" | "ability";
  readonly cardId: CardInstanceId | null;
  readonly name: string;
  readonly type: CardType | null;
  readonly timing: "Reaction" | "Action" | null;
  /** Printed cost formatted for the row ("1 Energy + 1 Calm", "No cost"). */
  readonly cost: string;
  /** Every option comes from a legal intent the engine already accepted. */
  readonly payable: true;
  /** The engine's legal intent, dispatched unchanged. */
  readonly intent: ResponseIntent;
}

export interface ResponseWindow {
  /** Stable identity of this window (top item + seat + priority + options). */
  readonly key: string;
  readonly seat: Seat;
  readonly priority: Seat;
  readonly topItemId: string;
  readonly chainSize: number;
  readonly top: ResponseTop;
  readonly responses: readonly ResponseOption[];
  /** The engine's legal passPriority intent, if the seat has one. */
  readonly passIntent: PassPriorityIntent | null;
}

export interface ResponseWindowInput {
  readonly seat: Seat;
  /** The seat's projected view (never the opponent's). */
  readonly view: GameState;
  /** The seat's own legal intents (never the opponent's). */
  readonly legalIntents: readonly IntentInput[];
  /** Card definitions, for names/type/cost labels (optional for pure tests). */
  readonly defs?: CardDefinitionMap;
}

export interface ResponseWindowKeyInput {
  readonly seat: Seat;
  readonly topItemId: string;
  readonly priority: Seat | null;
  readonly responseKeys: readonly string[];
}

const TYPE_NAMES: Readonly<Record<CardType, string>> = {
  unit: "Unit",
  gear: "Gear",
  spell: "Spell",
  rune: "Rune",
  battlefield: "Battlefield",
  legend: "Legend",
};

const DOMAIN_NAMES: Readonly<Record<Domain, string>> = {
  fury: "Fury",
  calm: "Calm",
  mind: "Mind",
  body: "Body",
  chaos: "Chaos",
  order: "Order",
};

export function responseTypeLine(type: CardType | null): string | null {
  return type === null ? null : (TYPE_NAMES[type] ?? null);
}

export function responseTimingOf(def: CardDefinition | undefined): "Reaction" | "Action" | null {
  if (def?.keywords?.some((keyword) => keyword.id === "reaction")) return "Reaction";
  if (def?.keywords?.some((keyword) => keyword.id === "action")) return "Action";
  if (def?.timing === "reaction") return "Reaction";
  if (def?.timing === "action") return "Action";
  return null;
}

/** Printed cost in player vocabulary, e.g. "1 Energy + 1 Calm" or "No cost". */
export function responseCostLabel(def: CardDefinition | undefined): string {
  if (def === undefined) return "Unknown cost";
  const parts: string[] = [];
  if (def.energyCost > 0) parts.push(`${def.energyCost} Energy`);
  for (const symbol of def.powerCost) {
    if (symbol === "C") {
      const own = def.domains[0];
      parts.push(`${own === undefined ? "Own" : DOMAIN_NAMES[own]} Power`);
    } else if (symbol === "A") {
      parts.push("Any Power");
    } else {
      parts.push(`${DOMAIN_NAMES[symbol]} Power`);
    }
  }
  return parts.length === 0 ? "No cost" : parts.join(" + ");
}

/** Stable key for a response window: the same window re-renders/reconnects alike. */
export function responseWindowKey(input: ResponseWindowKeyInput): string {
  const keys = [...input.responseKeys].sort().join(",");
  return [input.seat, input.topItemId, input.priority ?? "none", keys].join("|");
}

function isResponseIntent(intent: IntentInput): intent is ResponseIntent {
  return intent.type === "playCard" || intent.type === "hide" || intent.type === "activateAbility";
}

function definitionOf(
  view: GameState,
  defs: CardDefinitionMap | undefined,
  cardId: CardInstanceId | null,
): CardDefinition | undefined {
  if (cardId === null || defs === undefined) return undefined;
  const card = view.cards[cardId];
  return card === undefined ? undefined : defs[card.defId];
}

function responseOption(
  intent: ResponseIntent,
  view: GameState,
  defs: CardDefinitionMap | undefined,
): ResponseOption | null {
  if (intent.type === "playCard" || intent.type === "hide") {
    const id = cardInstanceId(intent.cardId);
    const def = definitionOf(view, defs, id);
    const card = view.cards[id];
    if (card === undefined) return null;
    return {
      key: `card:${id}`,
      kind: "card",
      cardId: id,
      name: def?.name ?? "Unknown card",
      type: def?.type ?? null,
      timing: responseTimingOf(def),
      cost: responseCostLabel(def),
      payable: true,
      intent,
    };
  }
  const sourceId = cardInstanceId(intent.sourceId);
  const def = definitionOf(view, defs, sourceId);
  return {
    key: `ability:${sourceId}:${intent.abilityId}`,
    kind: "ability",
    cardId: sourceId,
    name: def?.name ?? "Ability",
    type: def?.type ?? null,
    timing: responseTimingOf(def),
    cost: responseCostLabel(def),
    payable: true,
    intent,
  };
}

function topOf(item: ChainItem, view: GameState, defs: CardDefinitionMap | undefined): ResponseTop {
  const sourceId = item.sourceId ?? null;
  const card = sourceId === null ? undefined : view.cards[sourceId];
  const def = card === undefined || defs === undefined ? undefined : defs[card.defId];
  const name =
    sourceId === null
      ? "Game"
      : card === undefined
        ? "Unknown card"
        : (def?.name ?? "Unknown card");
  return {
    itemId: item.id,
    kind: item.kind,
    controller: item.controller,
    sourceId,
    name,
    type: def?.type ?? null,
    domains: def?.domains ?? [],
    timing: responseTimingOf(def),
    cost: def === undefined ? null : responseCostLabel(def),
    abilityOrigin: item.kind === "ability" ? (item.origin ?? null) : null,
    moves: moveSummary(view, defs ?? {}, item),
  };
}

/**
 * Derives the response window, or null when there is nothing for the viewer to
 * respond to:
 * - only while playing, with no pending decision and a non-empty Chain;
 * - only when this seat holds Priority and the top item belongs to the
 *   opponent (your own action is not "responding to the opponent");
 * - only when at least one legal response intent exists (playCard / hide /
 *   activateAbility); a seat with only passPriority/concede/activateRune sees
 *   no window and keeps the existing Resolve flow.
 */
export function deriveResponseWindow(input: ResponseWindowInput): ResponseWindow | null {
  const { seat, view, legalIntents, defs } = input;
  if (view.status.kind !== "playing") return null;
  if (view.pendingDecision !== null) return null;
  if (view.chain.items.length === 0) return null;
  if (view.chain.priority !== seat) return null;
  const top = view.chain.items[view.chain.items.length - 1];
  if (top === undefined || top.controller === seat) return null;

  const responses: ResponseOption[] = [];
  const seen = new Set<string>();
  let passIntent: PassPriorityIntent | null = null;
  for (const intent of legalIntents) {
    if (intent.seat !== seat) continue;
    if (intent.type === "passPriority" && passIntent === null) {
      passIntent = intent;
      continue;
    }
    if (!isResponseIntent(intent)) continue;
    const option = responseOption(intent, view, defs);
    if (option === null || seen.has(option.key)) continue;
    seen.add(option.key);
    responses.push(option);
  }
  if (responses.length === 0) return null;

  return {
    key: responseWindowKey({
      seat,
      topItemId: top.id,
      priority: view.chain.priority,
      responseKeys: responses.map((option) => option.key),
    }),
    seat,
    priority: view.chain.priority,
    topItemId: top.id,
    chainSize: view.chain.items.length,
    top: topOf(top, view, defs),
    responses,
    passIntent,
  };
}

/** "spell" / "unit" / "gear" / "ability" / "card" for the header kicker. */
export function responseTopNoun(top: ResponseTop): string {
  if (top.kind === "ability") {
    return top.abilityOrigin === "triggered" ? "triggered ability" : "ability";
  }
  switch (top.type) {
    case "spell":
      return "spell";
    case "unit":
      return "unit";
    case "gear":
      return "gear";
    case "rune":
      return "rune";
    case "battlefield":
      return "battlefield";
    case "legend":
      return "legend";
    default:
      return "card";
  }
}

/** What the top item is called in "let … resolve" / "Respond to …". */
export function responseSubject(top: ResponseTop): string {
  if (top.kind === "ability" && top.sourceId === null) return "the ability";
  return top.name;
}

export function responseRespondLabel(optionName: string): string {
  return `Respond with ${optionName}`;
}

export function responsePassLabel(top: ResponseTop): string {
  return `Pass — let ${responseSubject(top)} resolve`;
}

export function responsePassHint(top: ResponseTop): string {
  return `${responseSubject(top)} resolves without a response.`;
}

export function responseReopenLabel(top: ResponseTop): string {
  return `Respond to ${responseSubject(top)}`;
}
