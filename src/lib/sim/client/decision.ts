/**
 * Helpers dos painéis de decisão (#118): leem um `PendingDecision` projetado
 * (kind, params públicos, opções para quem decide) e montam o `decide`. Puro,
 * sem React. A legalidade final é sempre do engine (`MatchController.check`);
 * os textos aqui só explicam ao jogador o que falta.
 */

import {
  paidCostOf,
  type DecisionId,
  type DecisionValue,
  type Domain,
  type IntentInput,
  type PendingDecision,
  type PowerSymbol,
  type Seat,
} from "@/lib/sim/engine";

type DecideIntent = Extract<IntentInput, { type: "decide" }>;

const DOMAIN_NAMES: Readonly<Record<Domain, string>> = {
  fury: "Fury",
  calm: "Calm",
  mind: "Mind",
  body: "Body",
  chaos: "Chaos",
  order: "Order",
};

const int = (value: DecisionValue | undefined): number | null =>
  typeof value === "number" && Number.isInteger(value) ? value : null;

/** The Power a symbol stands for, in player words (`C` is the card's own domain). */
function powerName(symbol: PowerSymbol, domains: readonly Domain[]): string {
  if (symbol === "A") return "Power of any domain";
  if (symbol === "C") return domains.length === 1 ? `${DOMAIN_NAMES[domains[0]!]} Power` : "Power";
  return `${DOMAIN_NAMES[symbol]} Power`;
}

const joinAnd = (parts: readonly string[]) =>
  parts.length <= 1 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;

/** The keywords whose optional choice is a `yesNo` while playing a card (355.1.a). */
const KEYWORD_NAMES: Readonly<Record<string, string | undefined>> = {
  accelerate: "Accelerate",
  repeat: "Repeat",
  showOff: "Show Off",
};

/** The question of a `yesNo` ("you may"), naming the cost a "yes" pays when there is one. */
export function yesNoQuestion(decision: PendingDecision): string {
  if (decision.params.replacement === true) {
    const source = decision.params.replacementSource;
    return typeof source === "string"
      ? `Apply the replacement effect from ${source}?`
      : "Apply the replacement effect?";
  }
  const keyword = KEYWORD_NAMES[String(decision.params.keyword)];
  const paid = paidCostOf(decision);
  if (paid === null) return keyword === undefined ? "Use this optional effect?" : `Use ${keyword}?`;
  const parts: string[] = [];
  if (paid.cost.energy > 0) parts.push(`${paid.cost.energy} Energy`);
  const counts = new Map<string, number>();
  for (const symbol of paid.cost.power) {
    const name = powerName(symbol as PowerSymbol, paid.domains);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  for (const [name, count] of counts) parts.push(`${count} ${name}`);
  if (parts.length === 0) return "Use this optional effect?";
  // The cost of a keyword's choice is the total of the play, with its additional cost.
  if (keyword !== undefined) return `Pay ${joinAnd(parts)} in total to use ${keyword}?`;
  return `Pay ${joinAnd(parts)} to use this optional effect?`;
}

export interface ModeBounds {
  readonly min: number;
  readonly max: number;
  /** A mode may be chosen more than once. */
  readonly repeat: boolean;
}

/** `chooseMode`: choose `pick` modes, or `min` to `pick` ("up to"). */
export function modeBounds(decision: PendingDecision): ModeBounds {
  const max = int(decision.params.pick) ?? 1;
  const min = int(decision.params.min) ?? max;
  return { min, max, repeat: decision.params.repeat === true };
}

const modes = (n: number) => `${n} ${n === 1 ? "mode" : "modes"}`;

/** How many modes to choose, in player words: "Choose 1 mode.", "Choose up to 2 modes."… */
export function modeInstruction({ min, max }: ModeBounds): string {
  if (min === max) return `Choose ${modes(max)}.`;
  if (min === 0) return `Choose up to ${modes(max)}.`;
  return `Choose ${min} to ${modes(max)}.`;
}

/** What is wrong with choosing `count` modes (the instruction), or null when the count fits. */
export function modeProblem(count: number, bounds: ModeBounds): string | null {
  return count >= bounds.min && count <= bounds.max ? null : modeInstruction(bounds);
}

/** `chooseNumber`: the range, from the public params. */
export function numberBounds(decision: PendingDecision): { min: number; max: number } {
  return { min: int(decision.params.min) ?? 0, max: int(decision.params.max) ?? 0 };
}

/** What is wrong with `value` (null: nothing typed), or null when it is in the range. */
export function numberProblem(
  value: number | null,
  { min, max }: { min: number; max: number },
): string | null {
  if (value === null) return "Enter a number.";
  if (!Number.isInteger(value)) return "Enter a whole number.";
  if (value < min || value > max) return `${value} is not between ${min} and ${max}.`;
  return null;
}

/** The legal `decide` intents for decision `id` (the fallback lists them). */
export function decisionOffers(intents: readonly IntentInput[], id: DecisionId): DecideIntent[] {
  return intents.filter(
    (intent): intent is DecideIntent => intent.type === "decide" && intent.decisionId === id,
  );
}

const sameAnswer = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The `decide` for `answer`: the legal intent with that answer when there is
 * one (a paid "yes" carries its payment), otherwise a plain one, which the
 * engine checks like any other.
 */
export function decideIntentFor(
  intents: readonly IntentInput[],
  seat: Seat,
  id: DecisionId,
  answer: DecisionValue,
): DecideIntent {
  const legal = decisionOffers(intents, id).find((intent) => sameAnswer(intent.answer, answer));
  return legal ?? { type: "decide", seat, decisionId: id, answer };
}

/** One answer in player words; `nameOf` names the object ids it knows (null otherwise). */
export function describeAnswer(
  answer: DecisionValue,
  nameOf: (id: string) => string | null,
): string {
  if (answer === null) return "None";
  if (answer === true) return "Yes";
  if (answer === false) return "No";
  if (typeof answer === "number") return String(answer);
  if (typeof answer === "string") return nameOf(answer) ?? answer;
  if (Array.isArray(answer)) {
    return answer.length === 0 ? "None" : answer.map((a) => describeAnswer(a, nameOf)).join(", ");
  }
  const entries = Object.entries(answer as { readonly [key: string]: DecisionValue });
  if (entries.length === 0) return "None";
  return entries
    .map(([key, value]) => `${nameOf(key) ?? key}: ${describeAnswer(value, nameOf)}`)
    .join(", ");
}
