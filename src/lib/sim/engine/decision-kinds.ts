/**
 * The decision kinds the card-script DSL asks for (Phase 3), on top of the
 * pending-decision mechanism of `decisions.ts`:
 *
 * - `yesNo`: "you may" (383.3.a, 403.1). Declining is always an option, so it
 *   always creates a decision, even when only "no" is viable.
 * - `chooseObjects { options, min, max }`: choose between `min` and `max` of
 *   the options (cards, targets…). Must choose when a legal choice exists
 *   (355.16–355.17, 403.4.b).
 * - `chooseMode { modes, pick, min?, repeat? }`: choose `pick` modes (or
 *   `min` to `pick`), distinct unless `repeat` (355.3, 388.1.b).
 * - `orderItems { items }`: put the items in an order (383.3.d, 417.5.a,
 *   437.1.a). One item creates no decision.
 * - `chooseNumber { min, max }`: choose a whole number in the range (204.3,
 *   "any amount").
 * - `distribute { total, targets, minEach }`: split `total` among the targets,
 *   at least `minEach` each (355.14.e–355.14.h).
 * - `chooseLocation { options }`: choose a Location for a Move ("Move a
 *   friendly unit") or, with `play`, to play a token to: `"base"` or a battlefield id.
 * - `chooseTopOrBottom`: "top or bottom of their Main Deck" (E8, #300):
 *   `"Top"` or `"Bottom"`.
 * - `chooseCostComponent`: choose which component an "either" cost discount
 *   reduces (`"Energy"` or `"Power"`, 356.4.c).
 * - `chooseOption { options }`: choose one labelled option at resolution
 *   ("Each other player chooses Cards or Runes"); the answer is its label.
 * - `chooseName { options?, among? }`: name a tag or card ("name a tag",
 *   "name a spell"): one of the fixed `options`, or a free non-empty name when
 *   there are none (`among` tells legal candidates whether it is a tag or a
 *   spell; the answer is the name).
 *
 * The options of a decision are the things chosen among (object ids, modes,
 * items, numbers, targets); the kind's other parameters (`min`, `max`,
 * `pick`, `total`, `minEach`) travel in `PendingDecision.params`, which both
 * seats see, so they must hold public data only. The options are seen only by
 * the deciding seat; the other sees how many there are (128, 107.3.f), except
 * for `yesNo`, which always shows two so that it does not tell whether "yes"
 * is viable.
 *
 * The continuation is data, never a closure: `resume` holds the name of an
 * entry of `EngineRules.decisionContinuations` and the frame of the DSL
 * executor that asked, so a state with a pending decision survives a JSON
 * round trip and replays the same way. With one legal answer
 * (`chooseObjects`, `chooseMode`, `chooseNumber`, `distribute`, a single-item
 * `orderItems`) no decision appears and the continuation runs at once.
 */

import type { Draft } from "immer";
import { z } from "zod";
import {
  decisionKind,
  requestDecision,
  type DecisionContext,
  type DecisionKind,
  type ResumeContext,
} from "./decisions";
import type { KeywordId } from "./dsl/keyword";
import { InternalEngineError } from "./errors";
import type { PayWithEntry } from "./intents";
import { locateCard, markSeen } from "./zones";
import {
  DOMAINS,
  decisionId,
  type CardDefinitionMap,
  type CardInstanceId,
  type Cost,
  type DecisionData,
  type DecisionOption,
  type DecisionValue,
  type Domain,
  type GameState,
  type PendingDecision,
  type ResourceUse,
  type Seat,
} from "./types";

/**
 * Continues the DSL executor once a decision is answered: `answer` is the
 * checked answer, `frame` the executor frame saved when it asked.
 */
export type DecisionContinuation = (
  draft: Draft<GameState>,
  answer: DecisionValue,
  frame: DecisionValue,
  ctx: ResumeContext,
) => void;

/** What the F3 kinds keep in `PendingDecision.resume`. */
export interface ContinuationData {
  /** The entry of `EngineRules.decisionContinuations` that continues the Task. */
  readonly continuation: string;
  /** The executor frame, plain JSON. */
  readonly frame: DecisionValue;
}

const continuationSchema = z.object({ continuation: z.string(), frame: z.unknown() });

/** At most this many answers are offered by `legalIntents` for one decision. */
export const MAX_DECISION_CANDIDATES = 64;

/** Run the continuation named in `ctx.decision.resume`; an unknown one is an engine bug. */
function continueWith(draft: Draft<GameState>, answer: DecisionValue, ctx: ResumeContext): void {
  const parsed = continuationSchema.safeParse(ctx.decision.resume);
  const name = parsed.success ? parsed.data.continuation : undefined;
  const table = ctx.rules.decisionContinuations;
  const handler = name !== undefined && Object.hasOwn(table, name) ? table[name] : undefined;
  if (!handler || !parsed.success) {
    throw new InternalEngineError(`No decision continuation ${String(name)}`);
  }
  handler(draft, answer, parsed.data.frame as DecisionValue, ctx);
}

const intSchema = z.number().int();

function numberParam(decision: PendingDecision, name: string): number {
  const value = decision.params[name];
  if (!intSchema.safeParse(value).success) {
    throw new InternalEngineError(`Decision ${decision.kind} needs an integer ${name}`);
  }
  return value as number;
}

function stringOptions(decision: PendingDecision): string[] {
  if (!decision.options.every((option) => typeof option === "string")) {
    throw new InternalEngineError(`Decision ${decision.kind} needs string options`);
  }
  return decision.options as string[];
}

/** Whether `answer` holds distinct options of `decision`. */
function distinctOptions(decision: PendingDecision, answer: readonly string[]): boolean {
  return (
    new Set(answer).size === answer.length && answer.every((a) => decision.options.includes(a))
  );
}

/**
 * The `size`-combinations of `items`, in order, at most `limit` of them; only
 * those `accept` takes (every one by default).
 */
function combinations<T>(
  items: readonly T[],
  size: number,
  limit: number,
  accept: (pick: readonly T[]) => boolean = () => true,
): T[][] {
  const out: T[][] = [];
  const pick: T[] = [];
  const walk = (start: number): void => {
    if (out.length >= limit) return;
    if (pick.length === size) {
      if (accept(pick)) out.push([...pick]);
      return;
    }
    for (let i = start; i <= items.length - (size - pick.length); i += 1) {
      pick.push(items[i]!);
      walk(i + 1);
      pick.pop();
    }
  };
  walk(0);
  return out;
}

/** The permutations of `items`, in lexicographic index order, at most `limit` of them. */
function permutations<T>(items: readonly T[], limit: number): T[][] {
  const out: T[][] = [];
  const used = items.map(() => false);
  const pick: T[] = [];
  const walk = (): void => {
    if (out.length >= limit) return;
    if (pick.length === items.length) {
      out.push([...pick]);
      return;
    }
    items.forEach((item, i) => {
      if (used[i]) return;
      used[i] = true;
      pick.push(item);
      walk();
      pick.pop();
      used[i] = false;
    });
  };
  walk();
  return out;
}

/* ---------------------------------------------------------------- */
/*  yesNo (383.3.a, 403.1)                                          */
/* ---------------------------------------------------------------- */

/**
 * "You may": the options are `[true, false]`, or `[false]` when only
 * declining is viable. It always creates a decision: declining is always an
 * option, so there is never a single answer to make for the player.
 */
export const yesNo: DecisionKind<boolean> = Object.freeze<DecisionKind<boolean>>({
  answerSchema: z.boolean(),
  validate: (decision) => {
    if (!decision.options.includes(false)) {
      throw new InternalEngineError("yesNo must offer declining (false)");
    }
    if (!decision.options.every((option) => option === true || option === false)) {
      throw new InternalEngineError("yesNo options are true and false");
    }
  },
  isLegal: (_state, decision, answer) => decision.options.includes(answer),
  soleAnswer: () => undefined,
  resume: (draft, answer, ctx) => continueWith(draft, answer, ctx),
});

/* ---------------------------------------------------------------- */
/*  chooseObjects (355.16–355.17, 403.4.b)                          */
/* ---------------------------------------------------------------- */

/**
 * Whether the cards `ids` all have different names ([Show Off], 832). The
 * names are read from the definitions, so the options never carry them (the
 * params of a decision are public).
 */
export function haveDistinctNames(
  state: GameState,
  defs: CardDefinitionMap,
  ids: readonly string[],
): boolean {
  const names = new Set<string>();
  for (const id of ids) {
    const card = Object.hasOwn(state.cards, id) ? state.cards[id as CardInstanceId] : undefined;
    const def =
      card !== undefined && Object.hasOwn(defs, card.defId) ? defs[card.defId] : undefined;
    if (def === undefined || names.has(def.name)) return false;
    names.add(def.name);
  }
  return true;
}

const idsSchema = z.array(z.string());

/** `min` and `max` of a `chooseObjects`, with `max` capped at the number of options. */
function objectBounds(decision: PendingDecision): { min: number; max: number } {
  const min = numberParam(decision, "min");
  const max = numberParam(decision, "max");
  return { min, max: Math.min(max, decision.options.length) };
}

/** The public Might cap of a `chooseObjects` ("… with total Might 4 or less"). */
function totalMightLimit(
  decision: PendingDecision,
): { readonly max: number; readonly mights: readonly number[] } | undefined {
  const raw = decision.params.totalMight;
  if (raw === undefined) return undefined;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new InternalEngineError("chooseObjects totalMight must hold max and mights");
  }
  const max = (raw as { max?: unknown }).max;
  const mights = (raw as { mights?: unknown }).mights;
  if (typeof max !== "number" || !Number.isInteger(max) || max < 0) {
    throw new InternalEngineError("chooseObjects totalMight.max must be a non-negative integer");
  }
  if (
    !Array.isArray(mights) ||
    mights.length !== decision.options.length ||
    !mights.every((value) => typeof value === "number" && Number.isInteger(value) && value >= 0)
  ) {
    throw new InternalEngineError("chooseObjects totalMight.mights must match the options");
  }
  return { max, mights: mights as number[] };
}

/** The Power each option's [Deflect] adds, and the most the chooser can pay (809.1.d). */
function deflectLimit(
  decision: PendingDecision,
): { readonly max: number; readonly values: readonly number[] } | undefined {
  const raw = decision.params.deflect;
  if (raw === undefined) return undefined;
  const { max, values } = raw as { max?: unknown; values?: unknown };
  if (
    typeof max !== "number" ||
    !Array.isArray(values) ||
    values.length !== decision.options.length
  ) {
    throw new InternalEngineError("chooseObjects deflect must hold max and one value per option");
  }
  return { max, values: values as number[] };
}

/** Whether the Deflect of the objects `answer` names can be paid. */
function withinDeflect(decision: PendingDecision, answer: readonly string[]): boolean {
  const limit = deflectLimit(decision);
  if (limit === undefined) return true;
  const options = stringOptions(decision);
  return answer.reduce((sum, id) => sum + (limit.values[options.indexOf(id)] ?? 0), 0) <= limit.max;
}

/** Whether the objects `answer` names add up to at most the Might cap. */
function withinTotalMight(decision: PendingDecision, answer: readonly string[]): boolean {
  const limit = totalMightLimit(decision);
  if (limit === undefined) return true;
  const options = stringOptions(decision);
  let sum = 0;
  for (const id of answer) {
    const index = options.indexOf(id);
    if (index < 0) return false;
    sum += limit.mights[index]!;
  }
  return sum <= limit.max;
}

/**
 * Choose between `min` and `max` distinct options. With one legal choice
 * (take every option, or none when `max` is 0) the engine makes it.
 */
export const chooseObjects: DecisionKind<string[]> = Object.freeze<DecisionKind<string[]>>({
  answerSchema: idsSchema,
  validate: (decision) => {
    stringOptions(decision);
    const min = numberParam(decision, "min");
    const max = numberParam(decision, "max");
    if (min < 0 || max < min || min > decision.options.length) {
      throw new InternalEngineError(
        `chooseObjects needs 0 <= min <= max and min <= ${decision.options.length} options`,
      );
    }
    totalMightLimit(decision);
    deflectLimit(decision);
  },
  isLegal: (_state, decision, answer) => {
    const { min, max } = objectBounds(decision);
    return (
      answer.length >= min &&
      answer.length <= max &&
      distinctOptions(decision, answer) &&
      withinTotalMight(decision, answer) &&
      withinDeflect(decision, answer)
    );
  },
  soleAnswer: (_state, options, decision) => {
    const { min, max } = objectBounds(decision);
    if (max === 0) return [];
    const all = stringOptions(decision);
    return min === options.length && withinTotalMight(decision, all) && withinDeflect(decision, all)
      ? all
      : undefined;
  },
  candidates: (state, decision, defs) => {
    const { min, max } = objectBounds(decision);
    // "With different names" (`distinctNames`) and the total Might cap: only accepted sets.
    const distinct = decision.params.distinctNames === true && defs !== undefined;
    const limit = totalMightLimit(decision);
    const accept =
      distinct || limit !== undefined || decision.params.deflect !== undefined
        ? (pick: readonly string[]) =>
            (!distinct || haveDistinctNames(state, defs!, pick)) &&
            withinTotalMight(decision, pick) &&
            withinDeflect(decision, pick)
        : undefined;
    const out: string[][] = [];
    for (let size = min; size <= max && out.length < MAX_DECISION_CANDIDATES; size += 1) {
      out.push(
        ...combinations(
          stringOptions(decision),
          size,
          MAX_DECISION_CANDIDATES - out.length,
          accept,
        ),
      );
    }
    return out;
  },
  resume: (draft, answer, ctx) => continueWith(draft, answer, ctx),
});

/* ---------------------------------------------------------------- */
/*  chooseMode (355.3)                                              */
/* ---------------------------------------------------------------- */

/** `min` (default `pick`) and `pick` of a `chooseMode`, and whether a mode may repeat. */
function modeBounds(decision: PendingDecision): { min: number; max: number; repeat: boolean } {
  const max = numberParam(decision, "pick");
  const min = decision.params.min === undefined ? max : numberParam(decision, "min");
  return { min, max, repeat: decision.params.repeat === true };
}

/** The multisets of `size` of `items` (combinations with repetition), at most `limit`. */
function multisets<T>(items: readonly T[], size: number, limit: number): T[][] {
  const out: T[][] = [];
  const pick: T[] = [];
  const walk = (start: number): void => {
    if (out.length >= limit) return;
    if (pick.length === size) {
      out.push([...pick]);
      return;
    }
    for (let i = start; i < items.length; i += 1) {
      pick.push(items[i]!);
      walk(i);
      pick.pop();
    }
  };
  walk(0);
  return out;
}

/**
 * Choose `pick` modes (355.3, 388.1.b), or between `min` and `pick` when the
 * request has a `min` ("up to"). Distinct unless `repeat` (the script allows
 * choosing a mode again). With as many modes as `pick`, no `min` and no
 * repeat, the engine chooses them all.
 */
export const chooseMode: DecisionKind<string[]> = Object.freeze<DecisionKind<string[]>>({
  answerSchema: idsSchema,
  validate: (decision) => {
    stringOptions(decision);
    const { min, max, repeat } = modeBounds(decision);
    const most = repeat ? Number.POSITIVE_INFINITY : decision.options.length;
    if (max < 1 || max > most || min < 0 || min > max) {
      throw new InternalEngineError(
        `chooseMode needs 0 <= min <= pick, 1 <= pick <= ${decision.options.length} modes`,
      );
    }
  },
  isLegal: (_state, decision, answer) => {
    const { min, max, repeat } = modeBounds(decision);
    if (answer.length < min || answer.length > max) return false;
    return repeat
      ? answer.every((mode) => decision.options.includes(mode))
      : distinctOptions(decision, answer);
  },
  soleAnswer: (_state, options, decision) => {
    const { min, max, repeat } = modeBounds(decision);
    return !repeat && min === max && max === options.length ? stringOptions(decision) : undefined;
  },
  candidates: (_state, decision) => {
    const { min, max, repeat } = modeBounds(decision);
    const modes = stringOptions(decision);
    const out: string[][] = [];
    for (let size = min; size <= max && out.length < MAX_DECISION_CANDIDATES; size += 1) {
      const limit = MAX_DECISION_CANDIDATES - out.length;
      out.push(...(repeat ? multisets(modes, size, limit) : combinations(modes, size, limit)));
    }
    return out;
  },
  resume: (draft, answer, ctx) => continueWith(draft, answer, ctx),
});

/* ---------------------------------------------------------------- */
/*  orderItems (383.3.d, 417.5.a, 437.1.a)                          */
/* ---------------------------------------------------------------- */

/** Put every item in an order: only exact permutations of the options. One item: no decision. */
export const orderItems: DecisionKind<string[]> = Object.freeze<DecisionKind<string[]>>({
  answerSchema: idsSchema,
  validate: (decision) => {
    stringOptions(decision);
  },
  isLegal: (_state, decision, answer) =>
    answer.length === decision.options.length && distinctOptions(decision, answer),
  soleAnswer: (_state, options, decision) =>
    options.length === 1 ? stringOptions(decision) : undefined,
  candidates: (_state, decision) => permutations(stringOptions(decision), MAX_DECISION_CANDIDATES),
  resume: (draft, answer, ctx) => continueWith(draft, answer, ctx),
});

/* ---------------------------------------------------------------- */
/*  chooseNumber (204.3)                                            */
/* ---------------------------------------------------------------- */

/** Choose a whole number from `min` to `max`; the options are those numbers. */
export const chooseNumber: DecisionKind<number> = Object.freeze<DecisionKind<number>>({
  answerSchema: intSchema,
  validate: (decision) => {
    const min = numberParam(decision, "min");
    const max = numberParam(decision, "max");
    const expected = Array.from({ length: max - min + 1 }, (_, i) => min + i);
    if (max < min || JSON.stringify(decision.options) !== JSON.stringify(expected)) {
      throw new InternalEngineError("chooseNumber options are the numbers from min to max");
    }
  },
  isLegal: (_state, decision, answer) =>
    answer >= numberParam(decision, "min") && answer <= numberParam(decision, "max"),
  candidates: (_state, decision) => {
    // A wide range ("any amount") offers its first numbers and its maximum.
    const numbers = decision.options as number[];
    if (numbers.length <= MAX_DECISION_CANDIDATES) return numbers;
    return [...numbers.slice(0, MAX_DECISION_CANDIDATES - 1), numbers[numbers.length - 1]!];
  },
  resume: (draft, answer, ctx) => continueWith(draft, answer, ctx),
});

/* ---------------------------------------------------------------- */
/*  distribute (355.14.e–355.14.h)                                  */
/* ---------------------------------------------------------------- */

/** A split: target → amount. A target left out gets 0. */
export type Distribution = Record<string, number>;

/** The canonical split: `minEach` each and the rest on the first target. */
function canonicalDistribution(decision: PendingDecision): Distribution {
  const targets = stringOptions(decision);
  const total = numberParam(decision, "total");
  const minEach = numberParam(decision, "minEach");
  const split = Object.fromEntries(targets.map((target) => [target, minEach]));
  split[targets[0]!] = total - minEach * (targets.length - 1);
  return split;
}

/**
 * Split `total` among the targets (the options), every target getting at
 * least `minEach` and the parts adding up to `total`. With one target, or
 * nothing left once everyone has `minEach`, the engine splits.
 */
export const distribute: DecisionKind<Distribution> = Object.freeze<DecisionKind<Distribution>>({
  answerSchema: z.record(z.string(), z.number().int().nonnegative()),
  validate: (decision) => {
    const targets = stringOptions(decision);
    const total = numberParam(decision, "total");
    const minEach = numberParam(decision, "minEach");
    if (minEach < 0 || total < minEach * targets.length) {
      throw new InternalEngineError(
        `distribute needs total >= minEach x ${targets.length} targets`,
      );
    }
  },
  isLegal: (_state, decision, answer) => {
    const targets = stringOptions(decision);
    const minEach = numberParam(decision, "minEach");
    if (!Object.keys(answer).every((key) => targets.includes(key))) return false;
    if (!targets.every((target) => (answer[target] ?? 0) >= minEach)) return false;
    const sum = Object.values(answer).reduce((acc, part) => acc + part, 0);
    return sum === numberParam(decision, "total");
  },
  soleAnswer: (_state, options, decision) => {
    const total = numberParam(decision, "total");
    const minEach = numberParam(decision, "minEach");
    return options.length === 1 || total === minEach * options.length
      ? canonicalDistribution(decision)
      : undefined;
  },
  candidates: (_state, decision) => {
    // One sample per target: `minEach` each and the rest on that target.
    const targets = stringOptions(decision);
    const total = numberParam(decision, "total");
    const minEach = numberParam(decision, "minEach");
    return targets.map((heavy) =>
      Object.fromEntries(
        targets.map((target) => [
          target,
          target === heavy ? total - minEach * (targets.length - 1) : minEach,
        ]),
      ),
    );
  },
  resume: (draft, answer, ctx) => continueWith(draft, answer, ctx),
});

/* ---------------------------------------------------------------- */
/*  chooseCostComponent (356.4.c)                                   */
/* ---------------------------------------------------------------- */

/** The component an "either" discount reduces: `"Energy"` or `"Power"`. */
export const chooseCostComponent: DecisionKind<string> = Object.freeze<DecisionKind<string>>({
  answerSchema: z.enum(["Energy", "Power"]),
  validate: (decision) => {
    const options = stringOptions(decision);
    if (!("Energy" === options[0] && "Power" === options[1])) {
      throw new InternalEngineError("chooseCostComponent offers Energy and Power");
    }
  },
  isLegal: (_state, decision, answer) => decision.options.includes(answer),
  candidates: (_state, decision) => stringOptions(decision),
  resume: (draft, answer, ctx) => continueWith(draft, answer, ctx),
});

/* ---------------------------------------------------------------- */
/*  choosePlayer (355.7, 740.1)                                     */
/* ---------------------------------------------------------------- */

/** Choose one of the players in `options`; the answer is that player's seat. */
export const choosePlayer: DecisionKind<Seat> = Object.freeze<DecisionKind<Seat>>({
  answerSchema: z.enum(["p1", "p2"]),
  validate: (decision) => {
    stringOptions(decision);
    if (!decision.options.every((option) => option === "p1" || option === "p2")) {
      throw new InternalEngineError("choosePlayer options are player seats");
    }
  },
  isLegal: (_state, decision, answer) => decision.options.includes(answer),
  candidates: (_state, decision) => stringOptions(decision) as Seat[],
  resume: (draft, answer, ctx) => continueWith(draft, answer, ctx),
});

/* ---------------------------------------------------------------- */
/*  chooseTopOrBottom (Keeper's Verdict, Altar of Memories)         */
/* ---------------------------------------------------------------- */

/** "top or bottom of their Main Deck": the answer is `"Top"` or `"Bottom"`. */
export const chooseTopOrBottom: DecisionKind<"Top" | "Bottom"> = Object.freeze<
  DecisionKind<"Top" | "Bottom">
>({
  answerSchema: z.enum(["Top", "Bottom"]),
  validate: (decision) => {
    const options = stringOptions(decision);
    if (!(options[0] === "Top" && options[1] === "Bottom")) {
      throw new InternalEngineError("chooseTopOrBottom offers Top and Bottom");
    }
  },
  isLegal: (_state, decision, answer) => decision.options.includes(answer),
  candidates: (_state, decision) => stringOptions(decision) as ("Top" | "Bottom")[],
  resume: (draft, answer, ctx) => continueWith(draft, answer, ctx),
});

/* ---------------------------------------------------------------- */
/*  chooseOption (355.7)                                            */
/* ---------------------------------------------------------------- */

/** Choose one labelled option at resolution; the answer is the option's label. */
export const chooseOption: DecisionKind<string> = Object.freeze<DecisionKind<string>>({
  answerSchema: z.string(),
  validate: (decision) => {
    stringOptions(decision);
  },
  isLegal: (_state, decision, answer) => decision.options.includes(answer),
  candidates: (_state, decision) => stringOptions(decision),
  resume: (draft, answer, ctx) => continueWith(draft, answer, ctx),
});

/* ---------------------------------------------------------------- */
/*  chooseName (135.2, The List, Fallen Feline)                     */
/* ---------------------------------------------------------------- */

const chooseNameAnswer = z.string().trim().min(1);

/**
 * Fixed catalog names a free `chooseName` offers when the match definitions
 * have none of the requested kind (#1372): a real spell and a real tag. The
 * engine never imports the catalog; `tests/unit/cards/free-name-fallback-1372.test.ts`
 * keeps both real catalog entries.
 */
export const FREE_NAME_FALLBACKS = Object.freeze({
  spell: "Falling Star",
  tag: "Poro",
} as const);

/**
 * Deterministic legal candidates for a free name: the tags or spell names of
 * the match's definitions. With none of that kind, the fixed catalog fallback
 * (#1372), so an empty list is never offered and a bot is never left without
 * an answer besides conceding.
 */
function freeNameCandidates(decision: PendingDecision, defs?: CardDefinitionMap): string[] {
  const among = decision.params.among;
  const names = new Set<string>();
  if (defs !== undefined) {
    for (const def of Object.values(defs)) {
      if (among !== "spell") for (const tag of def.tags) names.add(tag);
      if (among !== "tag" && def.type === "spell") names.add(def.name);
    }
  }
  if (names.size === 0) {
    return [among === "tag" ? FREE_NAME_FALLBACKS.tag : FREE_NAME_FALLBACKS.spell];
  }
  return [...names].sort().slice(0, MAX_DECISION_CANDIDATES);
}

/**
 * Name a tag or a card: one of the fixed `options` ("choose Bird, Cat, Dog, or
 * Poro") or, with none, a free non-empty name ("name a tag", "name a spell").
 * With a single fixed option the engine answers on its own; a free name always
 * asks. The answer is the name, trimmed.
 */
export const chooseName: DecisionKind<string> = Object.freeze<DecisionKind<string>>({
  answerSchema: chooseNameAnswer,
  allowEmptyOptions: true,
  validate: (decision) => {
    stringOptions(decision);
  },
  isLegal: (_state, decision, answer) =>
    decision.options.length === 0 ? answer.trim().length > 0 : decision.options.includes(answer),
  soleAnswer: (_state, options, decision) =>
    options.length === 1 ? stringOptions(decision)[0] : undefined,
  candidates: (_state, decision, defs) =>
    decision.options.length > 0 ? stringOptions(decision) : freeNameCandidates(decision, defs),
  resume: (draft, answer, ctx) => continueWith(draft, answer, ctx),
});

/* ---------------------------------------------------------------- */
/*  chooseLocation (421)                                            */
/* ---------------------------------------------------------------- */

/** A chosen Move destination: `"base"` (the moving unit's controller's Base) or a battlefield id. */
export const chooseLocation: DecisionKind<string> = Object.freeze<DecisionKind<string>>({
  answerSchema: z.string(),
  validate: (decision) => {
    stringOptions(decision);
  },
  isLegal: (_state, decision, answer) => distinctOptions(decision, [answer]),
  candidates: (_state, decision) => stringOptions(decision),
  resume: (draft, answer, ctx) => continueWith(draft, answer, ctx),
});

/* ---------------------------------------------------------------- */
/*  A decision that pays a cost (383.3.b, 430.3)                    */
/* ---------------------------------------------------------------- */

/** A Rune Pool cost a "yes" pays, and the domains its [C] symbols are paid with. */
export interface PaidCost {
  readonly cost: Cost;
  readonly domains: readonly Domain[];
  /** What the cost is paid for (a card play, a trigger's cost), for restricted resources. */
  readonly use?: ResourceUse;
}

const cardTypeSchema = z.enum(["unit", "gear", "spell", "rune", "battlefield", "legend"]);
const resourceUseSchema = z.union([
  z.object({ kind: z.literal("playCard"), cardType: cardTypeSchema }),
  z.object({ kind: z.literal("activatedAbility"), sourceType: cardTypeSchema }),
  z.object({ kind: z.literal("triggeredAbility"), sourceType: cardTypeSchema }),
  z.object({ kind: z.literal("other") }),
]);

const paidCostSchema = z.object({
  cost: z.object({ energy: z.number().int().min(0), power: z.array(z.string()) }),
  domains: z.array(z.enum(DOMAINS)),
  use: resourceUseSchema.optional(),
});

/**
 * The cost a "yes" to `decision` pays (public: it is printed on the card), or
 * null when answering pays nothing. For a "pay any amount" (`chooseNumber`
 * with `payAny`), the cost of answering `answer`.
 */
export function paidCostOf(decision: PendingDecision, answer?: unknown): PaidCost | null {
  if (decision.kind !== "yesNo" && decision.kind !== "chooseNumber") return null;
  const parsed = paidCostSchema.safeParse(decision.params);
  if (!parsed.success) return null;
  const paid = parsed.data as PaidCost;
  if (decision.kind === "yesNo") return paid;
  const of = decision.params.payAny;
  if (of !== "energy" && of !== "power") return null;
  const amount = typeof answer === "number" ? answer : 0;
  const { energy, power } = paid.cost;
  return {
    ...paid,
    cost:
      of === "energy"
        ? { energy: energy + amount, power }
        : { energy, power: [...power, ...Array<"A">(amount).fill("A")] },
  };
}

/* ---------------------------------------------------------------- */
/*  Asking                                                          */
/* ---------------------------------------------------------------- */

/** The F3 decision kinds, built into `DECISION_KINDS` (`rules.ts`). */
export const F3_DECISION_KINDS: Readonly<Record<string, DecisionKind>> = Object.freeze({
  yesNo: yesNo as DecisionKind,
  chooseObjects: chooseObjects as DecisionKind,
  chooseMode: chooseMode as DecisionKind,
  orderItems: orderItems as DecisionKind,
  chooseNumber: chooseNumber as DecisionKind,
  distribute: distribute as DecisionKind,
  chooseLocation: chooseLocation as DecisionKind,
  chooseCostComponent: chooseCostComponent as DecisionKind,
  choosePlayer: choosePlayer as DecisionKind,
  chooseTopOrBottom: chooseTopOrBottom as DecisionKind,
  chooseOption: chooseOption as DecisionKind,
  chooseName: chooseName as DecisionKind,
});

/** A request of one of the F3 kinds, as the DSL executor makes it. */
export type DecisionRequest =
  | {
      readonly kind: "yesNo";
      readonly yesViable: boolean;
      /**
       * "Yes" pays this Rune Pool cost (383.3.b): the answer may activate
       * rune Add abilities to pay it (430.3, `decide`'s `payWith`).
       */
      readonly pays?: PaidCost;
      readonly replacement?: {
        readonly source: string | null;
        /** #1414: the card the replaced event hits, when visible to the deciding seat. */
        readonly target?: { readonly id: CardInstanceId; readonly name: string };
        /** #1414: the replacement avoids the target's death ("save"). */
        readonly save?: true;
        /** #1414: the replacement's source is the affected card itself (compare ids, not names). */
        readonly self?: true;
        /** #1414: the self replacement makes the card enter ready. */
        readonly enterReady?: true;
      };
      /**
       * One way to pay `pays` computed where the replacement applies, which
       * the state seen by the deciding player may not show yet.
       */
      readonly payWith?: readonly PayWithEntry[];
      /** The keyword whose optional choice this is ([Accelerate], [Repeat], [Show Off]). */
      readonly keyword?: KeywordId;
      /**
       * #742: the Chain item whose "you may" or cost this is, when it is not the top of the Chain
       * (a trigger asks as it is finalized, with the triggers placed after it already on the Chain).
       */
      readonly chainItem?: string;
    }
  | {
      readonly kind: "chooseObjects";
      readonly options: readonly string[];
      readonly min: number;
      readonly max: number;
      /** The objects chosen must all have different names ([Show Off]). */
      readonly distinctNames?: true;
      /** The chosen objects' Might must add up to at most `max` ("total Might 4 or less"). */
      readonly totalMight?: { readonly max: number; readonly mights: readonly number[] };
      /** The [Deflect] Power of each option and the most that can be paid (809.1.d). */
      readonly deflect?: { readonly max: number; readonly values: readonly number[] };
      /**
       * #639: what is done to the chosen objects, for the prompt to name the
       * verb: the kind of the step that acts on them ("discard", "ready",
       * "recycle"…) or of the cost part ("kill", "exhaust"…). Public.
       */
      readonly action?: string;
      /** #639: the objects are targets (355.7) chosen as the spell or ability is played. */
      readonly target?: true;
      /**
       * #639: the card being played (or whose ability is activated) that asks,
       * while it is not on the Chain yet. Only the deciding seat sees it
       * (`projectState`): a card played from hand is still hidden there.
       */
      readonly source?: CardInstanceId;
      /** 820.2: the additional execution of a [Repeat] this choice is for (2, 3…). */
      readonly execution?: number;
      /** What the earlier executions chose, for the deciding seat to read. */
      readonly earlier?: readonly CardInstanceId[];
    }
  | {
      readonly kind: "chooseMode";
      /** 820.2.a: as `chooseObjects`' `execution`. */
      readonly execution?: number;
      readonly modes: readonly string[];
      /** How many modes, or the most when `min` is set. */
      readonly pick: number;
      /** "Up to": the fewest modes (0 allowed). Absent: exactly `pick`. */
      readonly min?: number;
      /** A mode may be chosen more than once (when the script allows it). */
      readonly repeat?: true;
      /**
       * 372: the modes are the replacement effects that apply to one event, in
       * order; `sources` names each one's card (null: not visible to the
       * deciding seat, or no card).
       */
      readonly replacementOrder?: { readonly sources: readonly (string | null)[] };
    }
  | { readonly kind: "orderItems"; readonly items: readonly string[] }
  | {
      readonly kind: "chooseNumber";
      readonly min: number;
      readonly max: number;
      /** The number chosen is paid: `pays` plus that much of `of` (204.3.a). */
      readonly payAny?: { readonly of: "energy" | "power"; readonly pays: PaidCost };
    }
  | {
      readonly kind: "distribute";
      readonly total: number;
      readonly targets: readonly string[];
      readonly minEach: number;
    }
  | {
      readonly kind: "chooseLocation";
      readonly options: readonly string[];
      /** A Location to play something to (not a Move destination): the board offers "Play here". */
      readonly play?: true;
      /** A Move destination (355.4): the board offers "Move here". */
      readonly move?: true;
      /** With `move`: the units that Move. */
      readonly units?: readonly string[];
      /** With `move`: the card being played, not on the Chain yet. */
      readonly source?: string;
      /** With `move`: the [Repeat] execution it is chosen for, from 2. */
      readonly execution?: number;
      /** With `play`: the definition of the token being played. */
      readonly token?: string;
      /** With `play`: the 1-based position of this token when several are played in turn. */
      readonly tokenIndex?: number;
      /** With `play`: how many tokens are played in turn (not sent when one). */
      readonly tokenTotal?: number;
    }
  | { readonly kind: "chooseCostComponent" }
  | { readonly kind: "choosePlayer"; readonly options: readonly Seat[] }
  | { readonly kind: "chooseTopOrBottom" }
  | { readonly kind: "chooseOption"; readonly options: readonly string[] }
  | {
      readonly kind: "chooseName";
      /** Fixed names to choose among; absent: a free name. */
      readonly options?: readonly string[];
      /** What a free name names, for the legal candidates offered to bots. */
      readonly among?: "tag" | "spell";
    };

function optionsAndParams(request: DecisionRequest): {
  options: DecisionOption[];
  params: DecisionData;
} {
  switch (request.kind) {
    case "yesNo":
      return {
        options: request.yesViable ? [true, false] : [false],
        params: {
          ...(request.payWith && {
            payWith: request.payWith.map((entry) => ({ ...entry })),
          }),
          ...(request.replacement && {
            replacement: true,
            replacementSource: request.replacement.source,
            ...(request.replacement.target && {
              replacementTarget: { ...request.replacement.target },
            }),
            ...(request.replacement.save === true && { replacementSave: true }),
            ...(request.replacement.self === true && { replacementSelf: true }),
            ...(request.replacement.enterReady === true && { replacementEnterReady: true }),
          }),
          ...(request.pays && {
            cost: { energy: request.pays.cost.energy, power: [...request.pays.cost.power] },
            domains: [...request.pays.domains],
            ...(request.pays.use === undefined ? {} : { use: request.pays.use }),
          }),
          ...(request.keyword && { keyword: request.keyword }),
          ...(request.chainItem !== undefined && { chainItem: request.chainItem }),
        },
      };
    case "chooseObjects":
      return {
        options: [...request.options],
        params: {
          min: request.min,
          max: request.max,
          ...(request.action === undefined ? {} : { action: request.action }),
          ...(request.target ? { target: true } : {}),
          ...(request.source === undefined ? {} : { source: request.source }),
          ...(request.execution === undefined ? {} : { execution: request.execution }),
          ...(request.earlier === undefined ? {} : { earlier: [...request.earlier] }),
          ...(request.distinctNames ? { distinctNames: true } : {}),
          ...(request.totalMight
            ? {
                totalMight: {
                  max: request.totalMight.max,
                  mights: [...request.totalMight.mights],
                },
              }
            : {}),
          ...(request.deflect
            ? { deflect: { max: request.deflect.max, values: [...request.deflect.values] } }
            : {}),
        },
      };
    case "chooseMode":
      return {
        options: [...request.modes],
        params: {
          pick: request.pick,
          ...(request.execution === undefined ? {} : { execution: request.execution }),
          ...(request.min === undefined ? {} : { min: request.min }),
          ...(request.repeat ? { repeat: true } : {}),
          ...(request.replacementOrder && {
            replacement: true,
            replacementOrder: true,
            replacementSources: [...request.replacementOrder.sources],
          }),
        },
      };
    case "orderItems":
      return { options: [...request.items], params: {} };
    case "chooseNumber": {
      const length = Math.max(0, request.max - request.min + 1);
      return {
        options: Array.from({ length }, (_, i) => request.min + i),
        params: {
          min: request.min,
          max: request.max,
          ...(request.payAny && {
            payAny: request.payAny.of,
            cost: {
              energy: request.payAny.pays.cost.energy,
              power: [...request.payAny.pays.cost.power],
            },
            domains: [...request.payAny.pays.domains],
            ...(request.payAny.pays.use === undefined ? {} : { use: request.payAny.pays.use }),
          }),
        },
      };
    }
    case "distribute":
      return {
        options: [...request.targets],
        params: { total: request.total, minEach: request.minEach },
      };
    case "chooseLocation":
      return {
        options: [...request.options],
        params:
          request.play === true
            ? {
                play: true,
                ...(request.token === undefined ? {} : { token: request.token }),
                ...(request.tokenIndex === undefined ? {} : { tokenIndex: request.tokenIndex }),
                ...(request.tokenTotal === undefined ? {} : { tokenTotal: request.tokenTotal }),
              }
            : request.move === true
              ? {
                  move: true,
                  ...(request.units === undefined ? {} : { units: [...request.units] }),
                  ...(request.source === undefined ? {} : { source: request.source }),
                  ...(request.execution === undefined ? {} : { execution: request.execution }),
                }
              : {},
      };
    case "chooseCostComponent":
      return { options: ["Energy", "Power"], params: {} };
    case "choosePlayer":
      return { options: [...request.options], params: {} };
    case "chooseTopOrBottom":
      return { options: ["Top", "Bottom"], params: {} };
    case "chooseOption":
      return { options: [...request.options], params: {} };
    case "chooseName":
      return {
        options: [...(request.options ?? [])],
        params: request.among === undefined ? {} : { among: request.among },
      };
  }
}

/**
 * Ask `seat` for a decision of one of the F3 kinds. `continuation` names the
 * entry of `EngineRules.decisionContinuations` that resumes the executor, with
 * `frame`, once the answer is in (at once when the engine answers on its own,
 * and then null is returned). Otherwise the pending decision is returned and
 * the caller must stop.
 */
export function askDecision(
  draft: Draft<GameState>,
  seat: Seat,
  request: DecisionRequest,
  continuation: string,
  frame: DecisionValue,
  ctx: DecisionContext,
): PendingDecision | null {
  if (!Object.hasOwn(ctx.rules.decisionContinuations, continuation)) {
    throw new InternalEngineError(`No decision continuation ${continuation}`);
  }
  const { options, params } = optionsAndParams(request);
  // A copy, so the frame the continuation gets is the same plain data whether
  // the engine answers at once or the decision waits in the state.
  const resume: ContinuationData = {
    continuation,
    frame: JSON.parse(JSON.stringify(frame)) as DecisionValue,
  };
  return requestDecision(draft, seat, request.kind, options, ctx, { ...resume }, params);
}

/**
 * The sole legal answer to a `DecisionRequest`, or undefined when the player
 * has a real choice. Used when a replacement's instructions run during the
 * replay of an intent: a sole answer is made on its own, without a decision,
 * while any real choice is asked and replayed through the intent like the
 * replacement's "may" (371).
 */
export function soleDecisionAnswer(
  draft: Draft<GameState>,
  seat: Seat,
  request: DecisionRequest,
  ctx: DecisionContext,
): DecisionValue | undefined {
  const { options, params } = optionsAndParams(request);
  const handler = decisionKind(request.kind, ctx.rules);
  const decision: PendingDecision = {
    id: decisionId("dc-sole"),
    seat,
    kind: request.kind,
    options,
    params,
    resume: { continuation: "", frame: null },
  };
  handler.validate?.(decision);
  const sole = handler.soleAnswer
    ? handler.soleAnswer(draft as GameState, options, decision)
    : options.length === 1
      ? options[0]
      : undefined;
  if (sole === undefined) return undefined;
  const parsed = handler.answerSchema.safeParse(sole);
  if (!parsed.success || !handler.isLegal(draft as GameState, decision, parsed.data)) {
    throw new InternalEngineError(`The sole answer to ${request.kind} is not a legal answer`);
  }
  if (request.kind === "chooseObjects") {
    markSeen(
      draft,
      options.filter((option): option is CardInstanceId => {
        if (typeof option !== "string" || !Object.hasOwn(draft.cards, option)) return false;
        const location = locateCard(draft as GameState, option as CardInstanceId);
        return (
          location !== null &&
          (location.zone === "mainDeck" || location.zone === "runeDeck") &&
          location.seat === seat
        );
      }),
      seat,
    );
  }
  return parsed.data as DecisionValue;
}
