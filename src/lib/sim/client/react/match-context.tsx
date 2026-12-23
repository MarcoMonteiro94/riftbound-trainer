"use client";

/**
 * The React face of a `MatchController`: a provider and hooks over
 * `useSyncExternalStore`. The UI reads the match and dispatches only through
 * these hooks; no component calls the engine.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { GameState, IntentInput, PendingDecision, Seat } from "@/lib/sim/engine";
import { installE2eProbe } from "./e2e-probe";
import type {
  AutoPass,
  DispatchResult,
  LogEntry,
  MatchController,
  MatchHistory,
} from "../match-controller";

/** The controller plus the caches its hooks share. */
interface MatchStore {
  readonly controller: MatchController;
  readonly subscribe: (listener: () => void) => () => void;
  /** `controller.legalIntents(seat)`, computed once per state. */
  legalIntents(seat: Seat): readonly IntentInput[];
}

function createStore(controller: MatchController): MatchStore {
  // Keyed by the state object, not `seq`: after an undo the same `seq` can
  // come back with another state, but every change commits a new object.
  const cache = new Map<
    Seat,
    { readonly state: GameState; readonly intents: readonly IntentInput[] }
  >();
  return {
    controller,
    subscribe: (listener) => controller.subscribe(listener),
    legalIntents(seat) {
      const state = controller.getState();
      const hit = cache.get(seat);
      if (hit && hit.state === state) return hit.intents;
      const intents = controller.legalIntents(seat);
      cache.set(seat, { state, intents });
      return intents;
    },
  };
}

const MatchContext = createContext<MatchStore | null>(null);

export interface MatchProviderProps {
  readonly controller: MatchController;
  readonly children?: ReactNode;
}

/**
 * Makes `controller` available to the match hooks below it. Under the App
 * Router the server render reads the same snapshots, so the controller must be
 * deterministic across server and client (a fixed seed and intents), or the
 * provider must be mounted client-only.
 */
export function MatchProvider({ controller, children }: MatchProviderProps) {
  const store = useMemo(() => createStore(controller), [controller]);
  useEffect(() => installE2eProbe(controller), [controller]);
  return <MatchContext.Provider value={store}>{children}</MatchContext.Provider>;
}

function useStore(): MatchStore {
  const store = useContext(MatchContext);
  if (!store) throw new Error("match hooks must be used inside a <MatchProvider>");
  return store;
}

/** The controller itself, for what the hooks below do not cover. */
export function useMatchController(): MatchController {
  return useStore().controller;
}

/** Re-render on every change of the match, returning `getSnapshot()`. */
function useMatchSnapshot<T>(getSnapshot: () => T): T {
  const { subscribe } = useStore();
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * The projection of `seat` (by default the controller's viewer, the seat
 * playing at this screen). Re-renders on every change of the match.
 */
export function useView(seat?: Seat): GameState {
  const { controller } = useStore();
  const who = seat ?? controller.viewer;
  return useMatchSnapshot(useCallback(() => controller.getView(who), [controller, who]));
}

/**
 * A slice of `seat`'s projection: the component re-renders only when the
 * selected value changes (`isEqual`, `Object.is` by default), not on every
 * dispatch. The selector may be an inline function.
 */
export function useMatchSelector<T>(
  selector: (view: GameState) => T,
  options: { readonly seat?: Seat; readonly isEqual?: (a: T, b: T) => boolean } = {},
): T {
  const { controller } = useStore();
  const who = options.seat ?? controller.viewer;
  const isEqual = options.isEqual ?? Object.is;
  // An inline selector is a new function each render: recompute then, but
  // keep the previous value while it is equal so the snapshot stays stable.
  const memo = useRef<{ view: GameState; selector: unknown; value: T } | null>(null);
  const getSnapshot = useCallback(() => {
    const view = controller.getView(who);
    const prev = memo.current;
    if (prev && prev.view === view && prev.selector === selector) return prev.value;
    const next = selector(view);
    const value = prev && isEqual(prev.value, next) ? prev.value : next;
    memo.current = { view, selector, value };
    return value;
  }, [controller, who, selector, isEqual]);
  return useMatchSnapshot(getSnapshot);
}

/** `seat`'s legal intents (the viewer's by default), computed once per state. */
export function useLegalIntents(seat?: Seat): readonly IntentInput[] {
  const store = useStore();
  const who = seat ?? store.controller.viewer;
  return useMatchSnapshot(useCallback(() => store.legalIntents(who), [store, who]));
}

/** Send an intent; a rejected one comes back as `{ ok: false, error }`. */
export function useDispatch(): (intent: IntentInput) => DispatchResult {
  const { controller } = useStore();
  return useCallback((intent: IntentInput) => controller.dispatch(intent), [controller]);
}

export interface UndoRedo {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  undo(): boolean;
  redo(): boolean;
}

/** Undo and redo of the viewer's steps, with flags that follow the match. */
export function useUndoRedo(): UndoRedo {
  const { controller } = useStore();
  const canUndo = useMatchSnapshot(useCallback(() => controller.canUndo(), [controller]));
  const canRedo = useMatchSnapshot(useCallback(() => controller.canRedo(), [controller]));
  return useMemo(
    () => ({
      canUndo,
      canRedo,
      undo: () => controller.undo(),
      redo: () => controller.redo(),
    }),
    [controller, canUndo, canRedo],
  );
}

/** The timeline steps after the baseline and the current applied position. */
export function useHistory(): MatchHistory {
  const { controller } = useStore();
  return useMatchSnapshot(useCallback(() => controller.getHistory(), [controller]));
}

/**
 * The applied intents and their events, oldest first. The full events, hidden
 * cards included: format them for a seat with `formatEvents` before showing.
 */
export function useLog(): readonly LogEntry[] {
  const { controller } = useStore();
  return useMatchSnapshot(useCallback(() => controller.getLog(), [controller]));
}

/**
 * The pending decision as `seat` (the viewer by default) sees it: its options
 * only when `seat` decides. Null when nothing is pending.
 */
export function usePendingDecision(seat?: Seat): PendingDecision | null {
  return useMatchSelector((view) => view.pendingDecision, { seat, isEqual: sameDecision });
}

/**
 * Each projection copies the pending decision, but a decision never changes
 * under its id: the same id (for the same seat) is the same decision. Its
 * options and hidden-source params still depend on the viewing seat, so a
 * switch of seat must not keep the other seat's projection.
 */
function sameDecision(a: PendingDecision | null, b: PendingDecision | null): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  return (
    a.id === b.id &&
    a.seat === b.seat &&
    a.kind === b.kind &&
    a.options.length === b.options.length &&
    a.options.every((option, index) => Object.is(option, b.options[index])) &&
    JSON.stringify(a.params) === JSON.stringify(b.params)
  );
}

/** A bot is choosing (or about to play) its move: for the "thinking…" indicator. */
export function useBotThinking(): boolean {
  const { controller } = useStore();
  return useMatchSnapshot(useCallback(() => controller.isBotThinking(), [controller]));
}

/** Prazo (epoch ms) do pedido de jogada em andamento, para a contagem na UI. */
export function useBotDeadline(): number | null {
  const { controller } = useStore();
  return useMatchSnapshot(useCallback(() => controller.getBotDeadline(), [controller]));
}

/** The auto resolve countdown in progress, or null (#1296). */
export function useAutoPass(): AutoPass | null {
  const { controller } = useStore();
  return useMatchSnapshot(useCallback(() => controller.getAutoPass(), [controller]));
}

/** The last bot failure (an illegal move, a worker error) or null. */
export function useBotError(): Error | null {
  const { controller } = useStore();
  return useMatchSnapshot(useCallback(() => controller.getBotError(), [controller]));
}
