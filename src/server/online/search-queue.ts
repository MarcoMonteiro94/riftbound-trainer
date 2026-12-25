/**
 * Fila das buscas das personas (#1318). O servidor tem uma CPU compartilhada
 * com as partidas entre pessoas, e uma decisão do planejador pode passar de
 * 1 s: ela nunca roda de uma vez. O gerador é consumido em fatias curtas, com o
 * event loop livre entre elas, e só uma fatia por vez no processo. Busca de
 * sala com pessoa passa na frente e toda busca tem prazo (#1356). Uma busca
 * cara (planejador) também é recusada com a fila cheia e cortada quando o
 * processo fica sem CPU: a heurística joga e as partidas entre pessoas seguem
 * (#1501).
 */

import { performance } from "node:perf_hooks";

/**
 * Prazo de uma busca de persona (#1356): vencido, a heurística joga. Na cota
 * de CPU da Fly uma decisão do planejador pode levar dezenas de segundos.
 */
export const PERSONA_SEARCH_DEADLINE_MS = 4_000;
/**
 * O mesmo prazo em sala com pessoa (#1499): fica acima do teto do planejador
 * (`PERSONA_PEOPLE_TIME_LIMIT_MS`) para cobrir também a espera na fila.
 */
export const PERSONA_PEOPLE_SEARCH_DEADLINE_MS = 12_000;
/** Fatia máxima de uma busca antes de devolver o controle (ms). */
export const PERSONA_SEARCH_SLICE_MS = 8;
/** Buscas caras ao mesmo tempo, contando a que está rodando (#1501). */
export const PERSONA_MAX_SEARCHES = 2;
/**
 * Tempo parado (parede menos CPU) numa volta, em ms, que mostra o processo sem
 * CPU ou atrasado (#1501): na cota da Fly o freio dura até 75 ms.
 */
export const PERSONA_SEARCH_STALL_MS = 40;
/** Espera (ms) pela vez no event loop que mostra o servidor atrasado (#1501). */
export const PERSONA_SEARCH_LAG_MS = 100;

/** Por que uma busca terminou sem resultado. */
export type SearchDrop = "cancelled" | "deadline" | "busy" | "stalled";

export interface SearchStats {
  /** Tempo somado das fatias (o quanto a busca ocupou a CPU). */
  readonly busyMs: number;
  readonly slices: number;
  /** A fatia mais longa (um passo do gerador não é interrompido). */
  readonly maxSliceMs: number;
}

export interface SearchOutcome<T> extends SearchStats {
  readonly value: T;
}

export interface SearchQueueOptions {
  readonly sliceMs?: number;
  readonly now?: () => number;
  readonly yieldToLoop?: () => Promise<void>;
  /** CPU já gasta pelo processo, em ms. */
  readonly cpuMs?: () => number;
  readonly maxHeavy?: number;
  readonly stallMs?: number;
  readonly lagMs?: number;
}

const processCpuMs = (): number => {
  const { user, system } = process.cpuUsage();
  return (user + system) / 1000;
};

const yieldWithImmediate = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

export interface SearchRunOptions {
  /** Sala com pessoa: passa na frente, inclusive de uma busca já começada. */
  readonly urgent?: boolean;
  /** Prazo desde o pedido, em ms: vencido, a busca é cancelada. */
  readonly deadlineMs?: number;
  /** Busca cara: entra no limite de buscas e é cortada sem CPU (#1501). */
  readonly heavy?: boolean;
  /** Avisado quando a busca termina sem resultado. */
  readonly onDrop?: (reason: SearchDrop) => void;
}

interface SearchJob {
  readonly urgent: boolean;
  readonly heavy: boolean;
  /** `true`: cancelada ou fora do prazo (já resolvida como `null`). */
  drop(now: number): boolean;
  /** Resolve como `null` sem terminar. */
  abandon(reason: SearchDrop): void;
  /** Roda uma fatia; `true` quando a busca terminou. */
  slice(): boolean;
}

export class SearchQueue {
  private jobs: SearchJob[] = [];
  private pumping = false;
  private readonly sliceMs: number;
  private readonly now: () => number;
  private readonly yieldToLoop: () => Promise<void>;
  private readonly cpuMs: () => number;
  private readonly maxHeavy: number;
  private readonly stallMs: number;
  private readonly lagMs: number;

  constructor(options: SearchQueueOptions = {}) {
    this.sliceMs = options.sliceMs ?? PERSONA_SEARCH_SLICE_MS;
    this.now = options.now ?? (() => performance.now());
    this.yieldToLoop = options.yieldToLoop ?? yieldWithImmediate;
    this.cpuMs = options.cpuMs ?? processCpuMs;
    this.maxHeavy = options.maxHeavy ?? PERSONA_MAX_SEARCHES;
    this.stallMs = options.stallMs ?? PERSONA_SEARCH_STALL_MS;
    this.lagMs = options.lagMs ?? PERSONA_SEARCH_LAG_MS;
  }

  /**
   * Roda o gerador de `start` em fatias: as urgentes primeiro, na ordem em que
   * chegaram, e uma fatia por vez no processo (a busca não urgente fica
   * suspensa enquanto houver urgente). `null` quando `isCancelled` ficar
   * verdadeiro ou o prazo vencer, antes de começar ou entre fatias, e, numa
   * busca cara, com o limite cheio ou o processo sem CPU.
   */
  run<T>(
    start: () => Generator<unknown, T, void>,
    isCancelled: () => boolean = () => false,
    options: SearchRunOptions = {},
  ): Promise<SearchOutcome<T> | null> {
    const urgent = options.urgent === true;
    const heavy = options.heavy === true;
    // Uma busca de sala com pessoa só disputa vaga com outras de salas com pessoa.
    const ahead = this.jobs.filter((job) => job.heavy && (job.urgent || !urgent)).length;
    if (heavy && ahead >= this.maxHeavy) {
      options.onDrop?.("busy");
      return Promise.resolve(null);
    }
    const deadlineAt =
      options.deadlineMs === undefined ? Infinity : this.now() + options.deadlineMs;
    return new Promise((resolve, reject) => {
      let generator: Generator<unknown, T, void> | null = null;
      let busyMs = 0;
      let slices = 0;
      let maxSliceMs = 0;
      const abandon = (reason: SearchDrop): void => {
        options.onDrop?.(reason);
        resolve(null);
      };
      this.jobs.push({
        urgent,
        heavy,
        abandon,
        drop: (now) => {
          const cancelled = isCancelled();
          if (now < deadlineAt && !cancelled) return false;
          abandon(cancelled ? "cancelled" : "deadline");
          return true;
        },
        slice: () => {
          const startedAt = this.now();
          let step: IteratorResult<unknown, T>;
          try {
            do {
              generator ??= start();
              step = generator.next();
            } while (step.done !== true && this.now() - startedAt < this.sliceMs);
          } catch (error) {
            reject(error);
            return true;
          }
          const spent = Math.max(0, this.now() - startedAt);
          busyMs += spent;
          maxSliceMs = Math.max(maxSliceMs, spent);
          slices += 1;
          if (step.done !== true) return false;
          resolve({ value: step.value, busyMs, slices, maxSliceMs });
          return true;
        },
      });
      if (!this.pumping) void this.pump();
    });
  }

  private async pump(): Promise<void> {
    this.pumping = true;
    while (this.jobs.length > 0) {
      // Sempre depois de um giro do loop: quem pediu a busca ainda precisa
      // terminar de enviar o estado.
      const startedAt = this.now();
      const startedCpu = this.cpuMs();
      await this.yieldToLoop();
      const now = this.now();
      this.jobs = this.jobs.filter((job) => !job.drop(now));
      const job = this.jobs.find((candidate) => candidate.urgent) ?? this.jobs[0];
      if (job === undefined) continue;
      if (job.slice()) {
        this.jobs.splice(this.jobs.indexOf(job), 1);
        continue;
      }
      // Espera longa pela vez: o servidor está atrasado. Parede sem CPU na volta:
      // o processo está sem cota ou preterido.
      const stalled =
        now - startedAt > this.lagMs ||
        this.now() - startedAt - (this.cpuMs() - startedCpu) > this.stallMs;
      if (job.heavy && stalled) {
        this.jobs.splice(this.jobs.indexOf(job), 1);
        job.abandon("stalled");
      }
    }
    this.pumping = false;
  }
}

/** A fila única do processo: uma busca de persona por vez. */
export const processSearchQueue = new SearchQueue();
