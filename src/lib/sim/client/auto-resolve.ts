/**
 * O Auto resolve (#641, #1285, #1296) dos dois controllers (partida local e
 * online, #1439): quando o passe sai sozinho, o Hold, a pausa e os itens
 * segurados. Cada controller diz, pelo host, o que só ele sabe.
 */

import type { GameState, IntentInput, Seat } from "@/lib/sim/engine";
import { AUTO_RESOLVE_DELAY_MS, AUTO_RESOLVE_HOLD_MS } from "./auto-resolve-pacer";

/**
 * Ritmo de um passe automático: agenda `run` e devolve como cancelá-lo (#1285).
 * `holdMs` é a janela do Hold (#1296): o tempo exato, sem "Skip animation".
 */
export interface AutoResolvePacer {
  schedule(run: () => void, holdMs?: number): () => void;
}

/** A escolha do Setup (#1296). */
export type AutoResolveMode = "off" | "on" | "hold";

/** O passe automático que está contando o tempo, para o botão principal (#1296). */
export interface AutoPass {
  /** O item do topo da Chain que o passe deixa seguir. */
  readonly itemId: string;
  /** "hold": o viewer pode parar; "resolving": só mostra o tempo. */
  readonly kind: "hold" | "resolving";
  readonly delayMs: number;
  /** Muda a cada contagem nova: a UI recomeça a animação do zero. */
  readonly cycle: number;
  /** Parado (modal aberto ou aba escondida); recomeça do zero depois. */
  readonly paused: boolean;
}

/** Itens do viewer segurados com Hold: só eles esperam o clique em Resolve. */
export interface HeldItems {
  has(itemId: string): boolean;
  add(itemId: string): void;
  clear(): void;
}

export interface AutoResolveHost {
  readonly viewer: Seat;
  /** O estado atual; a identidade do objeto diz se ele mudou. */
  getState(): GameState;
  legalIntents(): IntentInput[];
  /** A única regra que muda entre os controllers: o item do topo é do oponente. */
  mayPassOpponentItem(legal: readonly IntentInput[]): boolean;
  /** Algo impede passar agora (online: sem confirmação do servidor). */
  isBlocked?(): boolean;
  /** Envia o passPriority do viewer. */
  pass(): void;
  notify(): void;
  readonly held?: HeldItems;
}

export interface AutoResolve {
  getMode(): AutoResolveMode;
  setMode(mode: AutoResolveMode): void;
  getAutoPass(): AutoPass | null;
  hold(): boolean;
  setPaused(paused: boolean): void;
  setResponding(responding: boolean): void;
  setPacer(pacer: AutoResolvePacer | null): void;
  /** Começa a contar, se o estado atual permite e nada está contando. */
  schedule(): void;
  /** Cancela a contagem (o estado mudou). */
  clear(): void;
}

export function createAutoResolve(
  host: AutoResolveHost,
  initialMode: AutoResolveMode = "off",
): AutoResolve {
  const { viewer } = host;
  const held: HeldItems = host.held ?? new Set<string>();
  let mode = initialMode;
  let pacer: AutoResolvePacer | null = null;
  let cancel: (() => void) | null = null;
  let autoPass: AutoPass | null = null;
  let cycle = 0;
  let autoPaused = false;
  let autoResponding = false;
  /** Há um passe que só espera o fim da pausa. */
  let parked = false;

  /**
   * Com a Priority no viewer, o passe sai sem clique quando o item do topo é
   * dele (gatilho, habilidade ou spell, com qualquer número de itens na chain)
   * ou quando é do oponente e o controller deixa. Decisão pendente, Pass Focus
   * e End Turn esperam.
   */
  const resolvable = (): boolean => {
    const state = host.getState();
    if (mode === "off" || state.status.kind !== "playing" || state.pendingDecision !== null) {
      return false;
    }
    const { chain } = state;
    const top = chain.items.at(-1);
    if (top === undefined || chain.priority !== viewer || held.has(top.id)) return false;
    if (host.isBlocked?.() === true) return false;
    const legal = host.legalIntents();
    if (!legal.some((intent) => intent.type === "passPriority")) return false;
    return top.controller === viewer || host.mayPassOpponentItem(legal);
  };

  const clear = () => {
    cancel?.();
    cancel = null;
    autoPass = null;
    parked = false;
  };

  const schedule = () => {
    if (cancel !== null || !resolvable()) return;
    if (autoPaused && pacer === null) {
      parked = true;
      return;
    }
    if (pacer === null) {
      host.pass();
      return;
    }
    const scheduledState = host.getState();
    const top = scheduledState.chain.items.at(-1)!;
    const hold = mode === "hold" && top.controller === viewer;
    cycle += 1;
    const paused = autoPaused || (hold && autoResponding);
    autoPass = {
      itemId: top.id,
      kind: hold ? "hold" : "resolving",
      delayMs: hold ? AUTO_RESOLVE_HOLD_MS : AUTO_RESOLVE_DELAY_MS,
      cycle,
      paused,
    };
    if (paused) {
      parked = true;
      host.notify();
      return;
    }
    let ran = false;
    const scheduled = pacer.schedule(
      () => {
        ran = true;
        cancel = null;
        autoPass = null;
        if (host.getState() !== scheduledState || !resolvable()) return host.notify();
        host.pass();
      },
      hold ? AUTO_RESOLVE_HOLD_MS : undefined,
    );
    if (ran) return;
    cancel = scheduled;
    host.notify();
  };

  /** Para ou recomeça a contagem depois de uma mudança de modal, aba ou barra de jogada. */
  const refreshPause = () => {
    const paused = autoPaused || (autoResponding && autoPass?.kind === "hold");
    if (paused) {
      if (cancel === null) return;
      cancel();
      cancel = null;
      parked = true;
      if (autoPass !== null) autoPass = { ...autoPass, paused: true };
      host.notify();
      return;
    }
    if (!parked) return;
    parked = false;
    autoPass = null;
    host.notify();
    schedule();
  };

  return {
    getMode: () => mode,
    setMode(next) {
      if (next !== mode) {
        mode = next;
        if (next === "off") held.clear();
        clear();
        host.notify();
      }
      schedule();
    },
    getAutoPass: () => autoPass,
    hold() {
      if (autoPass?.kind !== "hold") return false;
      held.add(autoPass.itemId);
      clear();
      host.notify();
      return true;
    },
    setPaused(paused) {
      if (paused === autoPaused) return;
      autoPaused = paused;
      refreshPause();
    },
    setResponding(responding) {
      if (responding === autoResponding) return;
      autoResponding = responding;
      refreshPause();
    },
    setPacer(next) {
      clear();
      pacer = next;
      if (next !== null) schedule();
    },
    schedule,
    clear,
  };
}
