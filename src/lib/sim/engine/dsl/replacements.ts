import { castDraft, type Draft } from "immer";
import type { ModifyEntry, ModifyEvent } from "./ability";
import { InternalEngineError } from "../errors";
import type {
  ExecutedEvent,
  PerformContext,
  ReplaceableEvent,
  ReplacementEffect,
  ReplacementKind,
} from "../replacement";
import {
  cardInstanceId,
  type CardInstance,
  type ContinuousEffect,
  type CardInstanceId,
  type GameState,
  type Seat,
} from "../types";
import { tokenDefinitionId } from "./token";
import { locateCard, locatorOf } from "../zones";
import { keywordsOf } from "../keywords";
import { allEffects, type EffectProvider } from "../layers";
import { LOCAL_REPLACEMENT_EFFECTS } from "../effect-filters";
import { dependentKeywordAbilities } from "./dependent-keywords";
import { attachedAbilities } from "./equipment";
import { evaluateCondition, matchesFilter, type EvalContext } from "./evaluate";
import { runSteps } from "./interpreter";
import { abilityUses, isInactive, worksInZone } from "./passives";

/** The card an event acts on (the affected object), when it has one. */
export function eventSubject(event: ReplaceableEvent): CardInstanceId | undefined {
  switch (event.kind) {
    case "enterBoard":
    case "recall":
    case "reveal":
      return event.card;
    case "move":
    case "kill":
      return event.unit;
    case "dealDamage":
      return event.target;
    case "combatTie":
    case "wouldScore":
      return event.battlefield;
    case "wouldGoToTrash":
    case "wouldReturnToHand":
      return event.card;
    case "wouldStun":
    case "wouldGiveMight":
      return event.unit;
    default:
      return undefined;
  }
}

/** The player the event happens to ("they draw 1"), for conditions and steps. */
export function eventPlayerOf(state: GameState, event: ReplaceableEvent): Seat | undefined {
  switch (event.kind) {
    case "takeFromMainDeck":
    case "burnOut":
    case "gainPoints":
    case "wouldScore":
    case "wouldDraw":
      return event.seat;
    case "wouldGoToTrash":
      return event.owner;
    case "revealFromDeck":
      return event.seat;
    case "enterBoard":
      return event.controller ?? state.cards[event.card]?.controller;
    case "playToken":
      return event.controller;
    case "dealDamage":
    case "kill":
    case "recall":
    case "reveal":
    case "move":
      return state.cards[eventSubject(event)!]?.controller;
    case "wouldStun":
    case "wouldGiveMight":
      return state.cards[event.unit]?.controller;
    case "wouldReturnToHand":
      return state.cards[event.card]?.controller;
    case "channelRunes":
      return event.seat;
    case "combatTie":
      return undefined;
  }
}

/** Whether `filter` has no object predicates (only empty for subject-less events). */
function isEmptyFilter(filter: object): boolean {
  return Object.keys(filter).every((key) => key === "from");
}

/** Applies a `modifyEvent` edit to an event payload. */
export function applyModifyEvent(event: ReplaceableEvent, edit: ModifyEvent): ReplaceableEvent {
  const number = (value: number, change: NonNullable<ModifyEvent["damageAmount"]>): number => {
    if (typeof change === "number") return change;
    let next = value;
    if (change.multiply !== undefined) next *= change.multiply;
    if (change.add !== undefined) next += change.add;
    return next;
  };
  if (edit.damageAmount !== undefined && event.kind === "dealDamage") {
    return { ...event, amount: number(event.amount, edit.damageAmount) };
  }
  if (edit.points !== undefined && event.kind === "wouldScore") {
    return { ...event, amount: number(event.amount, edit.points) };
  }
  if (edit.points !== undefined && event.kind === "gainPoints") {
    return { ...event, amount: number(event.amount, edit.points) };
  }
  if (edit.mightAmount !== undefined && event.kind === "wouldGiveMight") {
    return { ...event, amount: number(event.amount, edit.mightAmount) };
  }
  if (edit.destination !== undefined && event.kind === "wouldDraw") {
    if (edit.destination === "trash" || edit.destination === "hand") {
      return { ...event, to: edit.destination };
    }
  }
  if (edit.destination !== undefined && event.kind === "wouldGoToTrash") {
    if (edit.destination === "trash" || edit.destination === "banishment") {
      return { ...event, to: edit.destination };
    }
  }
  if (edit.extraExhaustedRunes !== undefined && event.kind === "channelRunes") {
    return {
      ...event,
      extraExhausted: number(event.extraExhausted ?? 0, edit.extraExhaustedRunes),
    };
  }
  return event;
}

export function printedReplacements(
  state: GameState,
  defs: PerformContext["defs"],
  event?: ReplaceableEvent,
  providers: readonly EffectProvider[] = [],
): ReplacementEffect[] {
  const isReplacement = (ability: { kind: string; event?: string }) =>
    ability.kind === "replacement" && (event === undefined || ability.event === event.kind);
  const mayReplace = (def: NonNullable<PerformContext["defs"]>[string]) =>
    (def.abilities ?? []).some(isReplacement) ||
    (def.effectText ?? []).some(isReplacement) ||
    (def.keywords ?? []).some(
      (keyword) =>
        keyword.ability?.kind === "replacement" &&
        (event === undefined || keyword.ability.event === event.kind),
    );
  if (!defs || !Object.values(defs).some(mayReplace)) return [];
  const effects: ReplacementEffect[] = [];
  // Os efeitos contínuos da carta (só armazenados, com os providers) são lidos
  // uma vez por passagem em vez de uma vez por carta: `keywordsOf` abaixo reusa.
  let allContinuous: readonly ContinuousEffect[] | undefined;
  const locate = locatorOf(state);
  for (const card of Object.values(state.cards)) {
    const def = Object.hasOwn(defs, card.defId) ? defs[card.defId] : undefined;
    if (!def) continue;
    const hasAttachments = (card.attachments?.length ?? 0) > 0;
    if (!mayReplace(def) && !hasAttachments) continue;
    const where = locate(card.id);
    if (where === null || isInactive(state, card.id)) continue;
    // 136, 435.1.c: the attached Effect Text is appended to the Top-Most Card's
    // Rules Text, so the unit is the source and the Equipment is `linkSource`.
    const attached = hasAttachments
      ? attachedAbilities(state, defs, card.id).filter(isReplacement)
      : [];
    if (!mayReplace(def) && attached.length === 0) continue;
    const keywordAbilities = dependentKeywordAbilities(
      keywordsOf(
        state,
        defs,
        card.id,
        providers,
        (allContinuous ??= allEffects(state, defs, providers, LOCAL_REPLACEMENT_EFFECTS)),
      ),
    ).filter((ability) => ability.kind === "replacement");
    const abilities = [...(def.abilities ?? []), ...attached, ...keywordAbilities];
    if (!abilities.some(isReplacement)) continue;
    abilities.forEach((ability, index) => {
      if (ability.kind !== "replacement" || (event !== undefined && ability.event !== event.kind))
        return;
      const entering = event?.kind === "enterBoard" && event.card === card.id;
      const revealingSelf = event?.kind === "reveal" && event.card === card.id;
      const secret =
        where.zone === "mainDeck" ||
        where.zone === "runeDeck" ||
        where.zone === "hand" ||
        where.zone === "facedown";
      if (!entering && !revealingSelf && (secret || !worksInZone(where, ability.zone))) return;
      const printedController =
        where.zone === "battlefieldCard"
          ? (state.battlefields[where.battlefield]?.controller ?? card.controller)
          : card.controller;
      const linked = ability.linkSource;
      effects.push({
        id: `printed:${card.id}:${String(index).padStart(4, "0")}`,
        kind: "script",
        sourceId: card.id,
        timestamp:
          (linked === undefined ? undefined : state.cards[linked]?.timestamp) ??
          card.timestamp ??
          -1,
        controller: entering ? (event.controller ?? card.controller) : printedController,
        script: { ability, bindings: {}, printed: true },
        ...(ability.limit
          ? {
              uses: {
                perTurn: ability.limit.times,
                usedThisTurn: abilityUses(state, card.id, ability.id),
              },
            }
          : {}),
      });
    });
  }
  return effects;
}

/** Materialize active public sources on committed states. Recheck them against
 * the live draft during perform, since a single Task can move their sources. */
export function syncPrintedReplacements(
  draft: Draft<GameState>,
  defs: NonNullable<PerformContext["defs"]>,
  providers: readonly EffectProvider[] = [],
) {
  const previous = draft.replacements;
  const printed = printedReplacements(draft, defs, undefined, providers);
  if (printed.length === 0 && !previous.some((effect) => effect.script?.printed)) return;
  draft.replacements = [
    ...previous.filter((effect) => !effect.script?.printed),
    ...printed.map((effect) => castDraft(effect)),
  ];
}

function bindingsOf(event: ReplaceableEvent, effect: ReplacementEffect) {
  const id = eventSubject(event);
  const link = effect.script?.ability.linkSource;
  return {
    ...effect.script?.bindings,
    event: id === undefined ? [] : [id],
    self: effect.sourceId === null ? [] : [effect.sourceId],
    ...(link === undefined ? {} : { linkSource: [link] }),
  };
}

function entryDestination(
  state: GameState,
  destination: ModifyEntry["destination"],
  ctx: EvalContext,
) {
  if (destination === undefined) return undefined;
  const candidates = state.battlefields.filter(({ card }) => {
    if ("bound" in destination) {
      const bound = ctx.bindings[destination.bound];
      return bound !== undefined && typeof bound !== "number" && bound.includes(card);
    }
    return matchesFilter(state, card, destination, ctx);
  });
  return candidates.length === 1 ? candidates[0]!.card : undefined;
}

const PLAY_TOKEN_SUBJECT = cardInstanceId("event:playToken");

/** The state and pseudo-instance a `playToken` replacement filter reads. */
function tokenFilterState(
  event: Extract<ReplaceableEvent, { kind: "playToken" }>,
  state: GameState,
  defs: NonNullable<PerformContext["defs"]>,
): { readonly state: GameState; readonly id: CardInstanceId } {
  const model = event.copyFrom === undefined ? undefined : state.cards[event.copyFrom];
  const modelDef =
    model !== undefined && Object.hasOwn(defs, model.defId) ? defs[model.defId] : undefined;
  const defId = modelDef?.type === event.permanent ? model!.defId : tokenDefinitionId(event.token);
  const instance: CardInstance = {
    id: PLAY_TOKEN_SUBJECT,
    defId,
    owner: event.controller,
    controller: event.controller,
    token: true,
    exhausted: event.exhausted,
    damage: 0,
    damageBy: {},
    lastDamage: null,
  };
  return {
    state: { ...state, cards: { ...state.cards, [PLAY_TOKEN_SUBJECT]: instance } },
    id: PLAY_TOKEN_SUBJECT,
  };
}

function sourceTypeOf(event: ReplaceableEvent): "spell" | "ability" | undefined {
  switch (event.kind) {
    case "dealDamage":
    case "wouldStun":
    case "wouldGiveMight":
    case "wouldReturnToHand":
      return event.sourceType;
    case "kill":
      return event.attributedSourceType;
    default:
      return undefined;
  }
}

function eventByOf(event: ReplaceableEvent): Seat | undefined {
  switch (event.kind) {
    case "dealDamage":
      return event.responsible;
    case "wouldStun":
    case "wouldReturnToHand":
      return event.by;
    case "wouldGiveMight":
      return event.controller;
    case "kill":
      return event.attributedBy;
    default:
      return undefined;
  }
}

function eventAmountOf(event: ReplaceableEvent): number | undefined {
  switch (event.kind) {
    case "dealDamage":
    case "wouldGiveMight":
      return event.amount;
    default:
      return undefined;
  }
}

function eventChoosesOf(event: ReplaceableEvent): boolean | undefined {
  switch (event.kind) {
    case "wouldStun":
    case "wouldGiveMight":
    case "wouldReturnToHand":
      return event.chooses;
    default:
      return undefined;
  }
}

export const scriptReplacementKind: ReplacementKind = {
  applies: (event, state, effect, ctx) => {
    const ability = effect.script?.ability;
    if (
      ability === undefined ||
      ability.event !== event.kind ||
      ctx.defs === undefined ||
      effect.controller === null
    )
      return false;
    let filterState = state;
    let id = eventSubject(event);
    if (event.kind === "playToken") {
      const synthetic = tokenFilterState(event, state, ctx.defs);
      filterState = synthetic.state;
      id = synthetic.id;
    }
    if (id === undefined && !isEmptyFilter(ability.filter)) return false;
    if (event.kind === "playToken" && ability.filter.from === "mainDeck") return false;
    const eventPlayer = eventPlayerOf(filterState, event);
    const playing = state.chain.items.find(
      (item) => item.kind === "card" && item.sourceId === effect.sourceId,
    );
    const paidAdditionalRaw = playing?.payload.paidAdditional ?? playing?.frame?.paidAdditional;
    const paidAdditional = Array.isArray(paidAdditionalRaw)
      ? paidAdditionalRaw.filter((id): id is string => typeof id === "string")
      : undefined;
    const evalCtx = {
      defs: ctx.defs,
      rules: ctx.rules,
      source: effect.sourceId,
      controller: effect.controller,
      bindings: bindingsOf(event, effect),
      ...(paidAdditional === undefined ? {} : { paidAdditional }),
      ...(eventPlayer === undefined ? {} : { eventPlayer }),
      ...(event.kind === "combatTie"
        ? { eventAttacker: event.attacker, eventBattlefield: event.battlefield }
        : {}),
      ...(event.kind === "wouldScore" ? { eventBattlefield: event.battlefield } : {}),
      ...(event.kind === "enterBoard"
        ? {
            playedTo:
              event.location.kind === "battlefield" ? ("battlefield" as const) : ("base" as const),
            ...(event.location.kind === "battlefield"
              ? { eventBattlefield: event.location.id }
              : {}),
          }
        : {}),
      ...(sourceTypeOf(event) === undefined ? {} : { eventSourceType: sourceTypeOf(event) }),
      ...(eventByOf(event) === undefined ? {} : { eventBy: eventByOf(event) }),
      ...(eventAmountOf(event) === undefined ? {} : { eventAmount: eventAmountOf(event) }),
      ...(eventChoosesOf(event) === undefined ? {} : { eventChooses: eventChoosesOf(event) }),
    };
    if (
      id !== undefined &&
      event.kind !== "playToken" &&
      ability.filter.from === "mainDeck" &&
      locateCard(filterState, id)?.zone !== "mainDeck"
    )
      return false;
    return (
      (id === undefined ||
        matchesFilter(filterState, id, ability.filter, evalCtx, { anyZone: true })) &&
      (ability.condition === undefined ||
        evaluateCondition(filterState, ability.condition, evalCtx))
    );
  },
  replace: (event, state, effect, ctx) => {
    const ability = effect.script!.ability;
    if (ability.replaceWith === "skip") return [];
    let modified = event;
    let changed = false;
    for (const step of ability.replaceWith) {
      if (step.kind !== "modifyEvent") continue;
      modified = applyModifyEvent(modified, step);
      changed = true;
    }
    if (ability.mode === "instead" && !changed) return [];
    if (changed) return [modified];
    if (event.kind === "playToken") {
      let additional = 0;
      let token = event.token;
      let keywords = event.keywords;
      let replaced = false;
      for (const step of ability.replaceWith) {
        if (step.kind !== "modifyPlayToken") continue;
        additional += step.additionalCopies ?? 0;
        if (step.token !== undefined && step.token !== token) {
          token = step.token;
          keywords = step.keywords;
          replaced = true;
        } else if (step.keywords !== undefined) {
          keywords = step.keywords;
          replaced = true;
        }
      }
      if (additional === 0 && !replaced) return [event];
      // Another token in its place is no longer a copy of the original.
      const base: typeof event = { ...event };
      if (replaced) delete (base as { copyFrom?: unknown }).copyFrom;
      return [
        {
          ...base,
          token,
          ...(additional === 0
            ? {}
            : { additionalCopies: (event.additionalCopies ?? 0) + additional }),
          ...(keywords === undefined ? {} : { keywords }),
        },
      ];
    }
    if (event.kind !== "enterBoard") return [event];
    let entry = event;
    let addedBattlefield: typeof event.addedBattlefield;
    for (const step of ability.replaceWith) {
      if (step.kind !== "modifyEntry") continue;
      const battlefield = entryDestination(state, step.destination, {
        defs: ctx.defs!,
        rules: ctx.rules,
        source: effect.sourceId,
        controller: effect.controller!,
        bindings: bindingsOf(event, effect),
      });
      if (step.addBattlefield !== undefined) addedBattlefield = step.addBattlefield;
      entry = {
        ...entry,
        exhausted: step.exhausted ?? entry.exhausted,
        location: battlefield ? { kind: "battlefield", id: battlefield } : entry.location,
      };
    }
    if (addedBattlefield !== undefined) entry = { ...entry, addedBattlefield };
    return [entry];
  },
};

export function runReplacementSteps(
  draft: Draft<GameState>,
  event: ReplaceableEvent,
  effect: ReplacementEffect,
  ctx: PerformContext,
  chain: ReadonlySet<string>,
  declined: ReadonlySet<string>,
  entered?: CardInstanceId,
): ExecutedEvent[] {
  const instructions = effect.script?.ability.replaceWith;
  if (draft.status.kind === "finished" || instructions === undefined || instructions === "skip")
    return [];
  const steps = instructions.filter(
    (step) =>
      step.kind !== "modifyEntry" && step.kind !== "modifyPlayToken" && step.kind !== "modifyEvent",
  );
  if (steps.length === 0) return [];
  const executed: ExecutedEvent[] = [];
  const source =
    event.kind === "enterBoard" && event.card === effect.sourceId
      ? (entered ?? effect.sourceId)
      : effect.sourceId;
  const bindings = bindingsOf(event, effect);
  const eventPlayer = eventPlayerOf(draft as GameState, event);
  const linkSource = effect.script?.ability.linkSource;
  const result = runSteps(
    draft,
    {
      source,
      sourceType: "ability",
      controller: effect.controller!,
      bindings:
        entered === undefined
          ? bindings
          : { ...bindings, event: [entered], self: source === null ? [] : [source] },
      modes: [],
      targets: {},
      ...(linkSource === undefined ? {} : { linkSource }),
      ...(eventPlayer === undefined ? {} : { eventPlayer }),
      ...(event.kind === "combatTie" || event.kind === "wouldScore"
        ? { eventBattlefield: event.battlefield }
        : {}),
    },
    steps,
    {
      defs: ctx.defs!,
      events: ctx.events ?? [],
      replacementSteps: true,
      rules: {
        ...ctx.rules,
        replacementRuntime: {
          ...ctx.rules.replacementRuntime,
          defs: ctx.defs!,
          chain,
          declined,
          collect: executed,
        },
      },
    },
  );
  if (result.suspended)
    throw new InternalEngineError("Replacement instructions must finish without a decision");
  return executed;
}
