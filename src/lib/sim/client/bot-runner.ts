/**
 * O runner do bot no client: pede a jogada a um Web Worker (a busca leva
 * centenas de ms) e devolve uma Promise. Sem `Worker` (jsdom, SSR) cai num
 * fallback síncrono no mesmo processo, com o `BotInput` completo.
 */

import { heuristicBot, type BotInput, type DeterminizePool } from "@/lib/sim/ai";
import type { CardDefinitionMap, IntentInput } from "@/lib/sim/engine";
import {
  botForLevel,
  toWireInput,
  type BotLevel,
  type BotWorkerRequest,
  type BotWorkerResponse,
} from "./bot-protocol";

export class BotCancelledError extends Error {
  constructor() {
    super("The bot's move was cancelled.");
    this.name = "BotCancelledError";
  }
}

/** Teto padrão de tempo por decisão do bot, em ms (#602). */
export const DEFAULT_BOT_TIMEOUT_MS = 5_000;

export interface BotRunner {
  /**
   * A jogada para `input.seat`; rejeita com `BotCancelledError` se `cancel()`
   * vier antes. Se o worker estourar `timeoutMs`, resolve com o melhor
   * candidato do heurístico em vez de deixar o jogador sem resposta.
   */
  choose(input: BotInput): Promise<IntentInput>;
  /** Descarta o pedido em andamento (o worker é encerrado e recriado sob demanda). */
  cancel(): void;
  /** Libera o worker. */
  dispose(): void;
  /** Teto de tempo por decisão aplicado por este runner. */
  readonly timeoutMs: number;
}

/** O pedaço de `Worker` que o runner usa (permite injetar um falso nos testes). */
export interface WorkerLike {
  postMessage(message: BotWorkerRequest): void;
  terminate(): void;
  onmessage: ((event: { data: BotWorkerResponse }) => void) | null;
  onerror: ((event: { message?: string }) => void) | null;
}

export interface BotRunnerOptions {
  /**
   * As definições da partida: vão ao worker uma vez e saem de cada pedido.
   * Sem isto, cada pedido leva as `defs` visíveis.
   */
  readonly defs?: CardDefinitionMap;
  /** O pool público da partida: obrigatório nos níveis que buscam (`dificil`, `mestre`). */
  readonly pool?: DeterminizePool;
  /** Seed do bot entregue a `createBot`; padrão 0 (o `rng` do pedido já é seedado). */
  readonly seed?: number;
  /** Cria o worker; o padrão é `bot-worker.ts` quando `Worker` existe, senão `null` (fallback). */
  readonly createWorker?: () => WorkerLike | null;
  /** Teto de tempo por decisão em ms; padrão `DEFAULT_BOT_TIMEOUT_MS`. */
  readonly timeoutMs?: number;
}

/** Melhor candidato do heurístico, para o fallback do teto de tempo. */
function heuristicFallback(input: BotInput): IntentInput {
  try {
    return heuristicBot.choose(input);
  } catch {
    const legal = input.legal.find((intent) => intent.type !== "concede") ?? input.legal[0];
    if (!legal) throw new Error("No legal action for the bot.");
    return legal;
  }
}

function defaultCreateWorker(): WorkerLike | null {
  if (typeof Worker === "undefined") return null;
  return new Worker(new URL("./bot-worker.ts", import.meta.url), {
    type: "module",
  }) as unknown as WorkerLike;
}

interface Pending {
  readonly id: number;
  readonly resolve: (intent: IntentInput) => void;
  readonly reject: (error: Error) => void;
  /** Quantas vezes o pedido foi reenviado a um worker novo depois de uma falha de carga. */
  readonly retries?: number;
  /** A mensagem enviada ao worker, para reenviar. */
  readonly message?: BotWorkerRequest;
  /** O pedido original, para o fallback síncrono se o worker não puder carregar (#997). */
  readonly input?: BotInput;
}

const MAX_LOAD_RETRIES = 3;

export function createBotRunner(level: BotLevel, options: BotRunnerOptions = {}): BotRunner {
  const create = options.createWorker ?? defaultCreateWorker;
  const timeoutMs = options.timeoutMs ?? DEFAULT_BOT_TIMEOUT_MS;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error("createBotRunner: timeoutMs must be a finite number > 0");
  }
  let worker: WorkerLike | null = null;
  let pending: Pending | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let nextId = 0;
  /** O worker atual já respondeu a algum pedido (o script carregou e o host está de pé). */
  let warm = false;

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const settle = (take: (p: Pending) => void) => {
    clearTimer();
    const current = pending;
    pending = null;
    if (current) take(current);
  };

  const ensureWorker = (): WorkerLike | null => {
    if (worker) return worker;
    const created = create();
    if (!created) return null;
    created.onmessage = ({ data }) => {
      if (worker === created) warm = true;
      if (!pending || data.id !== pending.id) return;
      if (data.type === "intent") settle((p) => p.resolve(data.intent));
      else settle((p) => p.reject(new Error(data.message)));
    };
    created.onerror = (event) => {
      const failed = worker === created;
      // Um worker que falhou não é reutilizado: o próximo pedido cria outro.
      if (failed) {
        created.terminate();
        worker = null;
        warm = false;
      }
      // O chunk do worker pode falhar ao carregar logo depois de um `cancel` (o navegador
      // aborta o fetch do script do worker encerrado): reenvia a um worker novo, com um
      // pequeno atraso para o fetch abortado terminar, até `MAX_LOAD_RETRIES` vezes.
      const current = pending;
      const retries = current?.retries ?? 0;
      const loadFailure = /load/i.test(event.message ?? "");
      if (
        failed &&
        loadFailure &&
        current &&
        current.message !== undefined &&
        retries < MAX_LOAD_RETRIES
      ) {
        pending = { ...current, retries: retries + 1 };
        const message = current.message;
        const id = current.id;
        setTimeout(
          () => {
            if (pending?.id !== id) return;
            const again = ensureWorker();
            if (again) again.postMessage(message);
            else settle((p) => p.reject(new Error("The bot worker failed.")));
          },
          100 * (retries + 1),
        );
        return;
      }
      // Offline o chunk dinâmico do worker pode rodar sem a config de bootstrap (#997):
      // responde localmente com o heurístico em vez de deixar o turno sem jogada.
      const missingBootstrap =
        /missing worker bootstrap config|worker entrypoint must be loaded/i.test(
          event.message ?? "",
        );
      if (current?.input && missingBootstrap) {
        settle((p) => p.resolve(heuristicFallback(p.input!)));
      } else {
        settle((p) => p.reject(new Error(event.message ?? "The bot worker failed.")));
      }
    };
    if (options.defs)
      created.postMessage({
        type: "init",
        defs: options.defs,
        pool: options.pool,
        seed: options.seed,
      });
    worker = created;
    return created;
  };

  const drop = () => {
    settle((p) => p.reject(new BotCancelledError()));
  };

  return {
    choose(input) {
      drop();
      const id = nextId++;
      return new Promise<IntentInput>((resolve, reject) => {
        // #669: com uma única opção legal (fora conceder) não há o que pensar: responde
        // numa microtask, sem worker nem busca, ainda cancelável.
        const choices = input.legal.filter((intent) => intent.type !== "concede");
        if (choices.length === 1) {
          const only = choices[0]!;
          pending = { id, resolve, reject };
          void Promise.resolve().then(() => {
            if (pending?.id === id) settle((p) => p.resolve(only));
          });
          return;
        }
        const target = ensureWorker();
        if (!target) {
          // Fallback síncrono: roda numa microtask, ainda cancelável.
          pending = { id, resolve, reject };
          void Promise.resolve().then(() => {
            if (pending?.id !== id) return;
            try {
              const intent = botForLevel(level, options.seed ?? 0, {
                pool: options.pool,
                defs: options.defs ?? input.defs,
              }).choose(input);
              settle((p) => p.resolve(intent));
            } catch (error) {
              settle((p) => p.reject(error instanceof Error ? error : new Error(String(error))));
            }
          });
          return;
        }
        const message: BotWorkerRequest = {
          type: "choose",
          id,
          level,
          input: toWireInput(input, !options.defs),
        };
        pending = { id, resolve, reject, message, input };
        target.postMessage(message);
        timer = setTimeout(() => {
          if (pending?.id !== id) return;
          // Estourou: descarta o worker travado e devolve o melhor candidato
          // do heurístico, para o turno nunca ficar sem resposta.
          clearTimer();
          const current = pending;
          pending = null;
          (worker ?? target).terminate();
          worker = null;
          warm = false;
          current.resolve(heuristicFallback(input));
        }, timeoutMs);
      });
    },
    cancel() {
      if (!pending) return;
      drop();
      // A busca do worker é síncrona e não dá para interrompê-la: encerra e recria depois.
      // Um worker que ainda não respondeu nada está carregando o script: encerrá-lo aborta
      // o fetch do chunk e o worker novo falha ao carregar; ele fica, e a resposta
      // atrasada é descartada pelo id.
      if (!warm) return;
      worker?.terminate();
      worker = null;
      warm = false;
    },
    dispose() {
      drop();
      worker?.terminate();
      worker = null;
    },
    timeoutMs,
  };
}
