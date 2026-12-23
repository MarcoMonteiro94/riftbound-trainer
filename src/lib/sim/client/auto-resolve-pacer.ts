/**
 * Ritmo dos passes automáticos do Auto resolve (#1285): o controller só decide
 * quando o viewer pode passar; o pacer segura cada passe o bastante para o
 * jogador ver o destaque da carta e o log linha a linha. Com "Skip animation"
 * ligado, o ritmo some (o passe sai no próximo tick) e o flush solta o que já
 * estava esperando.
 */

import type { AutoResolvePacer } from "./match-controller";

/** Pausa entre passes automáticos, em ms: a mesma leitura do ritmo do bot. */
export const AUTO_RESOLVE_DELAY_MS = 350;

/** Janela do modo Hold (#1296) antes de o item do próprio jogador resolver. */
export const AUTO_RESOLVE_HOLD_MS = 2000;

export interface PacedAutoResolveOptions {
  readonly delayMs?: number;
  /** Lido ao agendar; `true` tira a pausa ("Skip animation"). */
  readonly skip?: () => boolean;
  /** Relógio injetável nos testes. */
  readonly setTimer?: (fn: () => void, ms: number) => unknown;
  readonly clearTimer?: (handle: unknown) => void;
}

export interface PacedAutoResolve extends AutoResolvePacer {
  /** Solta já os passes que estão esperando o ritmo. */
  flush(): void;
  dispose(): void;
}

export function createAutoResolvePacer(options: PacedAutoResolveOptions = {}): PacedAutoResolve {
  const delayMs = options.delayMs ?? AUTO_RESOLVE_DELAY_MS;
  const skip = options.skip ?? (() => false);
  const setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer =
    options.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));

  interface Pending {
    readonly release: () => void;
    readonly cancel: () => void;
    readonly fixed: boolean;
  }
  const pending = new Set<Pending>();

  const schedule = (run: () => void, delay: number, fixed: boolean): (() => void) => {
    let settled = false;
    const timer: { handle?: unknown } = {};
    const clear = () => {
      if (timer.handle !== undefined) clearTimer(timer.handle);
    };
    const entry: Pending = {
      fixed,
      release: () => {
        if (settled) return;
        settled = true;
        clear();
        pending.delete(entry);
        run();
      },
      cancel: () => {
        if (settled) return;
        settled = true;
        clear();
        pending.delete(entry);
      },
    };
    pending.add(entry);
    timer.handle = setTimer(entry.release, delay);
    if (settled) clear();
    return entry.cancel;
  };

  return {
    schedule(run, holdMs) {
      if (holdMs !== undefined) return schedule(run, holdMs, true);
      return schedule(run, skip() ? 0 : delayMs, false);
    },
    flush() {
      for (const entry of [...pending]) if (!entry.fixed) entry.release();
    },
    dispose() {
      for (const entry of [...pending]) entry.cancel();
    },
  };
}
