"use client";

/**
 * Focus cues em produção (#988): preferências persistidas (`cue-store`),
 * unlock de autoplay no primeiro gesto, síntese injetável (`cue-synth`), e a
 * derivação pura de eventos (`deriveFocusCues`) com baseline silenciosa,
 * coalescência de 120 ms e dedupe. Nada de som é garantia de decisão: o visual
 * e o live region continuam sempre.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { GameState, Seat } from "@/lib/sim/engine";
import type { LogEntry } from "@/lib/sim/client/match-controller";
import {
  CUE_META_BY_ID,
  deriveFocusCues,
  type CueId,
  type FocusCueSnapshot,
} from "@/lib/sim/client/online/focus-cues";
import {
  DEFAULT_CUE_VOLUME,
  readCueEnabled,
  readCueHaptics,
  readCueVolume,
  subscribeCuePrefs,
  type CuePrefs,
} from "./cue-store";
import { createCueAudioSink, type CueAudioSink } from "./cue-synth";

const ACTIVATION_EVENTS = ["pointerdown", "mousedown", "touchstart", "keydown"] as const;
/** Coalescência de rajadas de snapshots (reconexão/eco) do plano de som. */
export const CUE_BURST_MS = 120;

export type CueAudioStatus = "off" | "locked" | "ready";

export interface LastCue {
  readonly id: CueId;
  readonly at: number;
}

export interface CueController {
  readonly prefs: CuePrefs;
  readonly audioStatus: CueAudioStatus;
  readonly lastCue: LastCue | null;
  readonly hapticsSupported: boolean;
  /** Test de um cue: registra "Last cue" sem alterar o estado do jogo. */
  readonly testCue: (cue: CueId) => void;
}

export interface FocusCueEngineInput {
  readonly seat: Seat;
  readonly view: GameState;
  readonly log: readonly LogEntry[];
  readonly rematchVotes?: readonly Seat[];
  readonly opponentName?: string;
  readonly opponentIsBot?: boolean;
  readonly reconnecting?: boolean;
}

const CueContext = createContext<CueController | null>(null);

export function CueProvider({
  controller,
  children,
}: {
  readonly controller: CueController;
  readonly children: ReactNode;
}) {
  return <CueContext.Provider value={controller}>{children}</CueContext.Provider>;
}

/** Controller dos cues da tela; null fora da mesa (ex.: espectador). */
export function useCueController(): CueController | null {
  return useContext(CueContext);
}

export function formatCueTime(at: number): string {
  const date = new Date(at);
  const hour = String(date.getHours()).padStart(2, "0");
  const minute = String(date.getMinutes()).padStart(2, "0");
  const second = String(date.getSeconds()).padStart(2, "0");
  return `${hour}:${minute}:${second}`;
}

function hapticsAvailable(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.vibrate === "function";
}

function sameVotes(a: readonly Seat[] | undefined, b: readonly Seat[] | undefined): boolean {
  const left = a ?? [];
  const right = b ?? [];
  return left.length === right.length && left.every((vote, index) => vote === right[index]);
}

interface StoredSnapshot {
  readonly snapshot: FocusCueSnapshot;
  readonly seat: Seat | null;
}

/** Motor dos cues da mesa (online/prática): provider + último cue observável. */
export function useFocusCueEngine(input: FocusCueEngineInput): {
  readonly controller: CueController;
  readonly lastCueId: CueId | null;
} {
  const enabled = useSyncExternalStore(subscribeCuePrefs, readCueEnabled, () => true);
  const volume = useSyncExternalStore(subscribeCuePrefs, readCueVolume, () => DEFAULT_CUE_VOLUME);
  const haptics = useSyncExternalStore(subscribeCuePrefs, readCueHaptics, () => false);
  const prefs = useMemo<CuePrefs>(() => ({ enabled, volume, haptics }), [enabled, volume, haptics]);
  const prefsRef = useRef(prefs);
  useEffect(() => {
    prefsRef.current = prefs;
  }, [prefs]);

  const [sink] = useState<CueAudioSink>(() => createCueAudioSink());
  const [unlocked, setUnlocked] = useState(false);
  const [lastCue, setLastCue] = useState<LastCue | null>(null);
  const unlockedRef = useRef(false);
  const hadGestureRef = useRef(false);

  const markUnlocked = useCallback(() => {
    if (unlockedRef.current) return;
    unlockedRef.current = true;
    setUnlocked(true);
  }, []);

  const playCue = useCallback(
    (cue: CueId, test: boolean) => {
      const current = prefsRef.current;
      if (!test && !current.enabled) return;
      if (test && current.enabled) {
        hadGestureRef.current = true;
        if (!unlockedRef.current) markUnlocked();
        sink.unlock();
      }
      const at = Date.now();
      setLastCue({ id: cue, at });
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("riftbound:cue", { detail: test ? { cue, test: true } : { cue } }),
        );
      }
      if (current.haptics && hapticsAvailable()) {
        const pattern = CUE_META_BY_ID[cue].haptics;
        try {
          navigator.vibrate([...pattern]);
        } catch {
          // Vibração pode ser recusada; som e visual continuam.
        }
      }
      if (current.enabled && unlockedRef.current) {
        sink.play(cue, current.volume);
      }
    },
    [markUnlocked, sink],
  );

  useEffect(() => {
    const onGesture = () => {
      hadGestureRef.current = true;
      if (!prefsRef.current.enabled) return;
      sink.unlock();
      markUnlocked();
    };
    for (const event of ACTIVATION_EVENTS) {
      window.addEventListener(event, onGesture, { capture: true, passive: true });
    }
    return () => {
      for (const event of ACTIVATION_EVENTS) {
        window.removeEventListener(event, onGesture, { capture: true });
      }
    };
  }, [markUnlocked, sink]);

  useEffect(() => {
    if (!enabled || !hadGestureRef.current || unlockedRef.current) return;
    sink.unlock();
    markUnlocked();
  }, [enabled, markUnlocked, sink]);

  useEffect(() => () => sink.dispose(), [sink]);

  /* ---- Derivação dos cues sobre a view projetada + log projetado ---- */
  const prevRef = useRef<StoredSnapshot | null>(null);
  const pendingRef = useRef<{
    readonly snapshot: FocusCueSnapshot;
    readonly seat: Seat;
    readonly opponentName?: string;
    readonly opponentIsBot: boolean;
  } | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const needsBaselineRef = useRef(false);
  const wasReconnectingRef = useRef(Boolean(input.reconnecting));

  useEffect(() => {
    const onVisibility = () => {
      if (typeof document === "undefined") return;
      if (document.visibilityState !== "visible") return;
      needsBaselineRef.current = true;
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      pendingRef.current = null;
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  const { view, log, seat, opponentName, opponentIsBot, reconnecting, rematchVotes } = input;
  const votesKey = (rematchVotes ?? []).join(",");
  useEffect(() => {
    const next: FocusCueSnapshot = {
      view,
      log,
      ...(rematchVotes === undefined ? {} : { rematchVotes }),
    };
    const isReconnecting = Boolean(reconnecting);
    if (isReconnecting || wasReconnectingRef.current) {
      wasReconnectingRef.current = isReconnecting;
      prevRef.current = { snapshot: next, seat };
      needsBaselineRef.current = false;
      return;
    }
    const current = prevRef.current;
    if (current === null || current.seat !== seat || needsBaselineRef.current) {
      prevRef.current = { snapshot: next, seat };
      needsBaselineRef.current = false;
      return;
    }
    if (
      current.snapshot.view === next.view &&
      sameVotes(current.snapshot.rematchVotes, next.rematchVotes)
    ) {
      return;
    }
    if (typeof document !== "undefined" && document.hidden) {
      prevRef.current = { snapshot: next, seat };
      return;
    }
    pendingRef.current = {
      snapshot: next,
      seat,
      opponentName,
      opponentIsBot: opponentIsBot === true,
    };
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      const pending = pendingRef.current;
      const previous = prevRef.current;
      pendingRef.current = null;
      if (pending === null || previous === null) return;
      prevRef.current = { snapshot: pending.snapshot, seat: pending.seat };
      if (previous.seat !== pending.seat) return;
      if (typeof document !== "undefined" && document.hidden) return;
      const cue = deriveFocusCues(previous.snapshot, pending.snapshot, {
        seat: previous.seat,
        opponentName: pending.opponentName,
        opponentIsBot: pending.opponentIsBot,
      });
      if (cue !== null) playCue(cue, false);
    }, CUE_BURST_MS);
  }, [view, log, seat, opponentName, opponentIsBot, reconnecting, rematchVotes, votesKey, playCue]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    },
    [],
  );

  const testCue = useCallback(
    (cue: CueId) => {
      playCue(cue, true);
    },
    [playCue],
  );

  const hapticsSupported = hapticsAvailable();
  const audioStatus: CueAudioStatus = !prefs.enabled ? "off" : unlocked ? "ready" : "locked";
  const controller = useMemo<CueController>(
    () => ({ prefs, audioStatus, lastCue, hapticsSupported, testCue }),
    [prefs, audioStatus, lastCue, hapticsSupported, testCue],
  );
  return { controller, lastCueId: lastCue?.id ?? null };
}
