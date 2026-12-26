/**
 * The intents a seat may submit right now: for the UI to grey out actions and
 * for bots. Each candidate is confirmed with `checkIntent`, so every intent
 * returned is accepted by `applyIntent` on the same state.
 *
 * Only the player with Priority takes Discretionary Actions (312.1, 411.1);
 * a mulligan is a Limited Action made when the game asks for it (117). With a
 * chain the state is Closed and only Reactions may be played (309.1.a, 159.2);
 * the Turn Player ends the turn in a Neutral Open State (316.9); a player may
 * concede at any time (650); while a decision is pending only the deciding
 * seat's `decide` and `concede` are accepted (333–335, 412). The candidates below mirror these checks only to
 * skip work: the reducers remain the authority.
 *
 * In a Showdown the player with Focus passes it instead of ending the turn,
 * and only Actions and Reactions may be played (308.1.a, 347).
 *
 * Pure and deterministic, with a fixed order: decide, mulligan, startGame,
 * passPriority or passFocus or endTurn, playCard, hide, activateAbility,
 * activateRune, standardMove, concede. A `playCard` carries one payment: the canonical one of
 * `canonicalPayment`, not every combination of runes. A `standardMove` moves
 * one ready unit to one Destination, plus one canonical group per
 * battlefield: every ready unit in the Base together (144.3), not every
 * subset. Intents never carry `expectedSeq`.
 *
 * `options.trusted` (#126) is the fast path for bot searches. Since #471 the
 * confirmation of an engine-built candidate is always a dry run (no Zod parse,
 * no freeze, no settle: nothing after the reducer rejects an intent); the
 * strict path still checks conservation once on the starting state in dev.
 * The result is exactly the same list in the same order; a test replays whole
 * matches to check it.
 */

import { checkCanonicalIntent, type ApplyOptions } from "./apply-intent";
import { assertConservation } from "./conservation";
import type { EngineRules } from "./chain";
import { DEFAULT_RULES } from "./rules";
import { MAX_MULLIGAN } from "./config";
import { decisionKind } from "./decisions";
import { paidCostOf } from "./decision-kinds";
import type { IntentInput, PayWithEntry } from "./intents";
import { hasKeyword, timingOf } from "./keywords";
import { hideCostOptions } from "./hide";
import { allEffects } from "./layers";
import { ACTIVATED_ABILITY_EFFECTS, COST_EFFECTS, STANDARD_MOVE_EFFECTS } from "./effect-filters";
import { hasRestriction } from "./restrictions";
import { prospectiveCost } from "./play";
import { prospectiveAbilityCost } from "./costs";
import { standardMoveCost } from "./standard-move";
import { playSourceOf, type PlaySource } from "./play-from";
import { canonicalPayment, decisionPayment, runesOf } from "./payment";
import { spendContext } from "./runes";
import { activeEffects, worksInZone } from "./dsl/passives";
import { activatedAbilitiesOf, baseCostOptions, mayActivate } from "./dsl/activated";
import { ambushLocations, validPlayLocations } from "./locations";
import { locationOf } from "./query";
import { facedownCardsOf, locateCard, locatorOf } from "./zones";
import { facedownLimitOf } from "./hide";
import {
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type ContinuousEffect,
  type GameState,
  type Location,
  type Seat,
} from "./types";
import { isPrintedUnitGear, isUnitLike } from "./types";

export { canonicalPayment } from "./payment";

export function legalIntents(
  state: GameState,
  seat: Seat,
  defs: CardDefinitionMap,
  rules: EngineRules = DEFAULT_RULES,
  options: ApplyOptions = {},
): IntentInput[] {
  const steps = legalIntentSteps(state, seat, defs, rules, options);
  let step = steps.next();
  while (step.done !== true) step = steps.next();
  return step.value;
}

/**
 * O que `legalIntents` confere, ainda sem dry run: parte pode ser ilegal. Para
 * quem valida só a jogada que escolher (continuações do revisor, #1531).
 */
export function candidateIntents(
  state: GameState,
  seat: Seat,
  defs: CardDefinitionMap,
  rules: EngineRules = DEFAULT_RULES,
): IntentInput[] {
  const concede: IntentInput = { type: "concede", seat };
  if (state.status.kind === "finished") return [];
  if (state.pendingDecision !== null) {
    return [...decideCandidates(state, seat, defs, rules), concede];
  }
  return [
    ...setupCandidates(state, seat),
    ...mulliganCandidates(state, seat),
    ...startGameCandidates(state, seat),
    ...priorityCandidates(state, seat, defs, rules),
    concede,
  ];
}

/**
 * `legalIntents` em passos: um `yield` depois de cada dry run, que num estado
 * com muitas opções de uma decisão pendente passa de centenas de ms no total.
 * Quem divide o processo com outras partidas (o planejador das personas, #1318)
 * pode devolver o controle entre eles. Lista e ordem são as mesmas.
 */
export function* legalIntentSteps(
  state: GameState,
  seat: Seat,
  defs: CardDefinitionMap,
  rules: EngineRules = DEFAULT_RULES,
  options: ApplyOptions = {},
): Generator<undefined, IntentInput[], void> {
  if (state.status.kind === "finished") return [];
  // #126/#471: the candidates are built right here, so their confirmation is a dry run (no
  // Zod parse, settle, conservation per candidate or freeze); the same list, in the same order.
  // The conservation invariant is checked once, on the state the candidates start from (dev only).
  if (options.trusted !== true && process.env.NODE_ENV !== "production") {
    assertConservation(state);
  }
  const concede: IntentInput = { type: "concede", seat };
  const check = (intent: IntentInput) => checkCanonicalIntent(state, intent, defs, rules).ok;
  if (state.pendingDecision !== null) {
    const decision = state.pendingDecision;
    const candidates = decideCandidates(state, seat, defs, rules);
    // #599: the candidates of such a kind are legal by construction; skip their dry runs.
    const sure = decision.seat === seat && decisionKind(decision.kind, rules).candidatesAreLegal;
    const answers: IntentInput[] = [];
    for (const candidate of candidates) {
      if (sure) answers.push(candidate);
      else {
        if (check(candidate)) answers.push(candidate);
        yield;
      }
    }
    if (check(concede)) answers.push(concede);
    return answers;
  }
  const candidates = candidateIntents(state, seat, defs, rules);
  const offeredAbilities = new Set<string>();
  const runeVerdict = runeVerdicts(state, check);
  const legal: IntentInput[] = [];
  for (const intent of candidates) {
    if (intent.type === "activateRune") {
      if (runeVerdict(intent)) legal.push(intent);
    } else if (intent.type !== "activateAbility") {
      if (check(intent)) legal.push(intent);
    } else {
      const key = JSON.stringify([intent.sourceId, intent.abilityId]);
      if (offeredAbilities.has(key) || !check(intent)) continue;
      offeredAbilities.add(key);
      legal.push(intent);
    }
    yield;
  }
  return legal;
}

/**
 * #1453: runas iguais em tudo menos o id recebem o mesmo veredito, então um dry run basta por
 * grupo (12 runas na Base davam 24 dry runs por lista). Uma runa que algum efeito, replacement
 * ou contador cita pelo id é conferida sozinha.
 */
function runeVerdicts(
  state: GameState,
  check: (intent: IntentInput) => boolean,
): (intent: Extract<IntentInput, { type: "activateRune" }>) => boolean {
  const verdicts = new Map<string, boolean>();
  let references: string | undefined;
  return (intent) => {
    const rune = state.cards[intent.runeId as CardInstanceId];
    references ??= JSON.stringify([
      state.effects,
      state.replacements,
      state.delayed,
      state.abilityUses,
      state.chain,
      state.showdown,
    ]);
    // O timestamp só ordena os efeitos cuja fonte é a carta, e uma runa básica não tem passivo.
    const { id, timestamp: _timestamp, ...traits } = rune!;
    void _timestamp;
    if (references.includes(`"${id}"`) || references.includes(`"${id}:`)) return check(intent);
    const key = `${intent.ability}:${JSON.stringify(traits)}`;
    let verdict = verdicts.get(key);
    if (verdict === undefined) verdicts.set(key, (verdict = check(intent)));
    return verdict;
  };
}

/**
 * 412: the deciding seat answers a pending decision with one of its options.
 * Kinds whose options describe the choice instead of listing the answers (a
 * damage split, every subset of a `chooseObjects`) offer their own `candidates`,
 * a sample of the legal answers capped at `MAX_DECISION_CANDIDATES` (64), the
 * smallest first; the UI or bot may build any other legal one. A "yes" that pays a cost
 * carries its canonical payment (430.3), like a `playCard`.
 */
function decideCandidates(
  state: GameState,
  seat: Seat,
  defs: CardDefinitionMap,
  rules: EngineRules,
): IntentInput[] {
  const decision = state.pendingDecision;
  if (decision === null || decision.seat !== seat) return [];
  const kind = decisionKind(decision.kind, rules);
  const answers = kind.candidates ? kind.candidates(state, decision, defs) : decision.options;
  // A replacement's cost is asked where it applies: its payment comes with it.
  const asked = decision.params.payWith as PayWithEntry[] | undefined;
  return answers.flatMap((answer): IntentInput[] => {
    const intent = { type: "decide" as const, seat, decisionId: decision.id, answer };
    const paid = paidCostOf(decision, answer);
    if (paid === null || answer === false) return [intent];
    const context = spendContext(state, paid.use ?? { kind: "other" });
    const payWith =
      asked ??
      decisionPayment(state, seat, paid.cost, defs, paid.domains, rules, context, {
        useKill: true,
      });
    if (payWith === null) return [];
    return [payWith.length > 0 ? { ...intent, payWith } : intent];
  });
}

/** #606: the setup picks of a seat: its battlefield (487.4) or the turn order (115). */
function setupCandidates(state: GameState, seat: Seat): IntentInput[] {
  const setup = state.setup;
  if (state.status.kind !== "setup" || !setup) return [];
  if (state.turn.phase === "battlefield" && !setup.picked[seat]) {
    return setup.options[seat].map((_, index) => ({ type: "chooseBattlefield", seat, index }));
  }
  if (state.turn.phase === "turnOrder" && setup.coinWinner === seat) {
    return [
      { type: "chooseTurnOrder", seat, order: "first" },
      { type: "chooseTurnOrder", seat, order: "second" },
    ];
  }
  return [];
}

/** 117.1: every subset of 0 to 2 hand cards, smallest first, in hand order. */
function mulliganCandidates(state: GameState, seat: Seat): IntentInput[] {
  if (state.turn.phase !== "mulligan" || !state.turn.mulliganPending[seat]) return [];
  const hand = state.players[seat].hand;
  const subsets: CardInstanceId[][] = [[]];
  for (let size = 1; size <= MAX_MULLIGAN; size++) {
    const pick = (from: number, chosen: CardInstanceId[]) => {
      if (chosen.length === size) {
        subsets.push(chosen);
        return;
      }
      for (let i = from; i < hand.length; i++) pick(i + 1, [...chosen, hand[i]!]);
    };
    pick(0, []);
  }
  return subsets.map((cardIds) => ({ type: "mulligan", seat, cardIds }));
}

/** 118: the First Player starts the game once both mulligans are done. */
function startGameCandidates(state: GameState, seat: Seat): IntentInput[] {
  return state.turn.phase === "ready" && state.turn.firstPlayer === seat
    ? [{ type: "startGame", seat }]
    : [];
}

/** Discretionary Actions: none without Priority (312.1). */
function priorityCandidates(
  state: GameState,
  seat: Seat,
  defs: CardDefinitionMap,
  rules: EngineRules,
): IntentInput[] {
  if (state.status.kind !== "playing" || state.chain.priority !== seat) return [];
  const candidates: IntentInput[] = [];
  const closed = state.chain.items.length > 0;
  const showdown = state.showdown !== null;
  if (closed) candidates.push({ type: "passPriority", seat });
  else if (showdown) candidates.push({ type: "passFocus", seat });
  else if (state.turn.turnPlayer === seat) candidates.push({ type: "endTurn", seat });

  const providers = rules.effectProviders;
  const cantPlayCards = hasRestriction(state, defs, seat, "playCard", providers);
  const zones = state.players[seat];
  // 811.1.b: a Hidden card in a Facedown Zone of a battlefield the seat controls is played from there.
  const facedown = state.battlefields.flatMap((bf) =>
    facedownCardsOf(bf).filter((id) => state.cards[id]?.controller === seat),
  );
  // 420.1.a: the Trash and the Banishment too, for the cards Flow or a permission lets be played from there.
  const outside = [...zones.trash, ...zones.banishment];
  for (const cardId of [...zones.hand, ...zones.championZone, ...facedown, ...outside]) {
    const def = definitionOf(state, defs, cardId);
    if (!def || (def.type !== "unit" && def.type !== "gear" && def.type !== "spell")) continue;
    if (
      cantPlayCards ||
      hasRestriction(state, defs, cardId, "playCard", providers) ||
      (def.type === "spell" &&
        hasRestriction(state, defs, seat, "playSpell", providers, { cardName: def.name }))
    ) {
      continue;
    }
    if (facedown.includes(cardId)) {
      const where = locateCard(state, cardId);
      const battlefield =
        where?.zone === "facedown" ? state.battlefields[where.battlefield]?.card : undefined;
      if (
        battlefield !== undefined &&
        hasRestriction(state, defs, seat, "revealHidden", providers, { battlefield })
      ) {
        continue;
      }
    }
    let source: PlaySource | null = null;
    if (outside.includes(cardId)) {
      source = playSourceOf(state, seat, cardId, def, defs, rules.effectProviders);
      if (source === null) continue;
    }
    const timing = timingOf(state, defs, cardId, rules.effectProviders);
    // 822.1.b: Ambush gives [Reaction] toward its battlefields only.
    const timed = !(closed && timing !== "reaction") && !(showdown && timing === "normal"); // 309.1.a, 159.2, 308.1.a
    const ambush = timed ? [] : ambushLocations(state, seat, cardId, defs, rules.effectProviders);
    if (!timed && ambush.length === 0) continue;
    const context = spendContext(state, { kind: "playCard", cardType: def.type });
    const priceForLocation = (location?: Location) => {
      let cost = prospectiveCost(state, seat, cardId, def, defs, rules, source, {
        ...(location === undefined ? {} : { location }),
      });
      let payWith =
        cost === null ? null : canonicalPayment(state, seat, cost, defs, def.domains, context);
      // A target-dependent discount ("spells that choose me") may make the play
      // affordable before its target is chosen; prefer the full-price payment
      // when it works, so any legal target remains payable.
      if (cost !== null && payWith === null) {
        const optimistic = prospectiveCost(state, seat, cardId, def, defs, rules, source, {
          assumeChoosesSource: true,
          ...(location === undefined ? {} : { location }),
        });
        const optimisticPay =
          optimistic === null
            ? null
            : canonicalPayment(state, seat, optimistic, defs, def.domains, context);
        if (optimistic !== null && optimisticPay !== null) {
          cost = optimistic;
          payWith = optimisticPay;
        }
      }
      return cost === null || payWith === null ? null : payWith.length > 0 ? { payWith } : {};
    };
    const unitLike = def.type === "unit" || isPrintedUnitGear(def);
    const locations = (
      timed ? validPlayLocations(state, seat, cardId, defs, rules.effectProviders) : ambush
    ).filter(
      (location) =>
        !(
          unitLike &&
          location.kind === "battlefield" &&
          hasRestriction(state, defs, seat, "playUnitToBattlefield", providers, {
            battlefield: location.id,
          })
        ),
    );
    const locationSensitive =
      (def.type === "unit" || def.type === "gear") &&
      activeEffects(state, defs, providers, COST_EFFECTS).some(
        (effect) =>
          effect.op.kind === "modifyCost" &&
          (effect.op.playedHere === true || effect.op.firstPlayedHereThisTurn === true),
      );
    if (locationSensitive) {
      for (const location of locations) {
        const pay = priceForLocation(location);
        if (pay !== null) candidates.push({ type: "playCard", seat, cardId, location, ...pay });
      }
      continue;
    }
    const pay = priceForLocation();
    if (pay === null) continue;
    const baseOnly =
      !unitLike && def.type === "gear" && locations.length === 1 && locations[0]!.kind === "base";
    if (unitLike || (def.type === "gear" && !baseOnly)) {
      // A gear that only goes to its Base keeps the intent without a Location.
      for (const location of locations) {
        candidates.push({ type: "playCard", seat, cardId, location, ...pay });
      }
    } else {
      candidates.push({ type: "playCard", seat, cardId, ...pay });
    }
  }

  candidates.push(...hideCandidates(state, seat, defs, rules));
  candidates.push(...activateAbilityCandidates(state, seat, defs, rules));

  // Own runes first, then the opponent's: `checkIntent` keeps the other
  // player's runes only when their ability says any player may use it (378.2).
  const runeSeats: readonly Seat[] = seat === "p1" ? ["p1", "p2"] : ["p2", "p1"];
  for (const owner of runeSeats) {
    for (const rune of runesOf(state, owner, defs)) {
      // An opponent's rune is only legal through an ability any player may use
      // (378.2). A printed exhaust/recycle is what findAbility picks; when it
      // is not anyPlayer, the candidate is rejected, so skip it before the check.
      const printedAnyPlayer = (ability: "exhaust" | "recycle") => {
        if (owner === seat) return true;
        const def = definitionOf(state, defs, rune.id);
        const printed = def?.abilities?.find((candidate) => candidate.id === ability);
        return printed === undefined || ("anyPlayer" in printed && printed.anyPlayer === true);
      };
      if (!rune.exhausted && printedAnyPlayer("exhaust")) {
        candidates.push({ type: "activateRune", seat, runeId: rune.id, ability: "exhaust" });
      }
      if (printedAnyPlayer("recycle")) {
        candidates.push({ type: "activateRune", seat, runeId: rune.id, ability: "recycle" });
      }
    }
  }
  candidates.push(...standardMoveCandidates(state, seat, defs, rules));
  return candidates;
}

/**
 * 811.1.a: each Hidden card of the hand and Champion Zone at each battlefield
 * the Turn Player controls with an empty Facedown Zone, with the canonical
 * payment of each affordable Hide cost (`costChoice` when there are several).
 * Only the Turn Player in an Open State may hide.
 */
function hideCandidates(
  state: GameState,
  seat: Seat,
  defs: CardDefinitionMap,
  rules: EngineRules,
): IntentInput[] {
  if (state.turn.turnPlayer !== seat || state.chain.items.length > 0) return [];
  const targets = state.battlefields.filter(
    (bf) =>
      bf.controller === seat &&
      facedownCardsOf(bf).length < facedownLimitOf(state, defs, rules.effectProviders, bf.card),
  );
  if (targets.length === 0) return [];
  const costs = hideCostOptions(state, defs, rules.effectProviders, seat);
  const payable = costs.flatMap((cost, index) => {
    const payWith = canonicalPayment(
      state,
      seat,
      cost,
      defs,
      [],
      spendContext(state, { kind: "other" }),
    );
    if (payWith === null) return [];
    return [
      {
        ...(costs.length > 1 ? { costChoice: index } : {}),
        ...(payWith.length > 0 ? { payWith } : {}),
      },
    ];
  });
  if (payable.length === 0) return [];
  const zones = state.players[seat];
  return [...zones.hand, ...zones.championZone]
    .filter((cardId) => hasKeyword(state, defs, cardId, "hidden", rules.effectProviders))
    .flatMap((cardId) =>
      targets.flatMap((bf) =>
        payable.map((option): IntentInput => ({
          type: "hide",
          seat,
          cardId,
          battlefieldId: bf.card,
          ...option,
        })),
      ),
    );
}

/**
 * 377–381: try each Base Cost of an activated ability in printed order
 * (`costChoice`, 204.1.b), keeping the first legal intent, with the canonical
 * payment of the part of the cost paid from the Rune Pool. Sources: the cards
 * `seat` controls on the board, plus the ones in its legend, champion, hand,
 * trash and banishment zones (an ability only works there when it says so,
 * 366.1, `worksInZone`), in id order. Basic runes are left out: their Add
 * abilities are the `activateRune` candidates. An [E] cost is skipped while
 * the source is exhausted. Timing, Priority, conditions, limits and the other
 * costs (XP, discards) are left to `checkIntent`.
 */
function activateAbilityCandidates(
  state: GameState,
  seat: Seat,
  defs: CardDefinitionMap,
  rules: EngineRules,
): IntentInput[] {
  const own = state.players[seat];
  const sources = new Set<CardInstanceId>([
    ...own.legendZone,
    ...own.championZone,
    ...own.hand,
    ...own.trash,
    ...own.banishment,
  ]);
  for (const owner of Object.values(state.players)) for (const id of owner.base) sources.add(id);
  for (const bf of state.battlefields) {
    for (const id of [...bf.units, ...bf.gear]) sources.add(id);
    sources.add(bf.card); // 378.1–378.2: a battlefield's ability, or one any player may use.
  }

  const candidates: IntentInput[] = [];
  let effects: ContinuousEffect[] | undefined;
  const locate = locatorOf(state);
  for (const sourceId of [...sources].sort(compareIds)) {
    const card = state.cards[sourceId];
    const def = definitionOf(state, defs, sourceId);
    if (!card || !def) continue;
    const abilities = activatedAbilitiesOf(
      state,
      defs,
      sourceId,
      rules.effectProviders,
      (effects ??= allEffects(state, defs, rules.effectProviders, ACTIVATED_ABILITY_EFFECTS)),
    );
    if (abilities.length === 0) continue;
    const where = locate(sourceId);
    if (where === null) continue;
    for (const ability of abilities) {
      if (!worksInZone(where, ability.zone)) continue;
      // Basic Runes cover `exhaust`/`recycle` through `activateRune`; other rune
      // abilities (or any player's, 378.2) use `activateAbility`.
      if (
        def.type === "rune" &&
        (ability.kind !== "activated" ||
          ability.anyPlayer !== true ||
          ability.id === "exhaust" ||
          ability.id === "recycle")
      ) {
        continue;
      }
      if (!mayActivate(state, { source: card, def, ability, where }, seat)) continue;
      const options = baseCostOptions(ability);
      options.forEach((cost, index) => {
        if (cost.exhaustSelf && card.exhausted) return;
        if (
          cost.disempowerSelf &&
          (!card.empowered ||
            (where.zone !== "base" && where.zone !== "battlefield" && where.zone !== "legendZone"))
        ) {
          return;
        }
        const baseCost = prospectiveAbilityCost(
          state,
          seat,
          sourceId,
          ability.id,
          { energy: cost.energy ?? 0, power: [...(cost.power ?? [])] },
          defs,
          rules,
        );
        const context = spendContext(state, {
          kind: "activatedAbility",
          sourceType: def.type,
        });
        const payWith = canonicalPayment(state, seat, baseCost, defs, def.domains, context);
        if (payWith === null) return;
        candidates.push({
          type: "activateAbility",
          seat,
          sourceId,
          abilityId: ability.id,
          ...(options.length > 1 ? { costChoice: index } : {}),
          ...(payWith.length > 0 ? { payWith } : {}),
        });
      });
    }
  }
  return candidates;
}

/**
 * 144: each ready unit `seat` controls on the board (by id) to each other
 * Location (its Base, then the battlefields in order), then every ready unit
 * in the Base together to each battlefield when there are two or more. Only
 * the Turn Player in a Neutral Open State may Standard Move (144.1); the
 * Origin → Destination rules are left to `checkIntent`.
 */
function standardMoveCandidates(
  state: GameState,
  seat: Seat,
  defs: CardDefinitionMap,
  rules: EngineRules,
): IntentInput[] {
  if (
    state.turn.turnPlayer !== seat ||
    state.turn.phase !== "main" ||
    state.showdown !== null ||
    state.chain.items.length > 0
  ) {
    return [];
  }
  const destinations: Location[] = [
    { kind: "base", seat },
    ...state.battlefields.map((bf): Location => ({ kind: "battlefield", id: bf.card })),
  ];
  const ready = (id: CardInstanceId) => {
    const card = state.cards[id];
    return (
      card !== undefined &&
      card.controller === seat &&
      !card.exhausted &&
      // 718.5.c: an Attached card cannot Move on its own.
      card.attachedTo === undefined &&
      isUnitLike(state, definitionOf(state, defs, id), id)
    );
  };
  const inBase = state.players[seat].base.filter(ready).sort(compareIds);
  const units = [...inBase, ...state.battlefields.flatMap((bf) => bf.units.filter(ready))].sort(
    compareIds,
  );

  const providers = rules.effectProviders;
  const effects = activeEffects(state, defs, providers, STANDARD_MOVE_EFFECTS);
  const canMoveTo = (unit: CardInstanceId, destination: Location) => {
    const context = { sourceSeat: seat };
    if (hasRestriction(state, defs, unit, "move", providers, context, effects)) return false;
    return !(
      destination.kind === "base" &&
      hasRestriction(state, defs, unit, "moveToBase", providers, context, effects)
    );
  };
  const candidates: IntentInput[] = [];
  const payable = (destination: Location, count: number) => {
    const cost = standardMoveCost(state, seat, destination, count, defs, providers, effects);
    if (cost.energy === 0 && cost.power.length === 0) return {};
    const payWith = canonicalPayment(
      state,
      seat,
      cost,
      defs,
      [],
      spendContext(state, { kind: "other" }),
    );
    if (payWith === null) return null;
    return payWith.length > 0 ? { payWith } : {};
  };
  for (const unit of units) {
    const from = locationOf(state, unit);
    for (const destination of destinations) {
      if (from !== null && sameLocation(from, destination)) continue;
      if (!canMoveTo(unit, destination)) continue;
      const pay = payable(destination, 1);
      if (pay === null) continue;
      candidates.push({ type: "standardMove", seat, unitIds: [unit], destination, ...pay });
    }
  }
  if (inBase.length > 1) {
    for (const destination of destinations) {
      if (destination.kind !== "battlefield") continue;
      if (!inBase.every((unit) => canMoveTo(unit, destination))) continue;
      const pay = payable(destination, inBase.length);
      if (pay === null) continue;
      candidates.push({
        type: "standardMove",
        seat,
        unitIds: inBase,
        destination,
        ...pay,
      });
    }
  }
  return candidates;
}

function sameLocation(a: Location, b: Location): boolean {
  if (a.kind === "base") return b.kind === "base" && a.seat === b.seat;
  return b.kind === "battlefield" && a.id === b.id;
}

function definitionOf(
  state: GameState,
  defs: CardDefinitionMap,
  id: CardInstanceId,
): CardDefinition | undefined {
  const defId = state.cards[id]?.defId;
  return defId !== undefined && Object.hasOwn(defs, defId) ? defs[defId] : undefined;
}

/** Ids in numeric order (`c2` before `c10`): shorter first, then by code unit. */
function compareIds(a: string, b: string): number {
  return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
}
