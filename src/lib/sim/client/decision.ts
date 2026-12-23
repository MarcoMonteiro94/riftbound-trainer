/**
 * Helpers dos painéis de decisão (#118): leem um `PendingDecision` projetado
 * (kind, params públicos, opções para quem decide) e montam o `decide`. Puro,
 * sem React. A legalidade final é sempre do engine (`MatchController.check`);
 * os textos aqui só explicam ao jogador o que falta.
 */

import {
  locateCard,
  numberedNames,
  paidCostOf,
  type PaidCost,
  type CardDefinitionMap,
  type CardInstanceId,
  type ChainItem,
  type DecisionId,
  type DecisionValue,
  type Domain,
  type GameState,
  type IntentInput,
  type PendingDecision,
  type PowerSymbol,
  type Seat,
} from "@/lib/sim/engine";

const ordinal = (n: number) => `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`;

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
  if (symbol === "C") {
    if (domains.length === 0) return "Power of any domain";
    return `${domains.map((domain) => DOMAIN_NAMES[domain]).join(" or ")} Power`;
  }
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

/** The icon tokens of the printed text, in player words. */
function printedTokens(text: string): string {
  return text
    .replace(/:rb_energy_(\d+):/g, "$1 Energy")
    .replace(/:rb_rune_(\w+):/g, (_, name: string) =>
      name === "rainbow"
        ? "Power of any domain"
        : `${name[0]!.toUpperCase()}${name.slice(1)} Power`,
    )
    .replace(/:rb_might:/g, "Might")
    .replace(/:rb_exhaust:/g, "Exhaust")
    .replace(/:rb_\w+:/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * The optional clause of a printed ability ("they may give a unit they control
 * here +1 Might this turn" → "give a unit they control here +1 Might this
 * turn"), or null when the text has no "may". The sentence ends at its period.
 */
export function optionalClause(rulesText: readonly string[], printedLine?: number): string | null {
  const known =
    printedLine !== undefined &&
    Number.isInteger(printedLine) &&
    rulesText[printedLine] !== undefined;
  const source = known ? [rulesText[printedLine]!] : rulesText;
  const clauses = source.flatMap((line) => {
    // Without the line, a "may" inside reminder text ("[Accelerate] (You may pay…)") asks nothing (#762).
    const text = known ? printedTokens(line) : printedTokens(line).replace(/\s*\([^)]*\)/g, "");
    const match = /\bmay (.+?)\.?$/.exec(text);
    return match === null ? [] : [match[1]!];
  });
  // With two "may" abilities the printed text cannot say which one asks.
  return clauses.length === 1 ? clauses[0]! : null;
}

/**
 * #742: the Chain item a `yesNo` asks about. A trigger asks as it is finalized, with the triggers
 * placed after it already on the Chain, so it names its item (`chainItem`); any other "you may"
 * belongs to the resolving item, the top of the Chain.
 */
export function askingChainItem(
  view: Pick<GameState, "chain">,
  decision: PendingDecision | null,
): GameState["chain"]["items"][number] | undefined {
  const named = decision?.params.chainItem;
  const items = view.chain.items;
  const byName = typeof named === "string" ? items.find((item) => item.id === named) : undefined;
  return byName ?? askingItem(view) ?? items.at(-1);
}

/**
 * #1138: the Chain item asking now. The resolving item asks during its resolution;
 * while nothing resolves, the oldest pending item is being finalized (337.1.b), so
 * two triggers ordered together (`orderItems`) name the one being finalized, not
 * the newest item placed on top of the Chain.
 */
function askingItem(
  view: Pick<GameState, "chain">,
): GameState["chain"]["items"][number] | undefined {
  const items = view.chain.items;
  const resolving = items.find((item) => item.id === view.chain.resolvingItem);
  if (resolving !== undefined) return resolving;
  return items.find((item) => item.status === "pending");
}

/** The card that asks a "you may" and its printed text, for the question to name it (#616). */
export interface QuestionSource {
  readonly name: string;
  readonly rulesText: readonly string[];
  /** #748: the printed line of the ability that asks, when it is known. */
  readonly printedLine?: number;
}

/**
 * #762: the printed effect of an activated ability, for its menu entry
 * ("Play a 2 Might Sand Soldier unit token to your base. …"): the text after
 * the cost of the one printed line that has a cost before a ":". Null for a
 * keyword ability or when the printed text cannot say which line it is.
 */
export function printedAbilityText(
  abilityId: string,
  rulesText: readonly string[],
  printedLine?: number,
): string | null {
  if (abilityId.startsWith("kw:")) return null;
  const effectOf = (line: string) =>
    /^(?:(?::rb_\w+:|\[[^\]]*\]|[\d,\s])+):\s*(.+)$/.exec(line)?.[1] ?? null;
  // The menu entry is the effect itself: no reminder text, no keyword brackets.
  const plain = (effect: string) =>
    printedTokens(effect)
      .replace(/\s*\([^)]*\)/g, "")
      .replace(/\[([^\]]*)\]/g, "$1")
      .trim();
  const own = printedLine === undefined ? undefined : rulesText[printedLine];
  if (own !== undefined) {
    const effect = effectOf(own);
    return effect === null ? null : plain(effect);
  }
  const effects = rulesText.flatMap((line) => effectOf(line) ?? []);
  return effects.length === 1 ? plain(effects[0]!) : null;
}

/**
 * The question of a `yesNo` ("you may"): with the source card it reads "Abandoned
 * Hall: give a unit they control here +1 Might this turn?"; without the clause of
 * the printed text it names the cost a "yes" pays when there is one.
 */
export function yesNoQuestion(decision: PendingDecision, source?: QuestionSource): string {
  // The Deflect of a trigger's targets is not the card's own "you may".
  const deflect = decision.params.keyword === "deflect";
  const deflectCost = deflect ? paidCostOf(decision) : null;
  if (deflectCost !== null) {
    return `Pay ${deflectCost.cost.power.length} Power for Deflect? If you don't, the ability is removed.`;
  }
  if (source !== undefined && decision.params.replacement !== true) {
    const clause = KEYWORD_NAMES[String(decision.params.keyword)]
      ? null
      : optionalClause(source.rulesText, source.printedLine);
    if (clause !== null) return `${source.name}: ${clause}?`;
  }
  return plainYesNoQuestion(decision);
}

/** "1 Energy and 2 Body Power", or null when the cost has neither. */
function costWords({ cost, domains }: PaidCost): string | null {
  const parts: string[] = [];
  if (cost.energy > 0) parts.push(`${cost.energy} Energy`);
  const counts = new Map<string, number>();
  for (const symbol of cost.power) {
    const name = powerName(symbol as PowerSymbol, domains);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  for (const [name, count] of counts) parts.push(`${count} ${name}`);
  return parts.length === 0 ? null : joinAnd(parts);
}

/** #1414: the card the replaced event hits (id and numbered name), when visible to the decider. */
export function replacementTargetOf(
  decision: PendingDecision,
): { readonly id: CardInstanceId; readonly name: string } | null {
  if (decision.params.replacement !== true) return null;
  const value = decision.params.replacementTarget;
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.id !== "string" || typeof record.name !== "string") return null;
  return { id: record.id as CardInstanceId, name: record.name };
}

function plainYesNoQuestion(decision: PendingDecision): string {
  const paid = paidCostOf(decision);
  const words = paid === null ? null : costWords(paid);
  if (decision.params.replacement === true) {
    const source = decision.params.replacementSource;
    const sourceName = typeof source === "string" ? source : null;
    const target = replacementTargetOf(decision);
    const saves = decision.params.replacementSave === true;
    const self = decision.params.replacementSelf === true;
    const enterReady = decision.params.replacementEnterReady === true;
    let action: string;
    if (target === null) {
      action =
        sourceName === null
          ? "apply the replacement effect"
          : `apply the replacement effect from ${sourceName}`;
    } else if (enterReady) {
      action = `have ${target.name} enter ready`;
    } else if (saves) {
      action =
        self || sourceName === null
          ? `save ${target.name}`
          : `save ${target.name} with ${sourceName}`;
    } else {
      action =
        sourceName === null
          ? `apply the replacement effect to ${target.name}`
          : `apply ${sourceName} to ${target.name}`;
    }
    return words === null
      ? `${action[0]!.toUpperCase()}${action.slice(1)}?`
      : `Pay ${words} to ${action}?`;
  }
  const keyword = KEYWORD_NAMES[String(decision.params.keyword)];
  if (words === null) {
    return paid === null && keyword !== undefined ? `Use ${keyword}?` : "Use this optional effect?";
  }
  // The cost of a keyword's choice is the total of the play, with its additional cost.
  if (keyword !== undefined) return `Pay ${words} in total to use ${keyword}?`;
  return `Pay ${words} to use this optional effect?`;
}

/** What answering `value` to a "pay any amount" pays; null for another number. */
export function numberPayment(decision: PendingDecision, value: number): string | null {
  const paid = paidCostOf(decision, value);
  if (paid === null) return null;
  return `You pay ${costWords(paid) ?? "nothing"}.`;
}

/** One way to answer a replacement-order decision: the effect to apply first. */
export interface ReplacementOrderOption {
  /** The `decide` answer that applies this effect first. */
  readonly answer: string[];
  /** The effect's source card, numbered when two share a name; no name when it is hidden. */
  readonly label: string;
}

/**
 * 372: the effects of a `chooseMode` that orders the replacements applying to
 * one event, one option each (null when the decision is another one). The
 * modes are their positions; `replacementSources` has the name of each one's
 * card, for the deciding seat only.
 */
export function replacementOrderOptions(
  decision: PendingDecision,
): readonly ReplacementOrderOption[] | null {
  if (decision.kind !== "chooseMode" || decision.params.replacementOrder !== true) return null;
  const sources = Array.isArray(decision.params.replacementSources)
    ? decision.params.replacementSources
    : [];
  const names = decision.options.map((_, index) => {
    const source = sources[index];
    return typeof source === "string" ? source : "Replacement effect";
  });
  const labels = numberedNames(names);
  return decision.options.flatMap((option, index) => {
    if (typeof option !== "string") return [];
    return [{ answer: [option], label: labels[index]! }];
  });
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
export function modeInstruction(bounds: ModeBounds, execution: string | null = null): string {
  const phrase = modePhrase(bounds);
  return execution === null ? phrase : `${capitalize(execution)}: ${phrase}`;
}

function modePhrase({ min, max }: ModeBounds): string {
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

/** `chooseName`: the question, from the public `among` and whether the options are fixed. */
export function chooseNameQuestion(decision: PendingDecision): string {
  const among = decision.params.among;
  if (among === "spell") return "Name a spell.";
  if (among === "tag") return decision.options.length > 0 ? "Choose a tag." : "Name a tag.";
  return decision.options.length > 0 ? "Choose a name." : "Name a card or tag.";
}

/** The accessible label of the free-name input. */
export function chooseNameInputLabel(decision: PendingDecision): string {
  const among = decision.params.among;
  if (among === "spell") return "Spell name";
  if (among === "tag") return "Tag name";
  return "Name";
}

/** What is wrong with the typed name (null: nothing typed), or null when it can be sent. */
export function chooseNameProblem(value: string | null): string | null {
  return value !== null && value.trim().length > 0 ? null : "Enter a name.";
}

const joinOr = (parts: readonly string[]) =>
  parts.length <= 1
    ? (parts[0] ?? "")
    : parts.length === 2
      ? `${parts[0]} or ${parts[1]}`
      : `${parts.slice(0, -1).join(", ")}, or ${parts.at(-1)}`;

/** `chooseOption`: the named options to pick from ("Cards or Runes"). */
export function chooseOptionQuestion(decision: PendingDecision): string {
  const options = decision.options.filter((option): option is string => typeof option === "string");
  if (options.length === 0) return "Choose an option.";
  if (options.length === 1) return `Choose ${options[0]}.`;
  return `Choose one: ${joinOr(options)}.`;
}

/** `chooseTopOrBottom`: the card goes on the top or the bottom of its owner's Main Deck. */
export const topOrBottomQuestion = "Put the card on the top or bottom of the Main Deck.";

/** A seat in a `choosePlayer` decision, from the deciding player's point of view. */
export function playerChoiceLabel(option: string, viewer: Seat, opponent = "Opponent"): string {
  if (option === viewer) return "You";
  if (option === "p1" || option === "p2") return opponent;
  return option;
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

/* ---------------------------------------------------------------- */
/*  chooseObjects, orderItems, distribute (#119)                    */
/* ---------------------------------------------------------------- */

/** A Move destination token (`"base"` or a battlefield id) in player words. */
export function locationLabel(
  option: string,
  battlefields: readonly { readonly id: string; readonly name: string }[],
): string {
  if (option === "base") return "Base";
  return battlefields.find((bf) => bf.id === option)?.name ?? "Battlefield";
}

/**
 * 355.4: "Ride The Wind: choose where Daring Poro moves" for a Move destination
 * chosen as a card is played. The card is named while it is not on the Chain yet.
 * Null when the decision does not say what moves.
 */
export function destinationPrompt(
  view: GameState,
  defs: CardDefinitionMap,
  decision: PendingDecision,
): string | null {
  const { move, units, source } = decision.params;
  if (decision.kind !== "chooseLocation" || move !== true) return null;
  if (!Array.isArray(units) || units.length === 0) return null;
  const nameOf = (id: unknown) => {
    const card = view.cards[id as keyof typeof view.cards];
    return (card === undefined ? undefined : defs[card.defId]?.name) ?? "the unit";
  };
  const execution = executionLabel(decision);
  const lead = [
    typeof source === "string" ? nameOf(source) : null,
    execution === null ? null : `(${execution})`,
  ]
    .filter(Boolean)
    .join(" ");
  const ask = `choose where ${units.map(nameOf).join(", ")} ${units.length > 1 ? "move" : "moves"}`;
  return lead === "" ? `C${ask.slice(1)}` : `${lead}: ${ask}`;
}

/**
 * The targets of a Chain item with the destination each Move chose (355.4):
 * "Daring Poro to Base". With a paid [Repeat] (820.2), one group per execution.
 * A Move of the source itself has no target and reads "to <location>".
 */
export function chainChoices(
  item: ChainItem,
  nameOf: (id: CardInstanceId) => string,
  locationName: (token: string) => string,
): string {
  const targets = Object.entries(item.frame?.targets ?? {});
  const destinations = Object.entries(item.frame?.destinations ?? {}).filter(
    ([, token]) => token !== "",
  );
  const executionOf = (key: string) => Number(key.split("#")[1] ?? 1);
  const executions = [
    ...new Set([...targets, ...destinations].map(([key]) => executionOf(key))),
  ].sort((a, b) => a - b);
  const groups = executions.map((execution) => {
    const own = targets.filter(([key]) => executionOf(key) === execution);
    const to = new Map(destinations.filter(([key]) => executionOf(key) === execution));
    const parts = own.flatMap(([key, ids]) => {
      if (ids.length === 0) return [];
      const names = ids.map(nameOf).join(", ");
      const token = to.get(key);
      to.delete(key);
      return [token === undefined ? names : `${names} to ${locationName(token)}`];
    });
    parts.push(...[...to.values()].map((token) => `to ${locationName(token)}`));
    return { execution, text: parts.join(", ") };
  });
  if (groups.length < 2) return groups[0]?.text ?? "";
  return groups
    .map(({ execution, text }) => `${ordinal(execution)}: ${text === "" ? "None" : text}`)
    .join(" · ");
}

export interface ObjectBounds {
  readonly min: number;
  readonly max: number;
  /** How many can be chosen at most: `max` capped at the options (as the engine does). */
  readonly options: number;
}

/** `chooseObjects`: choose `min` to `max` of the options. */
export function objectBounds(decision: PendingDecision): ObjectBounds {
  const options = decision.options.length;
  const min = int(decision.params.min) ?? 0;
  const max = Math.min(int(decision.params.max) ?? options, options);
  return { min, max, options };
}

/** How many objects to choose, in player words: "Choose up to 2 objects.", "Choose any number of objects."… */
export function objectsInstruction(
  { min, max, options }: ObjectBounds,
  /** What the objects are, when they are all of one kind ("rune", #640). */
  noun = "object",
): string {
  const objects = (n: number) => `${n} ${noun}${n === 1 ? "" : "s"}`;
  if (min === max) return `Choose ${objects(max)}.`;
  if (min === 0 && max === options) return `Choose any number of ${noun}s.`;
  if (min === 0) return `Choose up to ${objects(max)}.`;
  return `Choose ${min} to ${objects(max)}.`;
}

/**
 * The heading of a choice among cards looked at or revealed from a Main Deck
 * (#474): what the effect did, in player words. "Stacked Deck: top 3 of your
 * Main Deck · choose 1"; without a known source, "Top 3 of …".
 */
export function peekInstruction(
  { min, max, options }: ObjectBounds,
  source: string | null,
  deck: "yours" | "opponent's",
): string {
  const top = `top ${options} of ${deck === "yours" ? "your" : "the opponent's"} Main Deck`;
  const count =
    min === max
      ? `choose ${max}`
      : min === 0 && max === options
        ? "choose any"
        : min === 0
          ? `choose up to ${max}`
          : `choose ${min} to ${max}`;
  const lead = source === null ? top.charAt(0).toUpperCase() + top.slice(1) : `${source}: ${top}`;
  return `${lead} · ${count}`;
}

/** The counter: "2 of up to 3 chosen" (or "1 of 2 chosen" when the count is fixed). */
export function objectsCounter(count: number, { min, max }: ObjectBounds): string {
  return `${count} of ${min === max ? "" : "up to "}${max} chosen`;
}

/** What is wrong with choosing `count` objects (the instruction), or null when the count fits. */
export function objectsProblem(count: number, bounds: ObjectBounds): string | null {
  return count >= bounds.min && count <= bounds.max ? null : objectsInstruction(bounds);
}

/**
 * #639: what a `chooseObjects` does to the objects, as a verb phrase over the
 * count ("discard 1 card", "ready up to 2 runes"). The engine names the action
 * in `params.action` (a step or cost part kind); one without wording here is
 * a plain "choose".
 */
const OBJECT_VERBS: Readonly<Record<string, (count: string) => string>> = {
  discard: (count) => `discard ${count}`,
  play: (count) => `play ${count}`,
  draw: (count) => `draw ${count}`,
  save: (count) => `save ${count}`,
  recycle: (count) => `recycle ${count}`,
  ready: (count) => `ready ${count}`,
  exhaust: (count) => `exhaust ${count}`,
  kill: (count) => `kill ${count}`,
  stun: (count) => `stun ${count}`,
  banish: (count) => `banish ${count}`,
  move: (count) => `move ${count}`,
  returnToHand: (count) => `return ${count} to hand`,
  putInTrash: (count) => `put ${count} into the trash`,
  putOnDeck: (count) => `put ${count} on the Main Deck`,
  spendBuff: (count) => `spend a Buff from ${count}`,
  gainControl: (count) => `gain control of ${count}`,
};

/** The kind of objects a choice is among, for its count ("2 runes"). */
export type ObjectNoun = "card" | "unit" | "gear" | "spell" | "rune" | "battlefield" | "legend";

/** The noun every option shares (its card type), or "card" when they differ or one is hidden. */
export function objectNoun(
  view: Pick<GameState, "cards">,
  defs: CardDefinitionMap,
  ids: readonly string[],
): ObjectNoun {
  const types = new Set(
    ids.map((id) => {
      const card = view.cards[id as CardInstanceId];
      return card ? (defs[card.defId]?.type ?? null) : null;
    }),
  );
  if (types.size !== 1) return "card";
  const [type] = types;
  return type ?? "card";
}

/** "1 rune", "2 runes"; gear is the same in the plural. */
const nounCount = (n: number, noun: ObjectNoun) =>
  `${n} ${n === 1 || noun === "gear" ? noun : `${noun}s`}`;

/** The count of a choice: "1 card", "up to 2 runes", "1 to 3 units". */
function countPhrase({ min, max }: ObjectBounds, noun: ObjectNoun): string {
  if (min === max) return nounCount(max, noun);
  if (min === 0) return `up to ${nounCount(max, noun)}`;
  return `${min} to ${nounCount(max, noun)}`;
}

/** The count of targets: "a target", "2 targets", "up to 2 targets". */
function targetPhrase({ min, max }: ObjectBounds): string {
  const targets = (n: number) => (n === 1 ? "a target" : `${n} targets`);
  if (min === max) return targets(max);
  if (min === 0) return `up to ${max === 1 ? "1 target" : targets(max)}`;
  return `${min} to ${max} targets`;
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** 820.2: "2nd execution" on a choice made for an additional execution of a [Repeat]. */
export function executionLabel(decision: PendingDecision): string | null {
  const execution = decision.params.execution;
  if (typeof execution !== "number") return null;
  const suffix = execution === 2 ? "nd" : execution === 3 ? "rd" : "th";
  return `${execution}${suffix} execution`;
}

/** What the earlier executions chose, by name: "Already chosen: Annie, Poro." */
export function earlierChoices(
  decision: PendingDecision,
  nameOf: (id: string) => string,
): string | null {
  const earlier = decision.params.earlier;
  if (!Array.isArray(earlier) || earlier.length === 0) return null;
  return `Already chosen: ${earlier.map((id) => nameOf(String(id))).join(", ")}.`;
}

/** "Source: phrase", or "Phrase." without a known source. */
const withSource = (phrase: string, source: string | null) =>
  source === null ? `${capitalize(phrase)}.` : `${source}: ${phrase}`;

/**
 * #639: the heading of a choice among objects on the table, naming the card
 * and what it does: "Traveling Merchant: discard 1 card", "Incinerate: choose
 * a target", "Annie - Dark Child: ready up to 2 runes". Without a known source
 * it is a sentence ("Discard 1 card.").
 */
export function objectsPrompt(
  decision: PendingDecision,
  bounds: ObjectBounds,
  source: string | null,
  noun: ObjectNoun,
  /** The view, to know which ability of the Chain asks (#762). */
  context?: { readonly view: Pick<GameState, "chain"> },
): string {
  if (source !== null && context !== undefined && isWeaponmasterChoice(context.view, decision)) {
    const count = bounds.min === bounds.max ? `${bounds.max}` : `up to ${bounds.max}`;
    return `${source} (Weaponmaster): attach ${count} Equipment to it`;
  }
  const action = typeof decision.params.action === "string" ? decision.params.action : undefined;
  const verb = action === undefined ? undefined : OBJECT_VERBS[action];
  const execution = executionLabel(decision);
  const named =
    execution === null
      ? source
      : source === null
        ? capitalize(execution)
        : `${source} (${execution})`;
  if (verb !== undefined) return withSource(verb(countPhrase(bounds, noun)), named);
  if (decision.params.target === true) return withSource(`choose ${targetPhrase(bounds)}`, named);
  return withSource(`choose ${countPhrase(bounds, noun)}`, named);
}

/**
 * #639: the heading of a choice among cards looked at on a Main Deck when the
 * effect names what it does: a Predict of 1 card is a question ("Mystic Poro:
 * recycle the top card of your Main Deck?"); otherwise it reads "Source: recycle
 * any of the top 3 cards of your Main Deck". Null when the choice has no action
 * (the peek heading stays `peekInstruction`).
 */
export function peekPrompt(
  decision: PendingDecision,
  { min, max, options }: ObjectBounds,
  source: string | null,
  deck: "yours" | "opponent's",
): string | null {
  const action = typeof decision.params.action === "string" ? decision.params.action : undefined;
  const verb = action === undefined ? undefined : OBJECT_VERBS[action];
  if (verb === undefined) return null;
  const owner = deck === "yours" ? "your" : "the opponent's";
  if (options === 1 && min === 0 && max === 1) {
    const question = verb(`the top card of ${owner} Main Deck`);
    return source === null ? `${capitalize(question)}?` : `${source}: ${question}?`;
  }
  const top = `the top ${options} cards of ${owner} Main Deck`;
  const count =
    min === max
      ? `${max} of ${top}`
      : min === 0 && max === options
        ? `any of ${top}`
        : min === 0
          ? `up to ${max} of ${top}`
          : `${min} to ${max} of ${top}`;
  return withSource(verb(count), source);
}

/**
 * #639: the card a `chooseObjects` comes from, by name: the card being played
 * (`params.source`, for the decider only, as it is not on the Chain yet), the
 * resolving Chain item, or the oldest pending item being finalized (a triggered
 * ability choosing its targets, #1138). Null when none is known.
 */
export function objectsSource(
  view: Pick<GameState, "cards" | "chain">,
  defs: CardDefinitionMap,
  decision: PendingDecision,
): string | null {
  const nameOf = (id: string | undefined) => {
    const card = id === undefined ? undefined : view.cards[id as CardInstanceId];
    return card ? (defs[card.defId]?.name ?? null) : null;
  };
  if (typeof decision.params.source === "string") return nameOf(decision.params.source);
  const asking = askingItem(view);
  return asking === undefined ? null : nameOf(asking.sourceId);
}

/** #762: the ability of the Chain item that asks `decision` (the resolving item, else the oldest pending). */
function askingAbilityId(
  view: Pick<GameState, "chain">,
  decision: PendingDecision,
): string | undefined {
  return decision.params.source === undefined ? askingItem(view)?.abilityId : undefined;
}

/** #762: the choice is the Equipment a Weaponmaster trigger attaches. */
export function isWeaponmasterChoice(
  view: Pick<GameState, "chain">,
  decision: PendingDecision,
): boolean {
  return (
    decision.kind === "chooseObjects" &&
    decision.params.action === undefined &&
    askingAbilityId(view, decision)?.startsWith("kw:weaponmaster:") === true
  );
}

/**
 * #762: the options of a Weaponmaster choice, each with where it is and whether
 * it is equipped: "Hand Hammer (in your Base, unequipped)", "Hand Hammer #2 (at
 * Windswept Hillock, attached to Sand Soldier)". Cards of one name get "#n".
 */
export function describeEquipmentOptions(
  view: Pick<GameState, "cards" | "pendingTriggers" | "battlefields" | "players">,
  defs: CardDefinitionMap,
  ids: readonly string[],
  viewer: Seat,
): Readonly<Record<string, string>> {
  const names = describeItems(view, defs, ids);
  const nameOf = (id: CardInstanceId) => {
    const card = view.cards[id];
    return card ? (defs[card.defId]?.name ?? "a card") : "a card";
  };
  return Object.fromEntries(
    ids.map((id) => {
      const cardId = id as CardInstanceId;
      const card = view.cards[cardId];
      const where = locateCard(view as GameState, cardId);
      const place =
        where === null
          ? null
          : where.zone === "base"
            ? `${where.seat === viewer ? "your" : "the opponent's"} Base`
            : where.zone === "battlefield"
              ? `at ${nameOf(view.battlefields[where.battlefield]!.card as CardInstanceId)}`
              : null;
      const state =
        card?.attachedTo === undefined ? "unequipped" : `attached to ${nameOf(card.attachedTo)}`;
      const detail =
        place === null ? state : `${place.startsWith("at") ? "" : "in "}${place}, ${state}`;
      return [id, `${names[id] ?? id} (${detail})`];
    }),
  );
}

/** #735: the legal targets of a target choice, counted by side relative to the deciding seat. */
export interface TargetSides {
  readonly friendly: number;
  readonly enemy: number;
  /** Every legal target belongs to the deciding seat (and there is at least one). */
  readonly onlyFriendly: boolean;
}

/**
 * #735: a target `chooseObjects` (`params.target`) among units counts how many
 * are controlled by the deciding seat (friendly) and how many by the opponent
 * (enemy). Null for any other choice (a discard, readying runes, the cards of
 * a deck), when the options are not all units, and when the choice has no
 * action (Equip and Quick-Draw only ever target friendly units, so they keep
 * their one-tap flow).
 */
export function targetSides(
  view: Pick<GameState, "cards">,
  defs: CardDefinitionMap,
  decision: PendingDecision,
): TargetSides | null {
  if (
    decision.kind !== "chooseObjects" ||
    decision.params.target !== true ||
    typeof decision.params.action !== "string"
  ) {
    return null;
  }
  const options = decision.options.filter((option): option is string => typeof option === "string");
  if (options.length === 0 || options.length !== decision.options.length) return null;
  let friendly = 0;
  let enemy = 0;
  for (const id of options) {
    const card = view.cards[id as CardInstanceId];
    const def = card ? defs[card.defId] : undefined;
    if (!card || def?.type !== "unit") return null;
    if (card.controller === decision.seat) friendly += 1;
    else enemy += 1;
  }
  return {
    friendly,
    enemy,
    onlyFriendly: friendly === options.length,
  };
}

/** "1 friendly · 0 enemy" for a target choice's sides (#735). */
export const targetSidesLabel = ({ friendly, enemy }: TargetSides): string =>
  `${friendly} friendly · ${enemy} enemy`;

/** The warning when every legal target belongs to the deciding seat (#735). */
export const ONLY_FRIENDLY_TARGETS_WARNING = "No enemy targets: only friendly targets are legal.";

/** The ids with the one at `from` moved to `to` (clamped to the list). */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  if (from < 0 || from >= next.length) return next;
  const [item] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(next.length, to)), 0, item!);
  return next;
}

export interface DistributeBounds {
  readonly total: number;
  readonly minEach: number;
}

/** `distribute`: how much to split and the least each target must get. */
export function distributeBounds(decision: PendingDecision): DistributeBounds {
  return { total: int(decision.params.total) ?? 0, minEach: int(decision.params.minEach) ?? 0 };
}

/** What the parts add up to, and how much is left to give. */
export function distributionLeft(
  targets: readonly string[],
  amounts: Readonly<Record<string, number>>,
  { total }: DistributeBounds,
): number {
  return total - targets.reduce((sum, id) => sum + (amounts[id] ?? 0), 0);
}

/** What is wrong with the split (null when it is whole and every target has its least). */
export function distributionProblem(
  targets: readonly string[],
  amounts: Readonly<Record<string, number>>,
  bounds: DistributeBounds,
): string | null {
  if (targets.some((id) => (amounts[id] ?? 0) < bounds.minEach)) {
    return `Each target needs at least ${bounds.minEach}.`;
  }
  const left = distributionLeft(targets, amounts, bounds);
  if (left > 0) return `${left} left to assign.`;
  if (left < 0) return `${-left} too many.`;
  return null;
}

/**
 * Runes of one type in a `chooseObjects` (#640): same card, same state, so any of them answers
 * the same. `label` is the name, with "(ready)"/"(exhausted)" when the same type shows in both.
 */
export interface RuneGroup {
  readonly key: string;
  readonly name: string;
  readonly label: string;
  readonly exhausted: boolean;
  /** In list (row) order. */
  readonly ids: readonly string[];
}

/** The options as rune groups, in the order each first appears; null unless every option is a rune. */
export function runeGroups(
  view: Pick<GameState, "cards">,
  defs: CardDefinitionMap,
  ids: readonly string[],
): readonly RuneGroup[] | null {
  if (ids.length === 0) return null;
  const groups = new Map<string, { name: string; exhausted: boolean; ids: string[] }>();
  for (const id of ids) {
    const card = view.cards[id as CardInstanceId];
    const def = card ? defs[card.defId] : undefined;
    if (!card || def?.type !== "rune") return null;
    const key = `${card.defId}:${card.exhausted ? "exhausted" : "ready"}`;
    const group = groups.get(key) ?? { name: def.name, exhausted: card.exhausted, ids: [] };
    group.ids.push(id);
    groups.set(key, group);
  }
  const all = [...groups.entries()];
  return all.map(([key, group]) => {
    const mixed = all.some(([, other]) => other.name === group.name && other !== group);
    const state = group.exhausted ? "exhausted" : "ready";
    return { key, ...group, label: mixed ? `${group.name} (${state})` : group.name };
  });
}

/**
 * The selection with `count` runes of `group` chosen: the group's chosen runes stay (the last
 * ones leave first) and its first unchosen ones join, never past `max` in all.
 */
export function withGroupCount(
  selected: readonly string[],
  group: Pick<RuneGroup, "ids">,
  count: number,
  max: number,
): readonly string[] {
  const inGroup = selected.filter((id) => group.ids.includes(id));
  const others = selected.length - inGroup.length;
  const target = Math.max(0, Math.min(count, group.ids.length, max - others));
  if (target <= inGroup.length) {
    const drop = new Set(inGroup.slice(target));
    return selected.filter((id) => !drop.has(id));
  }
  const added = group.ids.filter((id) => !selected.includes(id)).slice(0, target - inGroup.length);
  return [...selected, ...added];
}

/** The pending trigger `id` names, or undefined when the id is a card. */
export function pendingTriggerOf(view: Pick<GameState, "pendingTriggers">, id: string) {
  return view.pendingTriggers.find((candidate) => candidate.id === id);
}

/** A thing a decision lists: a card by its name, a pending trigger by its source's. */
export function describeItem(
  view: Pick<GameState, "cards" | "pendingTriggers">,
  defs: CardDefinitionMap,
  id: string,
): string {
  const card = view.cards[id as CardInstanceId];
  if (card) return defs[card.defId]?.name ?? "Unknown card";
  const trigger = view.pendingTriggers.find((candidate) => candidate.id === id);
  if (trigger) {
    const source = view.cards[trigger.sourceId];
    const name = defs[source?.defId ?? trigger.defId]?.name ?? "Unknown card";
    return `${name} · Triggered ability`;
  }
  return "Unknown item";
}

/** What a pending trigger does, in the words of its source's printed text (#742). */
export interface TriggerEffect {
  /** The printed effect ("When I conquer or hold, gain 2 XP."), or null when the text cannot say. */
  readonly text: string | null;
  /** The ability says "you may": the player decides whether it happens when it resolves. */
  readonly optional: boolean;
}

const TRIGGER_LINE = /^(?:when|whenever|at the|at)\b/i;

/**
 * The printed effect of a pending trigger. A keyword's trigger ("kw:hunt:0") reads the reminder
 * text of its keyword line ("[Hunt 2] (When I conquer or hold, gain 2 XP.)"); another ability
 * reads the one printed line that starts with "When"/"Whenever"/"At". With two such lines the
 * printed text cannot say which one triggered, so there is no text (null).
 */
export function triggerEffect(
  abilityId: string,
  rulesText: readonly string[],
  printedLine?: number,
): TriggerEffect {
  const lines = rulesText.map(printedTokens);
  const keyword = /^kw:(\w+):/.exec(abilityId)?.[1];
  let text: string | null = null;
  if (keyword !== undefined) {
    const line =
      (printedLine !== undefined && Number.isInteger(printedLine)
        ? lines[printedLine]
        : undefined) ??
      lines.find((candidate) =>
        candidate.toLowerCase().replace(/^\[/, "").startsWith(keyword.toLowerCase()),
      );
    const reminder = line === undefined ? null : /\((.+)\)\s*$/.exec(line)?.[1];
    text = reminder ?? null;
  } else if (
    printedLine !== undefined &&
    Number.isInteger(printedLine) &&
    lines[printedLine] !== undefined
  ) {
    text = lines[printedLine]!;
  } else {
    const triggered = lines.filter((line) => TRIGGER_LINE.test(line));
    text = triggered.length === 1 ? triggered[0]! : null;
  }
  return { text, optional: text !== null && /\bmay\b/i.test(text) };
}

/** Names for a list of ids; the ones that repeat get "#1", "#2" in list order. */
export function describeItems(
  view: Pick<GameState, "cards" | "pendingTriggers">,
  defs: CardDefinitionMap,
  ids: readonly string[],
): Readonly<Record<string, string>> {
  const names = ids.map((id) => describeItem(view, defs, id));
  return Object.fromEntries(
    ids.map((id, index) => {
      const name = names[index]!;
      if (names.filter((other) => other === name).length < 2) return [id, name];
      return [id, `${name} #${names.slice(0, index + 1).filter((other) => other === name).length}`];
    }),
  );
}

/**
 * `chainChoices` of an item that chose a Move destination (355.4), with the
 * names of the seat's view; null when it chose none.
 */
export function moveSummary(
  view: GameState,
  defs: CardDefinitionMap,
  item: ChainItem,
): string | null {
  if (!Object.values(item.frame?.destinations ?? {}).some((token) => token !== "")) return null;
  const nameOf = (id: CardInstanceId) => {
    const card = view.cards[id];
    return (card === undefined ? undefined : defs[card.defId]?.name) ?? "Unknown card";
  };
  const battlefields = view.battlefields.map((bf) => ({ id: bf.card, name: nameOf(bf.card) }));
  return chainChoices(item, nameOf, (token) => locationLabel(token, battlefields));
}
