import { castDraft, type Draft } from "immer";
import type { ModifyEntry } from "./ability";
import { InternalEngineError } from "../errors";
import type {
  ExecutedEvent,
  PerformContext,
  ReplaceableEvent,
  ReplacementEffect,
  ReplacementKind,
} from "../replacement";
import { cardInstanceId, type CardInstance, type CardInstanceId, type GameState } from "../types";
import { tokenDefinitionId } from "./token";
import { locateCard } from "../zones";
import { evaluateCondition, matchesFilter, type EvalContext } from "./evaluate";
import { runSteps } from "./interpreter";
import { abilityUses, isInactive, worksInZone } from "./passives";

function subject(event: ReplaceableEvent): CardInstanceId | undefined {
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
      return event.battlefield;
    default:
      return undefined;
  }
}

export function printedReplacements(
  state: GameState,
  defs: PerformContext["defs"],
  event?: ReplaceableEvent,
): ReplacementEffect[] {
  if (
    !defs ||
    !Object.values(defs).some((def) =>
      def.abilities?.some(
        (ability) =>
          ability.kind === "replacement" && (event === undefined || ability.event === event.kind),
      ),
    )
  )
    return [];
  const effects: ReplacementEffect[] = [];
  for (const card of Object.values(state.cards)) {
    const abilities = defs[card.defId]?.abilities;
    if (
      !abilities?.some(
        (ability) =>
          ability.kind === "replacement" && (event === undefined || ability.event === event.kind),
      )
    )
      continue;
    const where = locateCard(state, card.id);
    if (where === null || isInactive(state, card.id)) continue;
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
      effects.push({
        id: `printed:${card.id}:${String(index).padStart(4, "0")}`,
        kind: "script",
        sourceId: card.id,
        timestamp: card.timestamp ?? -1,
        controller: entering ? (event.controller ?? card.controller) : card.controller,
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
) {
  const previous = draft.replacements;
  const printed = printedReplacements(draft, defs);
  if (printed.length === 0 && !previous.some((effect) => effect.script?.printed)) return;
  draft.replacements = [
    ...previous.filter((effect) => !effect.script?.printed),
    ...printed.map((effect) => castDraft(effect)),
  ];
}

function bindingsOf(event: ReplaceableEvent, effect: ReplacementEffect) {
  const id = subject(event);
  return {
    ...effect.script?.bindings,
    event: id === undefined ? [] : [id],
    self: effect.sourceId === null ? [] : [effect.sourceId],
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
    let id = subject(event);
    if (event.kind === "playToken") {
      const synthetic = tokenFilterState(event, state, ctx.defs);
      filterState = synthetic.state;
      id = synthetic.id;
    }
    if (id === undefined) return false;
    if (event.kind === "playToken" && ability.filter.from === "mainDeck") return false;
    const evalCtx = {
      defs: ctx.defs,
      rules: ctx.rules,
      source: effect.sourceId,
      controller: effect.controller,
      bindings: bindingsOf(event, effect),
      ...(event.kind === "combatTie"
        ? { eventAttacker: event.attacker, eventBattlefield: event.battlefield }
        : {}),
      ...(event.kind === "enterBoard"
        ? {
            playedTo:
              event.location.kind === "battlefield" ? ("battlefield" as const) : ("base" as const),
          }
        : {}),
    };
    if (
      event.kind !== "playToken" &&
      ability.filter.from === "mainDeck" &&
      locateCard(filterState, id)?.zone !== "mainDeck"
    )
      return false;
    return (
      matchesFilter(filterState, id, ability.filter, evalCtx, { anyZone: true }) &&
      (ability.condition === undefined ||
        evaluateCondition(filterState, ability.condition, evalCtx))
    );
  },
  replace: (event, state, effect, ctx) => {
    const ability = effect.script!.ability;
    if (ability.replaceWith === "skip" || ability.mode === "instead") return [];
    if (event.kind === "playToken") {
      let additional = 0;
      for (const step of ability.replaceWith) {
        if (step.kind === "modifyPlayToken") additional += step.additionalCopies;
      }
      if (additional === 0) return [event];
      return [{ ...event, additionalCopies: (event.additionalCopies ?? 0) + additional }];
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
    (step) => step.kind !== "modifyEntry" && step.kind !== "modifyPlayToken",
  );
  if (steps.length === 0) return [];
  const executed: ExecutedEvent[] = [];
  const source =
    event.kind === "enterBoard" && event.card === effect.sourceId
      ? (entered ?? effect.sourceId)
      : effect.sourceId;
  const bindings = bindingsOf(event, effect);
  const result = runSteps(
    draft,
    {
      source,
      controller: effect.controller!,
      bindings:
        entered === undefined
          ? bindings
          : { ...bindings, event: [entered], self: source === null ? [] : [source] },
      modes: [],
      targets: {},
    },
    steps,
    {
      defs: ctx.defs!,
      events: ctx.events ?? [],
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
