/**
 * Bot v2: Information Set MCTS (single observer) sobre determinizações (#129).
 *
 * A cada iteração o bot sorteia um estado completo coerente com a sua projeção
 * (`determinize`, #127), desce a árvore pelos intents legais, expande um nó,
 * joga o resto com o `rolloutBot` e propaga o resultado. Ele nunca vê o estado
 * real: só `input.view`, `input.legal` e o `pool` das cartas que pode haver
 * nas zonas ocultas (do próprio deck exato; do oponente, a lista conhecida ou
 * o meta).
 *
 * ## A árvore
 *
 * Um nó é um information set do bot: a sequência dos intents que **o bot**
 * escolheu desde a raiz. Os intents do oponente não viram nós: são amostrados
 * na determinização (o `rolloutBot` joga o assento dele, com a projeção dele).
 * Como cada determinização oferece intents ligeiramente diferentes (a mesma
 * sequência do bot leva a estados diferentes), a seleção usa UCB1 com a
 * contagem de disponibilidade (`avail`) no lugar das visitas do pai
 * (Cowling, Powley e Whitehouse, 2012).
 *
 * ## Orçamento e avaliação
 *
 * O orçamento é `iterations`: o engine não lê o relógio, então a camada de
 * cima converte tempo em iterações. Cada iteração simula, depois do intent da
 * raiz, no máximo `rolloutDepth` intents (descida, expansão e rollout). Sem
 * vitória até lá, `evaluate` pontua o assento do bot em [0, 1] por pontos,
 * battlefields controlados e Might no board. Uma vitória vale 1, uma derrota 0.
 * A busca usa o caminho rápido de `legalIntents`/`applyIntent` (`trusted`, #126):
 * os intents vêm do próprio engine e a semântica é a mesma do caminho normal.
 *
 * ## Limites
 *
 * - Uma decisão pendente na raiz não avança no estado sorteado (a projeção
 *   esvazia o `resume`, ver `determinize`): nesse nó o bot decide pela
 *   heurística do v1 (`heuristicBot`), sem busca. Decisões que nascem dentro
 *   da simulação têm `resume` e entram na árvore normalmente.
 * - Intents da raiz que citam ids ocultos reais do bot (um `look` do próprio
 *   Main Deck) não valem no estado sorteado e ficam sem visitas; se nenhum
 *   intent da raiz for simulável, o bot cai na heurística.
 * - Só um intent legal além de `concede`: devolve-o sem buscar.
 * - O bot nunca devolve `concede` se houver outro intent legal.
 *
 * Determinista: toda aleatoriedade vem de `input.rng`; mesma entrada, mesma
 * escolha. `choose` não muta `input`.
 */

import {
  applyIntent,
  getMight,
  InternalEngineError,
  isIllegalIntentError,
  legalIntents,
  nextUint32,
  opponentOf,
  SEATS,
  type CardDefinitionMap,
  type EngineRules,
  type GameState,
  type IntentInput,
  type RngState,
  type Seat,
} from "@/lib/sim/engine";
import { botInput, botRng, type Bot, type BotInput } from "./bot";
import { determinize, DeterminizeError, type DeterminizePool } from "./determinize";
import { heuristicBot } from "./heuristic";
import { randomBot } from "./random-bot";

export interface MctsBotOptions {
  /** Iterações por decisão (o orçamento); pelo menos 1. */
  readonly iterations: number;
  /**
   * Os cartões que podem estar nas zonas ocultas de cada assento: o deck exato
   * do bot e o que ele sabe ou supõe do oponente (`poolFromConfig`).
   */
  readonly pool: DeterminizePool;
  /** Definições de toda carta do `pool` e das visíveis (o `input.defs` só tem as visíveis). */
  readonly defs: CardDefinitionMap;
  /** Joga os dois assentos depois da expansão. Padrão: `randomBot`. */
  readonly rolloutBot?: Bot;
  /**
   * O horizonte: quantos intents cada iteração simula depois do primeiro (descida
   * pela árvore, expansão e rollout, de qualquer assento). Padrão: 12.
   */
  readonly rolloutDepth?: number;
  /** Constante de exploração do UCB1, com recompensas em [0, 1]. Padrão: 0.7. */
  readonly exploration?: number;
  /**
   * Teto de tempo em ms para a busca inteira da decisão; exige `now`. Quando
   * definido, a busca para de iniciar iterações (e de dar passos de rollout)
   * depois do teto, usando o que já visitou. O engine não lê relógio: quem
   * passa `now` é o host (worker/arena). Sem `timeLimitMs`, a busca é determinista
   * e para em `iterations`.
   */
  readonly timeLimitMs?: number;
  /** Relógio injetado pelo host, em ms monotônicos; só usado com `timeLimitMs`. */
  readonly now?: () => number;
  /**
   * Conservador (#602): o primeiro intent oferecido (a escolha do heurístico
   * base) só é trocado por outro candidato com vantagem clara na média
   * (`overrideMargin`) e pelo menos `minVisits` visitas. Com orçamento curto em
   * decks reais, evita que ruído de poucas simulações piore a jogada.
   */
  readonly conservative?: boolean;
  readonly overrideMargin?: number;
  readonly minVisits?: number;
  readonly name?: string;
}

export const DEFAULT_ROLLOUT_DEPTH = 12;
export const DEFAULT_EXPLORATION = 0.7;

/** Teto de intents por iteração (descida + rollout): protege contra laços sem fim. */
const MAX_SIM_STEPS = 600;

interface Node {
  visits: number;
  /** Soma das recompensas do assento do bot. */
  total: number;
  /** Quantas vezes este nó esteve disponível a quem o escolheu (visitas do pai com ele legal). */
  avail: number;
  readonly children: Map<string, Node>;
}

const makeNode = (): Node => ({ visits: 0, total: 0, avail: 0, children: new Map() });

/** Chave estável de um intent (ordem das propriedades não importa). */
function intentKey(intent: IntentInput): string {
  const sorted = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(sorted);
    if (value === null || typeof value !== "object") return value;
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, item]) => [key, sorted(item)]),
    );
  };
  return JSON.stringify(sorted(intent));
}

/** Avalia `state` para `seat` em [0, 1] (vitória 1, derrota 0). */
export function evaluate(
  state: GameState,
  seat: Seat,
  defs: CardDefinitionMap,
  rules: EngineRules,
): number {
  if (state.status.kind === "finished") return state.status.winner === seat ? 1 : 0;
  const foe = opponentOf(seat);
  const might = (owner: Seat): number => {
    let total = 0;
    const count = (ids: readonly string[], weight: number) => {
      for (const id of ids) {
        const card = state.cards[id as keyof typeof state.cards];
        if (card?.controller !== owner) continue;
        const def = defs[card.defId];
        if (def?.type !== "unit" && def?.unitGear !== true) continue;
        total += weight * Math.max(0, getMight(state, defs, card.id, rules.effectProviders));
      }
    };
    for (const field of state.battlefields) count(field.units, 1);
    count(state.players[owner].base, 0.5);
    return total;
  };
  const held = (owner: Seat) => state.battlefields.filter((f) => f.controller === owner).length;
  const goal = Math.max(1, state.victoryScore);
  const cards = state.players[seat].hand.length - state.players[foe].hand.length;
  const margin =
    (state.players[seat].points - state.players[foe].points) / goal +
    0.15 * (held(seat) - held(foe)) +
    0.04 * (might(seat) - might(foe)) +
    0.01 * Math.max(-6, Math.min(6, cards));
  // Logística: 0.5 sem vantagem, perto de 0 e 1 só com folga clara.
  return 1 / (1 + Math.exp(-3 * margin));
}

function ucb(child: Node, exploration: number): number {
  // Um nó criado numa iteração abortada (teto de tempo, erro da determinização)
  // ainda não tem visitas: continua sendo o primeiro a explorar.
  if (child.visits === 0) return Number.POSITIVE_INFINITY;
  return child.total / child.visits + exploration * Math.sqrt(Math.log(child.avail) / child.visits);
}

export function mctsBot(options: MctsBotOptions): Bot {
  if (!Number.isInteger(options.iterations) || options.iterations < 1) {
    throw new Error("mctsBot: iterations must be an integer >= 1");
  }
  if (options.timeLimitMs !== undefined) {
    if (!Number.isFinite(options.timeLimitMs) || options.timeLimitMs <= 0) {
      throw new Error("mctsBot: timeLimitMs must be a finite number > 0");
    }
    if (options.now === undefined) throw new Error("mctsBot: timeLimitMs needs a now clock");
  }
  const { iterations, pool, defs: catalog } = options;
  const timeLimitMs = options.timeLimitMs;
  const now = options.now;
  const rollout = options.rolloutBot ?? randomBot;
  const rolloutDepth = options.rolloutDepth ?? DEFAULT_ROLLOUT_DEPTH;
  const exploration = options.exploration ?? DEFAULT_EXPLORATION;
  const conservative = options.conservative === true;
  const overrideMargin = options.overrideMargin ?? 0.08;
  const minVisits = options.minVisits ?? 2;

  return {
    name: options.name ?? "mcts",
    choose(input) {
      const options = input.legal.filter((intent) => intent.type !== "concede");
      if (options.length === 0) {
        if (input.legal.length === 0) throw new Error("mctsBot: no legal intent to choose from");
        return input.legal[0]!;
      }
      if (options.length === 1) return options[0]!;
      // O resume da decisão pendente é privado e a projeção o esvazia.
      if (input.view.pendingDecision !== null) return heuristicBot.choose(input);
      // Um horizonte curto não chega ao resultado de trocar a mão inicial.
      if (
        options.some(
          (intent) =>
            intent.type === "mulligan" ||
            intent.type === "chooseBattlefield" ||
            intent.type === "chooseTurnOrder",
        )
      )
        return heuristicBot.choose(input);

      const rootKeys = new Map(options.map((intent) => [intentKey(intent), intent]));
      const root = makeNode();
      const deadRoot = new Set<string>();
      let rng = input.rng;
      const started = timeLimitMs === undefined ? 0 : now!();
      const expired = () =>
        timeLimitMs !== undefined && now !== undefined && now() - started >= timeLimitMs;
      for (let i = 0; i < iterations; i++) {
        // Sempre roda a primeira iteração; as seguintes param no teto de tempo.
        if (i > 0 && expired()) break;
        const drawn = nextUint32(rng);
        rng = drawn.rng;
        try {
          iterate(input, root, deadRoot, drawn.value, expired);
        } catch (error) {
          // Limites da determinização (ex.: habilidade oculta sem definição
          // no estado sorteado): descarta a iteração em vez de quebrar a
          // jogada real; o Nível conservador cai na escolha do heurístico.
          if (error instanceof DeterminizeError || error instanceof InternalEngineError) continue;
          throw error;
        }
      }

      let best: IntentInput | undefined;
      let bestVisits = -1;
      let bestMean = -1;
      for (const [key, intent] of rootKeys) {
        const child = root.children.get(key);
        if (!child || child.visits === 0) continue;
        const mean = child.total / child.visits;
        if (child.visits > bestVisits || (child.visits === bestVisits && mean > bestMean)) {
          best = intent;
          bestVisits = child.visits;
          bestMean = mean;
        }
      }
      if (conservative) {
        const prior = options[0]!;
        const priorChild = root.children.get(intentKey(prior));
        if (!best || priorChild === undefined || priorChild.visits === 0) return prior;
        const priorMean = priorChild.total / priorChild.visits;
        // Só troca a escolha do heurístico com vantagem clara e amostra mínima.
        let challenger: { intent: IntentInput; visits: number; mean: number } | undefined;
        for (const [key, intent] of rootKeys) {
          if (key === intentKey(prior)) continue;
          const child = root.children.get(key);
          if (!child || child.visits < minVisits) continue;
          const mean = child.total / child.visits;
          if (mean < priorMean + overrideMargin) continue;
          if (
            challenger === undefined ||
            child.visits > challenger.visits ||
            (child.visits === challenger.visits && mean > challenger.mean)
          ) {
            challenger = { intent, visits: child.visits, mean };
          }
        }
        return challenger?.intent ?? prior;
      }
      return best ?? heuristicBot.choose(input);
    },
  };

  /** Uma iteração: determinização, descida, expansão, rollout, retropropagação. */
  function iterate(
    input: BotInput,
    root: Node,
    deadRoot: Set<string>,
    seed: number,
    expired: () => boolean,
  ): void {
    const { seat } = input;
    const simRules = input.rules;
    let state: GameState;
    try {
      state = determinize(input.view, seat, catalog, pool, seedFrom(seed, 1));
    } catch (error) {
      if (error instanceof DeterminizeError) return;
      throw error;
    }
    const rolloutSeed = nextUint32(seedFrom(seed, 2)).value;

    const path: Node[] = [root];
    let node = root;
    let acting: Seat = seat;
    let expanded = false;
    // Intents simulados depois do da raiz (descida, expansão e rollout): o horizonte.
    let horizon = rolloutDepth;
    let steps = 0;

    // Intents do próprio engine (legais e canônicos): o caminho confiável (#126)
    // pula o parse Zod e o congelamento, sem mudar as regras nem o resultado.
    const apply = (intent: IntentInput): boolean => {
      try {
        state = applyIntent(state, intent, catalog, simRules, { trusted: true }).state;
        return true;
      } catch (error) {
        if (isIllegalIntentError(error)) return false;
        throw error;
      }
    };

    while (state.status.kind !== "finished" && steps < MAX_SIM_STEPS) {
      if (steps > 0 && expired()) break;
      if (steps > 0 && horizon <= 0) break;
      if (steps > 0) horizon--;
      // Na raiz o assento e os intents já vêm do host: poupa um `legalIntents` por iteração.
      const found =
        steps === 0
          ? { seat, legal: [...input.legal] }
          : actingSeatOf(state, acting, catalog, simRules);
      if (found === null) break;
      acting = found.seat;
      const legal = found.legal;
      steps++;

      if (acting === seat && !expanded) {
        const available = new Map<string, IntentInput>();
        for (const intent of legal) {
          if (intent.type === "concede") continue;
          const key = intentKey(intent);
          if (node === root && deadRoot.has(key)) continue;
          available.set(key, intent);
        }
        if (available.size === 0) break;
        for (const key of available.keys()) {
          const child = node.children.get(key);
          if (child) child.avail++;
        }
        const untried = [...available].filter(([key]) => !node.children.has(key));
        let key: string;
        if (untried.length > 0) {
          // Ordem determinista (a do host): com orçamento curto, o melhor
          // candidato do heurístico (o primeiro) é sempre avaliado primeiro.
          key = untried[0]![0];
        } else {
          let top = Number.NEGATIVE_INFINITY;
          key = "";
          for (const k of available.keys()) {
            const score = ucb(node.children.get(k)!, exploration);
            if (score > top) {
              top = score;
              key = k;
            }
          }
        }
        // Um intent da raiz que o estado sorteado recusa (ids ocultos reais do bot) sai da busca.
        if (!apply(available.get(key)!)) {
          if (node === root) deadRoot.add(key);
          return;
        }
        let child = node.children.get(key);
        if (!child) {
          child = makeNode();
          child.avail = 1;
          node.children.set(key, child);
          expanded = true;
        }
        node = child;
        path.push(node);
        continue;
      }

      // Oponente (ou o bot já no rollout): o rolloutBot joga com a projeção do assento.
      const seatInput = botInput(state, acting, catalog, {
        rng: botRng(rolloutSeed, acting, state.seq),
        rules: simRules,
        legal,
      });
      let intent: IntentInput;
      try {
        intent = rollout.choose(seatInput);
      } catch {
        break;
      }
      if (intent.type === "concede" || intent.seat !== acting || !apply(intent)) break;
    }

    const reward = evaluate(state, seat, catalog, simRules);
    for (const visited of path) {
      visited.visits++;
      visited.total += reward;
    }
  }
}

/** Gerador independente por (seed, salt): tira correlação entre determinização, rollout e escolhas. */
function seedFrom(seed: number, salt: number): RngState {
  return botRng(seed, "p1", salt);
}

/**
 * O assento que age agora e seus intents legais (um só tem algo além de
 * `concede` no engine). Tenta primeiro `guess`: o mesmo assento costuma agir
 * várias vezes seguidas.
 */
function actingSeatOf(
  state: GameState,
  guess: Seat,
  defs: CardDefinitionMap,
  rules: EngineRules,
): { seat: Seat; legal: IntentInput[] } | null {
  const order: Seat[] = [guess, ...SEATS.filter((seat) => seat !== guess)];
  for (const seat of order) {
    const legal = legalIntents(state, seat, defs, rules, { trusted: true });
    if (legal.some((intent) => intent.type !== "concede")) return { seat, legal };
  }
  return null;
}
