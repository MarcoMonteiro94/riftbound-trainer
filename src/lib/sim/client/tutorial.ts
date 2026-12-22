/**
 * O tutorial guiado (#688): uma partida roteirizada contra um oponente
 * roteirizado, com mão e decks fixos. O engine roda sem mudança de regras; o
 * roteiro vive aqui, como dado: cada passo diz o que o jogador pode fazer
 * (`allows`) e quando terminou (`done`). `createTutorialController` embrulha o
 * controller da partida e só deixa passar, do viewer, as ações do passo atual,
 * então a UI inteira (que lê `legalIntents` e despacha pelo controller) segue o
 * roteiro sem saber dele.
 *
 * Seed e decks foram escolhidos para a ordem de compra servir ao roteiro: mão
 * inicial com dois Daring Poro e dois Back to Back; o oponente só tem Shipyard
 * Skulker e uma lenda sem gatilhos. Os testes travam o roteiro inteiro.
 */

import type { BotInput } from "@/lib/sim/ai";
import { cardIdOf, findCatalogCard, starterDefinitionMap, toCardDefinition } from "@/lib/sim/cards";
import {
  applyIntent,
  createGame,
  DEFAULT_RULES,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameConfigInput,
  type GameState,
  type Intent,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import type { BotRunnerLike, DispatchResult, LogEntry, MatchController } from "./match-controller";

export const TUTORIAL_VIEWER: Seat = "p1";
export const TUTORIAL_OPPONENT: Seat = "p2";

const OPPONENT_CARDS = [
  "Miss Fortune - Bounty Hunter",
  "Miss Fortune - Captain",
  "Shipyard Skulker",
] as const;

const repeat = (name: string, count: number): string[] =>
  Array.from({ length: count }, () => cardIdOf(name));

/** The scripted match: fixed seed, fixed decks, the player goes first. */
export function tutorialConfig(): GameConfigInput {
  return {
    seed: 1,
    mode: "duel",
    firstPlayer: TUTORIAL_VIEWER,
    players: {
      p1: {
        legend: cardIdOf("Garen - Might of Demacia"),
        champion: cardIdOf("Garen - Commander"),
        mainDeck: [...repeat("Back to Back", 4), ...repeat("Daring Poro", 26)],
        runeDeck: [...repeat("Body Rune", 6), ...repeat("Order Rune", 6)],
        battlefields: repeat("Windswept Hillock", 3),
      },
      p2: {
        legend: cardIdOf("Miss Fortune - Bounty Hunter"),
        champion: cardIdOf("Miss Fortune - Captain"),
        mainDeck: repeat("Shipyard Skulker", 30),
        runeDeck: [...repeat("Body Rune", 6), ...repeat("Chaos Rune", 6)],
        battlefields: repeat("Void Gate", 3),
      },
    },
  };
}

/** The starters' definitions plus the opponent's cards. */
export function tutorialDefs(): CardDefinitionMap {
  const defs: Record<string, CardDefinition> = { ...starterDefinitionMap() };
  for (const name of OPPONENT_CARDS) {
    const card = findCatalogCard(name);
    if (!card) throw new Error(`Tutorial card missing from the catalog: ${name}`);
    const def = toCardDefinition(card);
    defs[def.id] = def;
  }
  return defs;
}

interface StepContext {
  readonly state: GameState;
  readonly defs: CardDefinitionMap;
}

export interface TutorialStep {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  /** The zones the step points at, most specific first; the first one on screen wins. */
  readonly zones: readonly string[];
  /** A viewer intent the step lets through (decisions and passes always pass, see `permitted`). */
  readonly allows: (intent: IntentInput, ctx: StepContext) => boolean;
  /**
   * The step is over: `intent` is the entry just applied (null when only the
   * state is checked) and `state` the state after it.
   */
  readonly done: (intent: Intent | null, ctx: StepContext) => boolean;
}

const nameOf = (ctx: StepContext, cardId: string): string | undefined => {
  const card = ctx.state.cards[cardId as CardInstanceId];
  return card ? ctx.defs[card.defId]?.name : undefined;
};

const battlefieldNamed = (ctx: StepContext, id: string, name: string) =>
  ctx.state.battlefields.some((field) => field.card === id && nameOf(ctx, field.card) === name);

const viewerIntent = (intent: Intent | null, type: Intent["type"]) =>
  intent !== null && intent.seat === TUTORIAL_VIEWER && intent.type === type;

const inMain = (state: GameState, turn: number) =>
  state.turn.number === turn &&
  state.turn.turnPlayer === TUTORIAL_VIEWER &&
  state.turn.phase === "main" &&
  state.chain.items.length === 0 &&
  state.showdown === null &&
  state.status.kind === "playing";

const nothing = () => false;

const playToBase = (name: string) => (intent: IntentInput, ctx: StepContext) =>
  intent.type === "playCard" &&
  nameOf(ctx, intent.cardId) === name &&
  (intent.location === undefined || intent.location.kind === "base");

const ZONE = {
  mulligan: ['[data-testid="mulligan"] [aria-label="Opening hand"]', '[data-testid="mulligan"]'],
  ready: ['[data-testid="ready-to-start"] h2', '[data-testid="ready-to-start"]'],
  runes: ['[data-area="you"] section[aria-label$=": Runes"]', '[data-area="you"]'],
  hand: ['[data-area="hand"]'],
  endTurn: ['[data-testid="main-action-band"]', '[data-area="turn-actions"]'],
  opponent: ['[data-area="opponent"]'],
  battlefields: ['[data-area="battlefields"]'],
  chain: [
    '[data-testid="main-action-band"]',
    'section[aria-label="Chain"]',
    '[data-testid="chain-dock"]',
  ],
  score: ['[data-testid="score-track-you"]'],
} as const;

/** The script, in order. Player-facing text uses the game's own words. */
export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  {
    id: "keep",
    title: "Keep your opening hand",
    body: "You start with 4 cards. Before the first turn you may send up to 2 back: this hand is good, so keep it.",
    zones: ZONE.mulligan,
    allows: (intent) => intent.type === "mulligan" && intent.cardIds.length === 0,
    done: (intent) => viewerIntent(intent, "mulligan"),
  },
  {
    id: "start",
    title: "Start the match",
    body: "You go first. Start the match to begin turn 1.",
    zones: ZONE.ready,
    allows: (intent) => intent.type === "startGame",
    done: (intent) => viewerIntent(intent, "startGame"),
  },
  {
    id: "energy",
    title: "Exhaust a Rune for Energy",
    body: "Each turn you Channel 2 Runes from your Rune Deck. Exhaust one of them to add 1 Energy to your pool.",
    zones: ZONE.runes,
    allows: (intent) => intent.type === "activateRune" && intent.ability === "exhaust",
    done: (intent) => viewerIntent(intent, "activateRune"),
  },
  {
    id: "play",
    title: "Play a unit to your Base",
    body: "Daring Poro costs 2 Energy: the 1 in your pool and your other ready Rune pay it. Play it from your hand: units enter your Base.",
    zones: ZONE.hand,
    allows: playToBase("Daring Poro"),
    done: (intent) => viewerIntent(intent, "playCard"),
  },
  {
    id: "end",
    title: "End your turn",
    body: "Your unit is in your Base. Units can't move the turn they arrive, so end your turn.",
    zones: ZONE.endTurn,
    allows: (intent) => intent.type === "endTurn",
    done: (intent) => viewerIntent(intent, "endTurn"),
  },
  {
    id: "wait",
    title: "Opponent's turn",
    body: "The opponent channels, draws and plays a unit to their Base. Your turn comes next.",
    zones: ZONE.opponent,
    allows: nothing,
    done: (_, { state }) => inMain(state, 3),
  },
  {
    id: "move",
    title: "Move to a Battlefield",
    body: "Drag your Daring Poro, or select it, to Windswept Hillock. Nobody is there: you take it in a Showdown.",
    zones: ZONE.battlefields,
    allows: (intent, ctx) =>
      intent.type === "standardMove" &&
      intent.destination.kind === "battlefield" &&
      battlefieldNamed(ctx, intent.destination.id, "Windswept Hillock"),
    done: (intent) => viewerIntent(intent, "standardMove"),
  },
  {
    id: "conquer",
    title: "Pass Focus to Conquer",
    body: "A Showdown opened and you have Focus. Pass: when both players pass, you Conquer the Battlefield and score 1 point.",
    zones: ZONE.chain,
    allows: (intent) => intent.type === "passFocus",
    done: (_, { state }) => state.showdown === null && state.players.p1.points >= 1,
  },
  {
    id: "play2",
    title: "Play another unit",
    body: "You Conquered: +1 point. Play your other Daring Poro to your Base for the next turn.",
    zones: ZONE.hand,
    allows: playToBase("Daring Poro"),
    done: (intent) => viewerIntent(intent, "playCard"),
  },
  {
    id: "end2",
    title: "End your turn",
    body: "Your new unit waits in your Base. End the turn.",
    zones: ZONE.endTurn,
    allows: (intent) => intent.type === "endTurn",
    done: (intent) => viewerIntent(intent, "endTurn"),
  },
  {
    id: "wait2",
    title: "Opponent's turn",
    body: "The opponent moves to their own Battlefield to take it.",
    zones: ZONE.opponent,
    allows: nothing,
    done: (_, { state }) =>
      state.turn.number >= 4 &&
      state.turn.turnPlayer === TUTORIAL_OPPONENT &&
      state.showdown !== null &&
      state.showdown.focus === TUTORIAL_VIEWER,
  },
  {
    id: "pass",
    title: "Pass Focus",
    body: "The opponent opened a Showdown and passed Focus to you. You have no answer in hand, so pass.",
    zones: ZONE.chain,
    allows: (intent) => intent.type === "passFocus",
    done: (intent) => viewerIntent(intent, "passFocus"),
  },
  {
    id: "wait3",
    title: "Opponent's turn",
    body: "The opponent Conquers Void Gate and ends the turn.",
    zones: ZONE.opponent,
    allows: nothing,
    done: (_, { state }) => inMain(state, 5),
  },
  {
    id: "attack",
    title: "Attack Void Gate",
    body: "You Hold Windswept Hillock: +1 point at the start of your turn. Now move the unit in your Base to Void Gate, where the opponent's Shipyard Skulker waits.",
    zones: ZONE.battlefields,
    allows: (intent, ctx) =>
      intent.type === "standardMove" &&
      intent.destination.kind === "battlefield" &&
      battlefieldNamed(ctx, intent.destination.id, "Void Gate"),
    done: (intent) => viewerIntent(intent, "standardMove"),
  },
  {
    id: "react",
    title: "Play Back to Back",
    body: "Combat: attacking, your Daring Poro has 3 Might (Assault), the same as the Skulker. You have Focus: play Back to Back to give two of your units +2 Might.",
    zones: ZONE.hand,
    allows: (intent, ctx) =>
      intent.type === "playCard" && nameOf(ctx, intent.cardId) === "Back to Back",
    done: (intent) => viewerIntent(intent, "playCard"),
  },
  {
    id: "resolve",
    title: "Pass Priority to resolve the Chain",
    body: "Back to Back is on the Chain. Pass Priority: when both players pass, the top item resolves.",
    zones: ZONE.chain,
    allows: (intent) => intent.type === "passPriority",
    done: (_, { state }) => state.chain.items.length === 0,
  },
  {
    id: "combat",
    title: "Pass Focus to fight",
    body: "Your Poro now has more Might than the Skulker. Pass Focus: when both pass, combat deals damage and you Conquer.",
    zones: ZONE.chain,
    allows: (intent) => intent.type === "passFocus",
    done: (_, { state }) => state.showdown === null,
  },
  {
    id: "end3",
    title: "Score and end your turn",
    body: "You won the combat and Conquered Void Gate: +1 point. The first player to 8 points wins. End your turn to finish.",
    zones: ZONE.score,
    allows: (intent) => intent.type === "endTurn",
    done: (intent) => viewerIntent(intent, "endTurn"),
  },
];

export const TUTORIAL_TOTAL = TUTORIAL_STEPS.length;

/** The step index after the script is over: the completion card. */
export const TUTORIAL_COMPLETE = TUTORIAL_TOTAL;

/** Advance from `index` while the current step is done in `state` (with `intent`, once). */
export function advanceTutorial(
  index: number,
  intent: Intent | null,
  state: GameState,
  defs: CardDefinitionMap,
): number {
  const ctx = { state, defs };
  let next = index;
  let entry = intent;
  while (next < TUTORIAL_TOTAL && TUTORIAL_STEPS[next]!.done(entry, ctx)) {
    next += 1;
    // Só o primeiro passo consome o intent; os seguintes olham só o estado.
    entry = null;
  }
  return next;
}

/**
 * Which step the player is on after `log` (every applied entry from the
 * start), replaying it from the initial state.
 */
export function tutorialStepOf(
  initial: GameState,
  log: readonly LogEntry[],
  defs: CardDefinitionMap,
): number {
  let state = initial;
  let index = advanceTutorial(0, null, state, defs);
  for (const entry of log) {
    const intent = entry.intent as Intent;
    state = applyIntent(state, intent, defs, DEFAULT_RULES).state;
    index = advanceTutorial(index, intent, state, defs);
  }
  return index;
}

/** A viewer intent the step lets through. Pending decisions always do: they finish an action. */
export function tutorialPermits(
  index: number,
  intent: IntentInput,
  state: GameState,
  defs: CardDefinitionMap,
): boolean {
  if (intent.type === "decide") return true;
  const step = TUTORIAL_STEPS[index];
  if (!step) return false;
  return step.allows(intent, { state, defs });
}

export const TUTORIAL_RESTRICTED_MESSAGE = "In this tutorial, follow the current step.";

export interface TutorialController extends MatchController {
  /** The current step, from 0; `TUTORIAL_COMPLETE` once the script is over. */
  getStep(): number;
}

/**
 * The tutorial's door into the match: the viewer only sees and sends the
 * intents of the current step; undo and redo are off (the script only moves
 * forward). Everything else is the wrapped controller.
 */
export function createTutorialController(base: MatchController): TutorialController {
  const { defs, viewer } = base;
  // Cache incremental: o log só cresce (sem undo), então cada mudança aplica só as entradas novas.
  let cursor = { length: 0, state: initialState(base), index: 0 };
  cursor.index = advanceTutorial(0, null, cursor.state, defs);

  const step = (): number => {
    const log = base.getLog();
    if (log.length < cursor.length) {
      cursor = { length: 0, state: initialState(base), index: 0 };
      cursor.index = advanceTutorial(0, null, cursor.state, defs);
    }
    let { state, index } = cursor;
    for (let i = cursor.length; i < log.length; i++) {
      const entry = log[i]!;
      const intent = entry.intent as Intent;
      state = applyIntent(state, intent, defs, base.rules).state;
      index = advanceTutorial(index, intent, state, defs);
    }
    cursor = { length: log.length, state, index };
    return index;
  };

  const restricted = (intent: IntentInput): DispatchResult | null => {
    if (intent.seat !== viewer) return null;
    if (tutorialPermits(step(), intent, base.getState(), defs)) return null;
    return { ok: false, error: { code: "restricted", message: TUTORIAL_RESTRICTED_MESSAGE } };
  };

  return {
    ...base,
    getStep: step,
    legalIntents(seat) {
      const legal = base.legalIntents(seat);
      if (seat !== viewer) return legal;
      const index = step();
      const state = base.getState();
      return legal.filter((intent) => tutorialPermits(index, intent, state, defs));
    },
    check: (intent) => restricted(intent) ?? base.check(intent),
    dispatch: (intent) => restricted(intent) ?? base.dispatch(intent),
    undo: () => false,
    redo: () => false,
    canUndo: () => false,
    canRedo: () => false,
    goToStep: () => false,
  };
}

/** The state the log starts from: the config's fresh game (the tutorial has no prefix). */
function initialState(base: MatchController): GameState {
  if (!base.config) throw new Error("The tutorial needs the match config.");
  return createGame(base.config, base.defs, base.rules);
}

/**
 * The scripted opponent (p2): keeps its hand, passes whenever it may, plays a
 * unit on turn 2, takes its own Battlefield on turn 4 and otherwise ends the
 * turn. Deterministic: the tutorial plays the same match every time.
 */
export function tutorialOpponentChoice(input: BotInput): IntentInput {
  const { view, seat } = input;
  const legal = input.legal.filter((intent) => intent.type !== "concede");
  if (view.turn.phase === "mulligan") return { type: "mulligan", seat, cardIds: [] };
  const pick = (test: (intent: IntentInput) => boolean) => legal.find(test);
  const chosen =
    pick((intent) => intent.type === "decide") ??
    pick((intent) => intent.type === "passPriority" || intent.type === "passFocus") ??
    (view.turn.number === 2
      ? pick((intent) => intent.type === "playCard" && intent.location?.kind === "base")
      : undefined) ??
    (view.turn.number === 4
      ? pick(
          (intent) =>
            intent.type === "standardMove" &&
            intent.destination.kind === "battlefield" &&
            view.battlefields.find(
              (field) =>
                intent.destination.kind === "battlefield" && field.card === intent.destination.id,
            )?.owner === seat,
        )
      : undefined) ??
    pick((intent) => intent.type === "endTurn") ??
    legal[0];
  if (!chosen) throw new Error("The tutorial opponent has nothing to do.");
  return chosen;
}

export function createTutorialOpponent(): BotRunnerLike {
  return {
    choose: (input) => Promise.resolve(tutorialOpponentChoice(input)),
    cancel: () => {},
  };
}
