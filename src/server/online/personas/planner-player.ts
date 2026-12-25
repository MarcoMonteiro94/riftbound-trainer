/**
 * Jogador das personas (#1318): o planejador de turno (#1329) com os pesos da
 * versão atual da persona, a heurística do estilo como base e o erro da
 * habilidade/prática. Um `PersonaBrain` é criado por assento e partida (o
 * planejador guarda o plano entre as jogadas).
 *
 * A persona só conhece a própria projeção (`BotInput`) e o próprio deck. O
 * pool do oponente sai da Legend dele, que é pública: a lista de torneio
 * daquela Legend ou, sem uma, a união das listas de torneio. Nada de zona
 * oculta nem de deck real do oponente.
 *
 * O orçamento é de jogadas simuladas, não de relógio: quem não pode travar o
 * event loop consome o gerador `search` em fatias (`search-queue.ts`).
 *
 * Puro: sem React, DB, rede ou relógio; toda aleatoriedade vem do `input.rng`
 * ou de um hash determinístico.
 */

import {
  createHeuristicBot,
  createTurnPlanner,
  heuristicBot,
  PLANNER_STRENGTH,
  TURN_PLANNER_BUDGETS,
  type Bot,
  type BotInput,
  type DeterminizePool,
  type SeatPool,
  type TurnPlannerFallback,
  type TurnPlannerPause,
} from "@/lib/sim/ai";
import {
  findTournamentDeck,
  getCardCatalog,
  hasRulesScript,
  toCardDefinition,
  TOURNAMENT_DECKS,
  tournamentDeckConfig,
  tournamentDeckDefinitions,
  type TournamentDeck,
} from "@/lib/sim/cards";
import type { CardDefinition, CardDefinitionMap, DeckConfig, IntentInput } from "@/lib/sim/engine";
import type { Persona } from "./catalog";
import { scatteredDraw } from "./hash";
import { measuredOnDeck } from "./strength";
import { MAX_PERSONA_NOISE, PRACTICE_GAMES, personaErrorRate } from "./practice";
import { baselineWeights, plannerWeightsOf, type PersonaWeights } from "./style";

/** Jogadas simuladas por decisão (o orçamento `small` da arena). */
export const PERSONA_PLANNER_BUDGET: number = TURN_PLANNER_BUDGETS.small;

/** O que muda na persona de uma partida para a outra; fica no assento da sala. */
export interface PersonaMatchProfile {
  /** Versão lida no começo da partida (0 = catálogo). */
  readonly version: number;
  readonly weights: PersonaWeights;
  /** Chance (0..1) de errar cada jogada: habilidade + prática com o deck. */
  readonly errorRate: number;
}

/** Perfil do catálogo (versão 0), com o deck do catálogo já treinado. */
export function catalogProfile(
  persona: Persona,
  practiceGames = PRACTICE_GAMES,
): PersonaMatchProfile {
  return {
    version: 0,
    weights: baselineWeights(persona.styleId),
    errorRate: personaErrorRate(persona, practiceGames),
  };
}

export interface PersonaSeatContext {
  readonly matchId: string;
  readonly profile: PersonaMatchProfile;
  /** Deck que a persona joga nesta partida; padrão: o do catálogo. */
  readonly ownDeck?: DeckConfig;
  readonly budget?: number;
  /** #1501: o outro assento é de uma pessoa: sem erro proposital. */
  readonly againstPerson?: boolean;
  /** Relógio monotônico do host, para o teto de tempo por decisão (#1501). */
  readonly now?: () => number;
  readonly timeLimitMs?: number;
  /** Prazo da fila para uma decisão deste assento: o teto fica abaixo dele (#1499). */
  readonly searchDeadlineMs?: number;
  /** Avisado quando o teto de tempo cortou a busca de uma decisão (#1499). */
  readonly onTimeLimit?: (cut: SearchCut) => void;
  /** Avisado quando a busca desistiu e a heurística jogou (#1521). */
  readonly onFallback?: (fallback: SearchFallback) => void;
}

/** Uma decisão que o planejador entregou à heurística. */
export interface SearchFallback extends TurnPlannerFallback {
  readonly seq: number;
}

/** Uma decisão cortada pelo teto de tempo. */
export interface SearchCut {
  readonly seq: number;
  /** Quanto a busca durou no relógio do host. */
  readonly ms: number;
  readonly simulatedPlays: number;
}

/** A persona num assento durante uma partida. */
export interface PersonaBrain {
  /** A decisão busca (planejador): cara o bastante para o limite do servidor. */
  readonly heavy?: boolean;
  /** Uma decisão: um `yield` por jogada simulada (ponto de pausa do host). */
  search(input: BotInput): Generator<TurnPlannerPause | undefined, IntentInput, void>;
}

/**
 * Jogador plugável das personas (#1317/#1329): `choose` é a decisão de um
 * passo; `open` abre a sessão de um assento com plano reaproveitado e busca
 * fatiável. Quem não implementa `open` joga por `choose`.
 */
export interface PersonaPlayer {
  readonly name: string;
  choose(input: BotInput, persona: Persona): IntentInput;
  open?(persona: Persona, context: PersonaSeatContext): PersonaBrain;
}

export function openPersonaBrain(
  player: PersonaPlayer,
  persona: Persona,
  context: PersonaSeatContext,
): PersonaBrain {
  if (player.open !== undefined) return player.open(persona, context);
  return {
    *search(input) {
      return player.choose(input, persona);
    },
  };
}

function seatPoolOf(config: DeckConfig): SeatPool {
  return {
    mainDeck: [config.champion, ...config.mainDeck],
    runeDeck: [...config.runeDeck],
  };
}

function catalogDeckConfig(persona: Persona): DeckConfig {
  const deck = findTournamentDeck(persona.tournamentDeckId);
  if (deck === undefined) {
    throw new Error(`Persona ${persona.id} points to unknown deck ${persona.tournamentDeckId}`);
  }
  return tournamentDeckConfig(deck);
}

const definitionsByDeck = new Map<string, CardDefinitionMap>();

function definitionsOf(deck: TournamentDeck): CardDefinitionMap {
  let defs = definitionsByDeck.get(deck.id);
  if (defs === undefined) {
    defs = tournamentDeckDefinitions(deck);
    definitionsByDeck.set(deck.id, defs);
  }
  return defs;
}

const hiddenByIdentity = new Map<string, readonly CardDefinition[]>();

/**
 * As cartas com Hidden (e efeito implementado) que as cores da Legend permitem: o que pode
 * estar numa Facedown quando o palpite não tem nenhuma (#1521).
 */
function hiddenCardsFor(legend: CardDefinition | undefined): readonly CardDefinition[] {
  if (legend === undefined) return [];
  const identity = [...legend.domains].sort().join();
  let cards = hiddenByIdentity.get(identity);
  if (cards === undefined) {
    cards = getCardCatalog()
      .filter((card) => ["unit", "gear", "spell"].includes(card.type) && hasRulesScript(card.name))
      .filter((card) => card.domains.every((domain) => legend.domains.includes(domain)))
      .map((card) => toCardDefinition(card))
      .filter((def) => def.keywords?.some((keyword) => keyword.id === "hidden"));
    hiddenByIdentity.set(identity, cards);
  }
  return cards;
}

interface PoolGuess {
  readonly pool: SeatPool;
  readonly decks: readonly TournamentDeck[];
}

/**
 * Cartas que o oponente pode ter, sabendo só a Legend (pública). Uma lista de
 * torneio daquela Legend; sem uma, todas as listas (o pool pode sobrar).
 */
export function opponentPoolGuess(legendDefId: string | undefined): PoolGuess {
  const same = TOURNAMENT_DECKS.filter((deck) => tournamentDeckConfig(deck).legend === legendDefId);
  const decks = same.length > 0 ? same.slice(0, 1) : [...TOURNAMENT_DECKS];
  const pools = decks.map((deck) => seatPoolOf(tournamentDeckConfig(deck)));
  return {
    decks,
    pool: {
      mainDeck: pools.flatMap((pool) => pool.mainDeck),
      runeDeck: pools.flatMap((pool) => pool.runeDeck),
    },
  };
}

/** Sorteio do erro de uma jogada: determinístico por persona + partida + seq. */
export function personaSlips(
  personaId: string,
  matchId: string,
  seat: string,
  seq: number,
  errorRate: number,
): boolean {
  return scatteredDraw(`error:${personaId}:${matchId}`, `${seat}:${seq}`) < errorRate;
}

function errorStrikes(persona: Persona, context: PersonaSeatContext, input: BotInput): boolean {
  if (context.againstPerson || context.profile.errorRate <= 0) return false;
  if (input.legal.filter((intent) => intent.type !== "concede").length < 2) return false;
  return personaSlips(
    persona.id,
    context.matchId,
    input.seat,
    input.view.seq,
    context.profile.errorRate,
  );
}

/**
 * #1501: a heurística sem ruído de quem enfrenta uma pessoa, a mesma que a tabela de força
 * mede: os pesos do estilo no deck medido, os pesos padrão em outro deck.
 */
export function createStrongBot(persona: Persona, ownDeck?: DeckConfig): Bot {
  const deckId =
    ownDeck === undefined
      ? persona.tournamentDeckId
      : TOURNAMENT_DECKS.find((deck) => tournamentDeckConfig(deck).legend === ownDeck.legend)?.id;
  return deckId !== undefined && measuredOnDeck(persona.id, deckId)
    ? createHeuristicBot(persona.style, { name: `persona:${persona.id}` })
    : heuristicBot;
}

/** Sessão do planejador para um assento: pesos da versão e erro do perfil. */
export function createPlannerBrain(persona: Persona, context: PersonaSeatContext): PersonaBrain {
  const base = context.againstPerson
    ? createStrongBot(persona, context.ownDeck)
    : createHeuristicBot(persona.style, { name: `persona:${persona.id}` });
  const slip = createHeuristicBot(persona.style, {
    noise: MAX_PERSONA_NOISE,
    name: `persona:${persona.id}:slip`,
  });
  const own = context.ownDeck ?? catalogDeckConfig(persona);
  const defs: Record<string, CardDefinition> = {};
  let planner: ReturnType<typeof createTurnPlanner> | null = null;

  const plannerFor = (input: BotInput): ReturnType<typeof createTurnPlanner> => {
    for (const [id, def] of Object.entries(input.defs)) defs[id] ??= def;
    if (planner !== null) return planner;
    const opponentSeat = input.seat === "p1" ? "p2" : "p1";
    const legendId = input.view.players[opponentSeat].legendZone[0];
    const legend = legendId === undefined ? undefined : input.view.cards[legendId]?.defId;
    const guess = opponentPoolGuess(legend);
    const ownDeck = TOURNAMENT_DECKS.find(
      (deck) => tournamentDeckConfig(deck).legend === own.legend,
    );
    for (const deck of ownDeck === undefined ? guess.decks : [...guess.decks, ownDeck]) {
      for (const [id, def] of Object.entries(definitionsOf(deck))) defs[id] ??= def;
    }
    const hidden = hiddenCardsFor(legend === undefined ? undefined : defs[legend]);
    for (const def of hidden) defs[def.id] ??= def;
    const mine = seatPoolOf(own);
    const theirs: SeatPool = { ...guess.pool, hidden: hidden.map((def) => def.id) };
    const pool: DeterminizePool =
      input.seat === "p1" ? { p1: mine, p2: theirs } : { p1: theirs, p2: mine };
    planner = createTurnPlanner({
      pool,
      defs,
      budget: context.budget ?? PERSONA_PLANNER_BUDGET,
      // #1499: contra uma pessoa vale a força medida; as mesas de personas não mudam.
      ...(context.againstPerson ? PLANNER_STRENGTH : {}),
      weights: plannerWeightsOf(context.profile.weights),
      heuristic: base,
      name: `persona:${persona.id}`,
      // No servidor a busca roda em fatias curtas (`search-queue.ts`).
      pauseInLegal: true,
      ...(context.now === undefined ? {} : { now: context.now }),
      ...(context.timeLimitMs === undefined ? {} : { timeLimitMs: context.timeLimitMs }),
    });
    return planner;
  };

  return {
    heavy: true,
    *search(input) {
      // O erro pula a busca: a persona joga "no impulso" (heurística com ruído).
      // O plano guardado cai sozinho quando o estado deixar de bater com ele.
      if (errorStrikes(persona, context, input)) return slip.choose(input);
      const session = plannerFor(input);
      const startedAt = context.now?.() ?? 0;
      const decision = yield* session.search(input);
      if (decision.timeLimitHit) {
        context.onTimeLimit?.({
          seq: input.view.seq,
          ms: Math.round((context.now?.() ?? 0) - startedAt),
          simulatedPlays: decision.simulatedPlays,
        });
      }
      if (decision.fallback !== undefined) {
        context.onFallback?.({ seq: input.view.seq, ...decision.fallback });
      }
      return decision.intent;
    },
  };
}

/** Consome o gerador inteiro (modo rápido e decisões avulsas). */
export function drainSearch<T>(search: Generator<unknown, T, void>): T {
  let next = search.next();
  while (!next.done) next = search.next();
  return next.value;
}

/** O jogador padrão das personas. */
export const plannerPersonaPlayer: PersonaPlayer = Object.freeze({
  name: "planner",
  choose(input: BotInput, persona: Persona): IntentInput {
    const brain = createPlannerBrain(persona, {
      matchId: "match",
      profile: catalogProfile(persona),
    });
    return drainSearch(brain.search(input));
  },
  open: createPlannerBrain,
});

/**
 * Jogadas simuladas por decisão contra uma pessoa (#1501). Com 480 os turnos de muitas opções,
 * como os de fim de jogo, deixam de ser cortados pelo orçamento (#1499).
 */
export const PERSONA_PEOPLE_BUDGET: number = TURN_PLANNER_BUDGETS.large;
/**
 * Teto de tempo por decisão contra uma pessoa: vencido, vale o melhor visto (#1500). É um
 * freio, não o ritmo: cobre um turno cheio numa CPU 2,6 vezes mais lenta (#1499).
 */
export const PERSONA_PEOPLE_TIME_LIMIT_MS = 8_000;

/** O teto deixa um terço do prazo para a espera na fila (relógio de ação curto). */
function peopleTimeLimitMs(deadlineMs: number | undefined): number {
  return deadlineMs === undefined
    ? PERSONA_PEOPLE_TIME_LIMIT_MS
    : Math.min(PERSONA_PEOPLE_TIME_LIMIT_MS, Math.floor((deadlineMs * 2) / 3));
}

/**
 * #1501: o planejador contra pessoas, com mais orçamento e teto de tempo; nas mesas de
 * personas joga `tables`, como hoje.
 */
export function serverPlannerPlayer(options: {
  readonly tables: PersonaPlayer;
  readonly budget?: number;
}): PersonaPlayer {
  const { tables, budget = PERSONA_PEOPLE_BUDGET } = options;
  return Object.freeze({
    name: `planner-vs-people:${tables.name}`,
    choose: (input: BotInput, persona: Persona) => tables.choose(input, persona),
    open: (persona: Persona, context: PersonaSeatContext): PersonaBrain =>
      context.againstPerson
        ? createPlannerBrain(persona, {
            ...context,
            budget,
            timeLimitMs: peopleTimeLimitMs(context.searchDeadlineMs),
          })
        : openPersonaBrain(tables, persona, context),
  });
}
