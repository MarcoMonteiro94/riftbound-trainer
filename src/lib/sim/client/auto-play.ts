/**
 * #741: o que o engine escolhe sozinho ao jogar uma carta (modo único viável,
 * alvo único). Sem decisão não há prompt (#735), então o painel de confirmação
 * mostra isto antes do Play. Roda o intent num dry run (`applyIntent` no estado
 * local, nada é despachado), recusa os custos opcionais (Repeat, Accelerate,
 * Show Off) e lê o `frame` do item que foi para a Chain. Puro, sem React.
 */

import {
  applyIntent,
  type CardDefinitionMap,
  type CardInstanceId,
  type EngineRules,
  type GameState,
  type IntentInput,
} from "@/lib/sim/engine";

/** The same limit the engine uses for a play's chained decisions; a safety net, never reached in practice. */
const MAX_OPTIONAL_STEPS = 6;

const OPTIONAL_KEYWORDS = new Set(["accelerate", "repeat", "showOff"]);

const INSTANCE_ID = /^(?:c|ch|tr|dl|dc|pv)(\d+)$/;

/**
 * One above every id derived from `nextInstance` exposed in `state`: the
 * projected view scrubs the counter to 0, so a dry run must mint above the
 * visible ids instead of colliding with them (#1443).
 */
function nextInstanceAbove(state: GameState): number {
  let next = state.nextInstance;
  const scan = (id: string) => {
    const match = INSTANCE_ID.exec(id);
    if (match !== null) next = Math.max(next, Number(match[1]) + 1);
  };
  for (const id of Object.keys(state.cards)) scan(id);
  for (const item of state.chain.items) scan(item.id);
  for (const trigger of state.pendingTriggers) scan(trigger.id);
  for (const delayed of state.delayed) scan(delayed.id);
  if (state.pendingDecision !== null) scan(state.pendingDecision.id);
  for (const replacement of state.replacements) scan(replacement.id);
  return next;
}

export interface AutoPlayTarget {
  readonly id: string;
  readonly name: string;
  /** Controlled by the player who plays the card. */
  readonly friendly: boolean;
}

export interface AutoPlayPreview {
  readonly cardName: string;
  /** The modes the engine picked (indices), empty when the card has none. */
  readonly modes: readonly number[];
  /** The text of each picked mode: the printed line when it can be told apart, else "Mode N". */
  readonly modeLabels: readonly string[];
  readonly targets: readonly AutoPlayTarget[];
  /** Every target belongs to the player who plays the card (and there is at least one). */
  readonly onlyFriendly: boolean;
}

/**
 * The printed text of each mode of a "Choose one —" card. The catalog prints the
 * bullets with no separator ("Choose one —Deal 4 to a unit in a base.Kill a
 * gear."), so they are told apart at the sentence ends; null when the count does
 * not match the card's modes.
 */
export function printedModes(rulesText: readonly string[], count: number): string[] | null {
  for (const line of rulesText) {
    const match = /^Choose (?:one|two|up to \w+|\w+)\s*[—-]\s*(.+)$/.exec(line.trim());
    if (match === null) continue;
    const parts = match[1]!.split(/(?<=[.!?])(?=[A-Z])/).map((part) => part.trim());
    return parts.length === count ? parts : null;
  }
  return null;
}

/**
 * What playing `intent` would choose on its own, or null when it chooses
 * nothing (no mode, no target), when the play still asks the player something
 * (the decision panel covers that), or when the dry run fails.
 */
export function autoPlayPreview(
  state: GameState,
  defs: CardDefinitionMap,
  rules: EngineRules,
  intent: IntentInput,
  rulesText: readonly string[] = [],
): AutoPlayPreview | null {
  if (intent.type !== "playCard") return null;
  const seat = intent.seat;
  const cardId = intent.cardId as CardInstanceId;
  const cardName = defs[state.cards[cardId]?.defId ?? ""]?.name ?? "this card";
  try {
    const ceiling = nextInstanceAbove(state);
    const start = state.nextInstance < ceiling ? { ...state, nextInstance: ceiling } : state;
    let next = applyIntent(start, intent, defs, rules).state;
    for (let step = 0; step < MAX_OPTIONAL_STEPS; step += 1) {
      const pending = next.pendingDecision;
      if (pending === null) break;
      // The player's own optional cost: preview the play without it.
      if (
        pending.kind !== "yesNo" ||
        pending.seat !== seat ||
        !OPTIONAL_KEYWORDS.has(String(pending.params.keyword))
      ) {
        return null;
      }
      next = applyIntent(
        next,
        { type: "decide", seat, decisionId: pending.id, answer: false },
        defs,
        rules,
      ).state;
    }
    if (next.pendingDecision !== null) return null;
    const item = [...next.chain.items]
      .reverse()
      // The played card is a new object on the Chain (124): it is the top item, played by `seat`.
      .find((candidate) => candidate.kind === "card" && candidate.controller === seat);
    const frame = item?.frame;
    if (frame === undefined) return null;
    const ids = Object.values(frame.targets).flat();
    const targets = ids.map((id) => {
      const card = next.cards[id];
      return {
        id,
        name: defs[card?.defId ?? ""]?.name ?? "a card",
        friendly: card?.controller === seat,
      };
    });
    if (frame.modes.length === 0 && targets.length === 0) return null;
    const effect = defs[state.cards[cardId]?.defId ?? ""]?.effect;
    const modeCount = effect?.kind === "chooseMode" ? effect.modes.length : 0;
    const printed = printedModes(rulesText, modeCount);
    return {
      cardName,
      modes: frame.modes,
      modeLabels: frame.modes.map((mode) => printed?.[mode] ?? `Mode ${mode + 1}`),
      targets,
      onlyFriendly: targets.length > 0 && targets.every((target) => target.friendly),
    };
  } catch {
    return null;
  }
}

/** "Rocket Barrage: Kill a gear → Recurve Bow (yours)": what the engine picks on its own. */
export function autoPlaySummary(preview: AutoPlayPreview): string {
  const mode = preview.modeLabels.map((label) => label.replace(/[.!?]$/, "")).join(" / ");
  const targets = preview.targets
    .map((target) => `${target.name} (${target.friendly ? "yours" : "enemy"})`)
    .join(", ");
  const parts = [mode, targets].filter((part) => part !== "");
  return `${preview.cardName}: ${parts.join(" → ")}`;
}
