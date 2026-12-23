"use client";

/**
 * The chain panel (#116, #474, #537). It shows the items on the chain (top
 * first), who has Priority or Focus, the chain state (Open/Closed,
 * Neutral/Showdown) and, while the chain holds something, the primary button.
 * The button is derived only from the `legalIntents` of the seat the screen
 * plays: passPriority ("Resolve" when the pass lets the top item resolve, "Pass"
 * otherwise; see `useMainAction`),
 * passFocus ("Pass Focus") or endTurn ("End Turn").
 *
 * Desktop: it sits in the side column. The status lines come first, then the
 * Resolve/Pass button, the large top card with the cards under it fanned
 * behind, then a strip of 36x50 thumbnails in chain order. In the Center
 * position (#1445) the list itself shows the top card at the panel's width,
 * "Resolves next" and its owner, then one row per item left.
 *
 * Phones: a compact floating card over the table (never a modal), with its
 * own Resolve/Pass button. It only appears while the chain holds something.
 * The state lines wrap instead of truncating. Tapping the card opens the item
 * list; it starts closed so the board stays visible, and the card itself
 * names the top item.
 *
 * Which seat the screen plays comes from outside (the hot-seat of #123); "You" is that seat.
 */

import { useCallback, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useResponseWindow } from "./response-window-context";
import type {
  CardDefinitionMap,
  CardInstanceId,
  ChainItem,
  IntentInput,
  Seat,
} from "@/lib/sim/engine";
import {
  useAutoPass,
  useDispatch,
  useLegalIntents,
  useMatchController,
  usePendingDecision,
  useView,
} from "@/lib/sim/client/react";
import { chainChoices, locationLabel, type AutoPass } from "@/lib/sim/client";
import { findCatalogCard } from "@/lib/sim/cards";
import { CardImage, ViewCardButton } from "@/components/cards";
import { catalogPreview } from "@/components/cards/catalog-preview";
import { TargetArrow } from "./TargetArrow";
import { decisionLayout } from "./decision-layout";
import styles from "./chain-panel.module.css";
import { useOpponentName } from "./opponent-name";
import { useBeacon, useFocusSpotlight } from "@/components/focus/focus-context";
import { useMainButtonDesktop, useMainButtonPosition } from "./use-main-button-position";
import positionStyles from "./main-action-positions.module.css";
import { ShortcutKey } from "./ShortcutKey";
import { AutoPassTimer } from "./AutoPassTimer";
import { shortcutAriaKeys } from "./shortcuts";

export interface ChainPanelProps {
  /** The seat the screen plays now: "You" in the copy. */
  readonly seat: Seat;
  readonly defs: CardDefinitionMap;
}

type MainAction = Extract<IntentInput, { type: "passPriority" | "passFocus" | "endTurn" }>;

const LABELS: Readonly<Record<MainAction["type"], string>> = {
  passPriority: "Pass",
  passFocus: "Pass Focus",
  endTurn: "End Turn",
};

function isMainAction(intent: IntentInput): intent is MainAction {
  return intent.type === "passPriority" || intent.type === "passFocus" || intent.type === "endTurn";
}

/** The key that triggers an available main action, or null when it cannot fire. */
function actionShortcut(intent: MainAction | undefined): "main" | "endTurn" | null {
  if (intent === undefined) return null;
  return intent.type === "endTurn" ? "endTurn" : "main";
}

/**
 * Where the primary action sits (#537): the chain, the showdown prompt, the
 * action column, or — in the Center layout (#1294) — the band between the
 * battlefields and the player's zone.
 */
export type ActionPlace = "column" | "chain" | "showdown" | "band";

/** Slots that can host the one primary action (#1295). */
export type ChainActionPlace = ActionPlace | "side" | "hand" | "table" | "center-mobile";

/**
 * Whether `seat`'s pass of Priority reads "Resolve" rather than "Pass".
 * 339.1: once every other player has passed in sequence, this pass resolves
 * the top item. #594 (spec §7, as in the RiftAtlas): while the owner of the
 * top item holds Priority, the owner's pass is "Resolve" too; the owner does
 * not answer their own item and lets it resolve unless the other player
 * responds. "Pass" stays for passing over the other player's item.
 */
export function passResolves(
  chain: {
    readonly items: readonly Pick<ChainItem, "controller">[];
    readonly priority: Seat | null;
    readonly passes: readonly Seat[];
  },
  seat: Seat,
): boolean {
  const top = chain.items[chain.items.length - 1];
  if (top === undefined) return false;
  if (chain.passes.some((other) => other !== seat)) return true;
  return top.controller === seat && chain.priority === seat;
}

/**
 * The primary action and where it sits (#537, spec §7). It lives in one place
 * at a time, next to what it decides: on the chain panel while the chain holds
 * something ("Resolve" once the other player has passed or while its owner
 * holds Priority, "Pass" otherwise), on the
 * showdown prompt beside the contested battlefield while a Showdown is open
 * ("Pass Focus"), and in the action column otherwise ("End Turn").
 */
export function useMainAction(seat: Seat) {
  const view = useView(seat);
  const intents = useLegalIntents(seat);
  const count = view.chain.items.length;
  const over = view.status.kind === "finished";
  const intent = intents.find(isMainAction);
  const kind: MainAction["type"] =
    intent?.type ?? (count > 0 ? "passPriority" : view.showdown ? "passFocus" : "endTurn");
  const place: ActionPlace = over
    ? "column"
    : count > 0
      ? "chain"
      : view.showdown !== null
        ? "showdown"
        : "column";
  const resolves = kind === "passPriority" && passResolves(view.chain, seat);
  return { intent, kind, place, over, label: resolves ? "Resolve" : LABELS[kind] };
}

/**
 * The primary turn/chain action (End Turn, Pass, Resolve, Pass Focus). Each
 * place renders it; only the place `useMainAction` names shows the button.
 * The column keeps its empty dock, so the board does not shift.
 */
/** The click-the-table warning shared with the Chain panel / action column. */
interface TableActionNotice {
  readonly text: string;
  readonly fallback: boolean;
}

const EMPTY_TABLE_NOTICE: TableActionNotice = { text: "", fallback: false };

interface TableNoticeStore {
  state: TableActionNotice;
  listeners: Set<() => void>;
}

const tableNoticeStores = new WeakMap<object, TableNoticeStore>();

function tableNoticeStore(controller: object): TableNoticeStore {
  let store = tableNoticeStores.get(controller);
  if (store === undefined) {
    store = { state: EMPTY_TABLE_NOTICE, listeners: new Set() };
    tableNoticeStores.set(controller, store);
  }
  return store;
}

function publishTableNotice(controller: object, next: TableActionNotice): void {
  const store = tableNoticeStore(controller);
  if (store.state.text === next.text && store.state.fallback === next.fallback) return;
  store.state = next;
  for (const listener of [...store.listeners]) listener();
}

function subscribeTableNotice(controller: object, listener: () => void): () => void {
  const store = tableNoticeStore(controller);
  store.listeners.add(listener);
  return () => {
    store.listeners.delete(listener);
  };
}

function useTableNotice(controller: object): TableActionNotice {
  const subscribe = useCallback(
    (listener: () => void) => subscribeTableNotice(controller, listener),
    [controller],
  );
  return useSyncExternalStore(
    subscribe,
    () => tableNoticeStore(controller).state,
    () => EMPTY_TABLE_NOTICE,
  );
}

interface NoticePlacement {
  readonly left: number;
  readonly top: number;
  readonly fallback: boolean;
}

/**
 * #1295: the click-the-table warning. Its width follows the text; it first
 * looks for a free spot inside the battlefields (bottom, between the arts,
 * top, then a scan) and only falls back to the Chain band on phones or the
 * action column on desktop when the board is full. It is never hidden.
 */
function TableActionPill({
  controller,
  text,
  shortcut,
  autoPass,
  seq,
  desktop,
}: {
  readonly controller: object;
  readonly text: string;
  readonly shortcut: "main" | "endTurn" | "hold" | null;
  readonly autoPass: AutoPass | null;
  readonly seq: number;
  readonly desktop: boolean;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLSpanElement>(null);
  const [placement, setPlacement] = useState<NoticePlacement | null>(null);
  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    const pill = pillRef.current;
    if (wrap === null || pill === null) return;
    let frame: number | null = null;
    const measure = () => {
      const wrapRect = wrap.getBoundingClientRect();
      const unscaledWidth = wrap.clientWidth;
      const unscaledHeight = wrap.clientHeight;
      const width = pill.offsetWidth;
      const height = pill.offsetHeight;
      if (
        wrapRect.width < 1 ||
        wrapRect.height < 1 ||
        unscaledWidth < 1 ||
        unscaledHeight < 1 ||
        width < 1 ||
        height < 1
      ) {
        return;
      }
      // The board is a scaled canvas on desktop (#642): everything is measured
      // in the layout's unscaled pixels so the warning places and scales with it.
      const scale = wrapRect.width / unscaledWidth;
      const host = wrap.parentElement;
      const blocked: { left: number; top: number; right: number; bottom: number }[] = [];
      if (host !== null) {
        const targets = host.querySelectorAll<HTMLElement>(
          '[data-area="battlefield"] [data-card-id], [data-area="battlefield"] [data-bf-art], [data-area="battlefield"] header, [data-testid="battlefield-might"]',
        );
        for (const target of targets) {
          if (target.getClientRects().length === 0) continue;
          const rect = target.getBoundingClientRect();
          if (rect.width < 1 || rect.height < 1) continue;
          blocked.push({
            left: (rect.left - wrapRect.left) / scale,
            top: (rect.top - wrapRect.top) / scale,
            right: (rect.right - wrapRect.left) / scale,
            bottom: (rect.bottom - wrapRect.top) / scale,
          });
        }
      }
      const overlaps = (left: number, top: number) =>
        blocked.some(
          (rect) =>
            Math.min(left + width, rect.right) - Math.max(left, rect.left) > 1 &&
            Math.min(top + height, rect.bottom) - Math.max(top, rect.top) > 1,
        );
      const pad = 8;
      const centre = (unscaledWidth - width) / 2;
      const candidates: [number, number][] = [
        [centre, unscaledHeight - pad - height],
        [centre, (unscaledHeight - height) / 2],
        [centre, pad],
        [pad, unscaledHeight - pad - height],
        [unscaledWidth - pad - width, unscaledHeight - pad - height],
        [pad, pad],
        [unscaledWidth - pad - width, pad],
        [centre, Math.round(unscaledHeight * 0.35 - height / 2)],
        [centre, Math.round(unscaledHeight * 0.65 - height / 2)],
      ];
      const xs = [pad, centre, unscaledWidth - pad - width];
      for (let y = pad; y <= unscaledHeight - pad - height; y += 6) {
        for (const x of xs) candidates.push([x, y]);
      }
      let chosen: { left: number; top: number } | null = null;
      for (const [rawLeft, rawTop] of candidates) {
        const left = Math.max(0, Math.min(rawLeft, unscaledWidth - width));
        const top = Math.max(0, Math.min(rawTop, unscaledHeight - height));
        if (left < 0 || top < 0 || left + width > unscaledWidth || top + height > unscaledHeight) {
          continue;
        }
        if (overlaps(left, top)) continue;
        chosen = { left, top };
        break;
      }
      const next: NoticePlacement =
        chosen === null
          ? { left: 0, top: 0, fallback: true }
          : { left: chosen.left, top: chosen.top, fallback: false };
      setPlacement((previous) =>
        previous !== null &&
        previous.left === next.left &&
        previous.top === next.top &&
        previous.fallback === next.fallback
          ? previous
          : next,
      );
      publishTableNotice(controller, { text, fallback: next.fallback });
    };
    const schedule = () => {
      if (typeof requestAnimationFrame !== "function") {
        measure();
        return;
      }
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        measure();
      });
    };
    const host = wrap.parentElement;
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => schedule());
    observer?.observe(pill);
    if (host !== null) {
      observer?.observe(host);
      host.addEventListener("transitionend", schedule);
      host.addEventListener("animationend", schedule);
    }
    window.addEventListener("resize", schedule);
    schedule();
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("resize", schedule);
      if (host !== null) {
        host.removeEventListener("transitionend", schedule);
        host.removeEventListener("animationend", schedule);
      }
      publishTableNotice(controller, EMPTY_TABLE_NOTICE);
    };
  }, [controller, text, shortcut, seq, desktop]);
  const visible = placement !== null && !placement.fallback;
  return (
    <div ref={wrapRef} className={positionStyles.tablePillWrap}>
      <span
        ref={pillRef}
        className={positionStyles.tablePill}
        data-testid={visible ? "table-action-pill" : undefined}
        data-action-hard={visible ? "true" : undefined}
        style={{
          left: placement?.left ?? 0,
          top: placement?.top ?? 0,
          visibility: visible ? "visible" : "hidden",
        }}
      >
        <span className={positionStyles.tablePillText}>{text}</span>
        {shortcut === null ? null : <ShortcutKey shortcut={shortcut} />}
        {autoPass === null ? null : <AutoPassTimer autoPass={autoPass} />}
      </span>
    </div>
  );
}

interface ActionLockStore {
  shown: string | null;
  until: number;
  timer: ReturnType<typeof setTimeout> | null;
  listeners: Set<() => void>;
}

const lockStores = new WeakMap<object, ActionLockStore>();

function lockStore(controller: object): ActionLockStore {
  let store = lockStores.get(controller);
  if (store === undefined) {
    store = { shown: null, until: 0, timer: null, listeners: new Set() };
    lockStores.set(controller, store);
  }
  return store;
}

function lockUntil(controller: object): number {
  return lockStore(controller).until;
}

function lockIsActive(controller: object): boolean {
  return Date.now() < lockUntil(controller);
}

function notifyLock(controller: object): void {
  for (const listener of [...lockStore(controller).listeners]) listener();
}

/** Extends the shared 500ms lock and re-renders every subscribed action. */
function lockFor(controller: object, ms: number): void {
  const store = lockStore(controller);
  store.until = Math.max(store.until, Date.now() + ms);
  if (store.timer !== null) clearTimeout(store.timer);
  store.timer = setTimeout(
    () => {
      store.timer = null;
      notifyLock(controller);
    },
    Math.max(0, store.until - Date.now()),
  );
  notifyLock(controller);
}

function noteShownAction(controller: object, key: string): void {
  const store = lockStore(controller);
  if (store.shown !== null && store.shown !== key) lockFor(controller, 500);
  store.shown = key;
}

function subscribeLock(controller: object, listener: () => void): () => void {
  const store = lockStore(controller);
  store.listeners.add(listener);
  return () => {
    store.listeners.delete(listener);
  };
}

/** The shared 500ms lock of the one primary action (#1294, #1295). */
function useActionLocked(controller: object): boolean {
  const subscribe = useCallback(
    (listener: () => void) => subscribeLock(controller, listener),
    [controller],
  );
  return useSyncExternalStore(
    subscribe,
    () => lockIsActive(controller),
    () => false,
  );
}

/** True while a modal/overlay owns the screen (Setup, preview, dialog, decision). */
function modalOpen(): boolean {
  if (typeof document === "undefined") return false;
  return (
    document.querySelector(
      '[role="dialog"], [data-testid="setup-backdrop"], [data-testid="card-preview-backdrop"]',
    ) !== null
  );
}

/**
 * The primary action button in every position (#1294, #1295). Only the place
 * the active position names renders it, so one `chain-action` exists on
 * screen. The 500ms lock on action changes and after a successful click is
 * shared by all positions through the controller.
 */
export function ChainAction({
  seat,
  place = "column",
}: {
  readonly seat: Seat;
  readonly place?: ChainActionPlace;
}) {
  const position = useMainButtonPosition();
  const desktop = useMainButtonDesktop();
  const controller = useMatchController();
  const action = useMainAction(seat);
  const view = useView(seat);
  const intents = useLegalIntents(seat);
  const dispatch = useDispatch();
  const decision = usePendingDecision(seat);
  const response = useResponseWindow();
  const spotlight = useFocusSpotlight();
  const tableNotice = useTableNotice(controller);
  const locked = useActionLocked(controller);
  const [error, setError] = useState<string | null>(null);
  const pointerRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const pointerOkRef = useRef(true);

  const over = view.status.kind === "finished" || action.over;
  const windowOpen = response?.window ?? null;
  const decisionMine = decision !== null && decision.seat === seat;
  const decisionAny = decision !== null;
  const ownsAction =
    view.turn.turnPlayer === seat || view.chain.priority === seat || view.showdown?.focus === seat;
  const waiting =
    !over &&
    action.intent === undefined &&
    (decision === null ? !ownsAction : decision.seat !== seat);
  const playableOrMovable = intents.some(
    (intent) =>
      intent.type === "playCard" || intent.type === "hide" || intent.type === "standardMove",
  );
  const bandGold =
    position === "center" &&
    desktop &&
    place === "band" &&
    action.kind === "endTurn" &&
    action.intent !== undefined &&
    !playableOrMovable &&
    !decisionMine;

  const classicOwns =
    position === "classic" && (place === "column" || place === "chain" || place === "showdown");
  const classicSuppressed =
    place !== "column" && action.place === place && !action.intent && decision?.seat === seat;
  const classicVisible = classicOwns && action.place === place && !over && !classicSuppressed;

  type Variant =
    | "classic"
    | "band"
    | "center-mobile"
    | "side"
    | "hand"
    | "table-click"
    | "table-endturn"
    | "table-respond"
    | "table-dock";
  let variant: Variant | null = null;
  if (position === "classic") {
    if (classicVisible) variant = "classic";
  } else if (position === "center") {
    if (desktop) {
      if (place === "band" && !over) variant = "band";
    } else if (place === "center-mobile" && !over) {
      variant = "center-mobile";
    }
  } else if (position === "side") {
    if (place === "column" && !over) variant = "side";
  } else if (position === "hand") {
    if (place === "hand" && !over) variant = "hand";
  } else if (position === "table") {
    if (!over) {
      if (place === "column") {
        if (windowOpen !== null) variant = "table-respond";
        else if (action.kind === "endTurn") variant = "table-endturn";
        else variant = "table-dock";
      } else if (place === "table") {
        if (windowOpen === null && action.kind !== "endTurn") variant = "table-click";
      }
    } else if (place === "column") {
      variant = "table-dock";
    }
  }

  // Displayed text of the one action (#1294 band, #1295 every position).
  const respond = windowOpen !== null;
  // #1296: while Auto resolve counts down, the Resolve button is the countdown
  // itself ("Hold" or "Resolving"), in the same place and with the same size.
  const pending = useAutoPass();
  const autoPass = !respond && !over && action.kind === "passPriority" ? pending : null;
  const holding = autoPass?.kind === "hold";
  const resolving = autoPass?.kind === "resolving";
  const label = autoPass === null ? action.label : holding ? "Hold" : "Resolving";
  const kind = holding ? "hold" : resolving ? "resolving" : action.kind;
  // Hold is never swallowed by the shared lock: the player has the whole window.
  const lockShown = autoPass === null && locked;
  const newText = respond ? "Respond…" : waiting ? "Waiting" : label;
  const displayText =
    variant === "table-click"
      ? label
      : variant === "classic"
        ? respond && place === "chain"
          ? "Respond…"
          : label
        : variant === "table-dock" || variant === null
          ? null
          : newText;

  const activeKey =
    variant !== null &&
    variant !== "table-dock" &&
    displayText !== "Respond…" &&
    !(variant === "classic" && !classicVisible)
      ? displayText
      : null;
  useLayoutEffect(() => {
    if (activeKey === null) return;
    noteShownAction(controller, activeKey);
  }, [activeKey, controller]);

  const runAction = (event?: { preventDefault(): void }) => {
    if (autoPass !== null) {
      // Stopping is always safe, so it skips the lock; "Resolving" takes no click.
      if (holding) controller.holdAutoResolve();
      return;
    }
    const { intent } = action;
    if (!intent) return;
    if (lockIsActive(controller)) {
      event?.preventDefault();
      return;
    }
    const result = dispatch(intent);
    if (result.ok) lockFor(controller, 500);
    setError(result.ok ? null : result.error.message);
  };

  // #1296: waiting is the normal path during Hold and Resolving, so no "press here" glow.
  const cuedActive =
    variant !== null &&
    variant !== "table-dock" &&
    !over &&
    autoPass === null &&
    action.intent !== undefined &&
    spotlight !== null &&
    spotlight.yours &&
    (variant === "band" || variant === "center-mobile" || variant === "side" || variant === "hand");
  const classicBeaconActive =
    variant === "classic" &&
    !over &&
    autoPass === null &&
    action.intent !== undefined &&
    spotlight !== null &&
    spotlight.yours;
  const beacon = useBeacon(cuedActive || classicBeaconActive, spotlight?.key ?? null);

  const shortcut = holding
    ? "hold"
    : resolving || action.intent === undefined
      ? null
      : actionShortcut(action.intent);
  const timer = autoPass === null ? null : <AutoPassTimer autoPass={autoPass} />;

  // Classic (#537, #578): the existing places and rules, plus the shared lock.
  if (variant === "classic") {
    if (respond && place === "chain") {
      return (
        <div className={styles.actionDock} data-testid="chain-dock" data-place={place}>
          <button
            type="button"
            className={styles.action}
            data-testid="chain-action"
            data-kind="respond"
            data-place={place}
            data-respond="true"
            aria-haspopup="dialog"
            aria-expanded={response?.open}
            onClick={() => response?.reopen()}
          >
            Respond…
          </button>
        </div>
      );
    }
    const { intent } = action;
    return (
      <div className={styles.actionDock} data-testid="chain-dock" data-place={place}>
        <button
          type="button"
          className={styles.action}
          data-testid="chain-action"
          data-kind={kind}
          data-place={place}
          data-cued={classicBeaconActive ? "true" : undefined}
          data-beacon={beacon ? "true" : undefined}
          data-locked={lockShown ? "true" : undefined}
          aria-disabled={lockShown || resolving ? true : undefined}
          aria-keyshortcuts={shortcut === null ? undefined : shortcutAriaKeys(shortcut)}
          disabled={!intent}
          onClick={(event) => runAction(event)}
        >
          {label}
          {shortcut === null ? null : <ShortcutKey shortcut={shortcut} />}
          {timer}
        </button>
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
      </div>
    );
  }

  // Center desktop band (#1294): unchanged, now sharing the lock.
  if (variant === "band") {
    const { intent } = action;
    return (
      <div className={styles.actionDock} data-testid="chain-dock" data-place="band">
        <button
          type="button"
          className={styles.action}
          data-testid="chain-action"
          data-kind={respond ? "respond" : kind}
          data-place="band"
          data-gold={bandGold ? "true" : undefined}
          data-waiting={waiting && !respond ? "true" : undefined}
          data-locked={!respond && lockShown ? "true" : undefined}
          data-cued={cuedActive ? "true" : undefined}
          data-beacon={beacon ? "true" : undefined}
          data-respond={respond ? "true" : undefined}
          aria-haspopup={respond ? "dialog" : undefined}
          aria-expanded={respond ? response?.open : undefined}
          aria-keyshortcuts={shortcut === null ? undefined : shortcutAriaKeys(shortcut)}
          disabled={respond ? false : !intent}
          aria-disabled={!respond && (lockShown || resolving) ? true : undefined}
          onClick={(event) => {
            if (respond) {
              response?.reopen();
              return;
            }
            runAction(event);
          }}
        >
          {newText}
          {shortcut === null ? null : <ShortcutKey shortcut={shortcut} />}
          {timer}
        </button>
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
      </div>
    );
  }

  // Side column, beside the hand and the phone Center card share the same
  // button grammar; only size and position change by place/device.
  if (variant === "side" || variant === "hand" || variant === "center-mobile") {
    const { intent } = action;
    const placeValue = variant;
    return (
      <div
        className={styles.actionDock}
        data-testid="chain-dock"
        data-place={placeValue}
        data-moved={respond ? "chain" : undefined}
      >
        <button
          type="button"
          className={styles.action}
          data-testid="chain-action"
          data-kind={respond ? "respond" : kind}
          data-place={placeValue}
          data-gold={bandGold ? "true" : undefined}
          data-waiting={waiting && !respond ? "true" : undefined}
          data-locked={!respond && lockShown ? "true" : undefined}
          data-cued={cuedActive ? "true" : undefined}
          data-beacon={beacon ? "true" : undefined}
          data-respond={respond ? "true" : undefined}
          aria-haspopup={respond ? "dialog" : undefined}
          aria-expanded={respond ? response?.open : undefined}
          aria-keyshortcuts={shortcut === null ? undefined : shortcutAriaKeys(shortcut)}
          disabled={respond ? false : !intent}
          aria-disabled={!respond && (lockShown || resolving) ? true : undefined}
          onClick={(event) => {
            if (respond) {
              response?.reopen();
              return;
            }
            runAction(event);
          }}
        >
          {newText}
          {shortcut === null ? null : <ShortcutKey shortcut={shortcut} />}
          {timer}
        </button>
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
      </div>
    );
  }

  // Table position, End Turn / Respond stay buttons in the action column.
  if (variant === "table-endturn" || variant === "table-respond") {
    const { intent } = action;
    const isRespond = variant === "table-respond";
    return (
      <div
        className={styles.actionDock}
        data-testid="chain-dock"
        data-place="table"
        data-moved={isRespond ? "chain" : undefined}
      >
        <button
          type="button"
          className={styles.action}
          data-testid="chain-action"
          data-kind={isRespond ? "respond" : action.kind}
          data-place="table"
          data-gold={bandGold ? "true" : undefined}
          data-locked={!isRespond && locked ? "true" : undefined}
          data-respond={isRespond ? "true" : undefined}
          aria-haspopup={isRespond ? "dialog" : undefined}
          aria-expanded={isRespond ? response?.open : undefined}
          aria-keyshortcuts={shortcut === null ? undefined : shortcutAriaKeys(shortcut)}
          disabled={isRespond ? false : !intent}
          aria-disabled={!isRespond && locked ? true : undefined}
          onClick={(event) => {
            if (isRespond) {
              response?.reopen();
              return;
            }
            runAction(event);
          }}
        >
          {isRespond ? "Respond…" : action.label}
          {shortcut === null ? null : <ShortcutKey shortcut={shortcut} />}
        </button>
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
      </div>
    );
  }

  if (variant === "table-dock") {
    const showNotice =
      tableNotice.fallback && tableNotice.text !== "" && (desktop || view.chain.items.length === 0);
    return (
      <div
        className={styles.actionDock}
        data-testid="chain-dock"
        data-moved={action.place}
        data-place="table"
      >
        {showNotice ? (
          <p
            className={positionStyles.tableActionFallback}
            data-testid="table-action-pill"
            data-action-hard="true"
          >
            {tableNotice.text}
          </p>
        ) : null}
      </div>
    );
  }

  // Table position: click an empty spot on the battlefields (#1295). The
  // hotspot is the accessible button (same name as the action); cards, units,
  // runes, battlefield art and headers stay pickable above it. Drags, long
  // presses and any open modal/decision never resolve.
  if (variant === "table-click") {
    const { intent } = action;
    const top = view.chain.items[view.chain.items.length - 1];
    const topCard = top?.sourceId ? view.cards[top.sourceId] : undefined;
    const topName = topCard ? (controller.defs[topCard.defId]?.name ?? "Unknown card") : null;
    const item = topName ?? "the Chain";
    const verb =
      action.kind === "passFocus"
        ? "pass Focus"
        : action.label === "Resolve"
          ? `resolve ${item}`
          : "pass";
    const word = desktop ? "Click" : "Tap";
    const pillText = holding
      ? `Resolving ${item} · ${word.toLowerCase()} to hold`
      : resolving
        ? `Resolving ${item}`
        : `${word} the table to ${verb}`;
    const blocked = () =>
      modalOpen() || decisionAny || view.status.kind === "finished" || windowOpen !== null;
    return (
      <>
        <button
          type="button"
          className={positionStyles.tableHot}
          data-testid="chain-action"
          data-kind={kind}
          data-place="table"
          data-hotspot="true"
          data-locked={lockShown ? "true" : undefined}
          aria-label={label}
          aria-keyshortcuts={shortcut === null ? undefined : shortcutAriaKeys(shortcut)}
          disabled={!intent}
          aria-disabled={lockShown || resolving ? true : undefined}
          onPointerDown={(event) => {
            if (event.pointerType === "mouse" && event.button !== 0) return;
            pointerRef.current = { x: event.clientX, y: event.clientY, t: Date.now() };
            pointerOkRef.current = true;
          }}
          onPointerMove={(event) => {
            const start = pointerRef.current;
            if (start === null) return;
            if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) {
              pointerOkRef.current = false;
            }
          }}
          onPointerUp={(event) => {
            const start = pointerRef.current;
            if (start === null) return;
            if (
              Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8 ||
              Date.now() - start.t >= 500
            ) {
              pointerOkRef.current = false;
            }
            pointerRef.current = null;
          }}
          onPointerCancel={() => {
            pointerRef.current = null;
            pointerOkRef.current = false;
          }}
          onClick={(event) => {
            if (blocked()) return;
            if (intent === undefined) return;
            if (event.detail !== 0) {
              if (!pointerOkRef.current) {
                pointerOkRef.current = true;
                return;
              }
            }
            runAction(event);
          }}
        />
        <TableActionPill
          controller={controller}
          text={pillText}
          shortcut={shortcut}
          autoPass={autoPass}
          seq={view.seq}
          desktop={desktop}
        />
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
      </>
    );
  }

  // The action column keeps its empty dock so Switch seat and the phase stay
  // put (Center #1294, the other positions #1295). Classic only shows the dock.
  if (place === "column") {
    if (position === "classic") {
      if (over) {
        return (
          <div className={styles.actionDock} data-testid="chain-dock" data-moved={action.place} />
        );
      }
      if (variant === null) {
        return (
          <div className={styles.actionDock} data-testid="chain-dock" data-moved={action.place} />
        );
      }
    }
    if (position === "center" || position === "hand") {
      return (
        <div
          className={styles.actionDock}
          data-testid="chain-dock"
          data-moved={action.place}
          data-center={position === "center" ? "true" : undefined}
        />
      );
    }
  }
  return null;
}

/** The art of an item's source card, or its name on a plain tile. */
function ItemArt({
  name,
  sizes,
  className,
  depth,
  chainSource,
  chainTop,
}: {
  readonly name: string;
  readonly sizes: string;
  readonly className: string | undefined;
  readonly depth?: number;
  /** Marks the element the target arrow starts from. */
  readonly chainSource?: string;
  /** #578: marks the large top card a decision from the chain sits beside. */
  readonly chainTop?: boolean;
}) {
  const art = findCatalogCard(name)?.imageUrl ?? null;
  return (
    <span
      className={className}
      aria-hidden="true"
      data-depth={depth}
      data-chain-source={chainSource}
      data-chain-top={chainTop ? "true" : undefined}
    >
      <CardImage
        src={art}
        sizes={sizes}
        fallback={<span className={styles.artFallback}>{name}</span>}
      />
    </span>
  );
}

/** #1445: below this height the panel has no room for the large card (1280x600). */
const LARGE_CARD_MIN_HEIGHT = 640;

function subscribeResize(listener: () => void): () => void {
  window.addEventListener("resize", listener);
  return () => window.removeEventListener("resize", listener);
}

const hasRoomForCard = () => window.innerHeight >= LARGE_CARD_MIN_HEIGHT;

export function ChainPanel({ seat, defs }: ChainPanelProps) {
  const position = useMainButtonPosition();
  const desktop = useMainButtonDesktop();
  const controller = useMatchController();
  const tableNotice = useTableNotice(controller);
  const view = useView(seat);
  const items = view.chain.items;
  const count = items.length;
  // Phones only: the item list opens on demand (desktop always shows it).
  const [open, setOpen] = useState(false);

  const sheetId = useId();
  const pendingDecision = usePendingDecision(seat);
  const [showArrow, setShowArrow] = useState(true);
  const decisionPending = pendingDecision !== null;
  const over = view.status.kind === "finished";
  const opponentName = useOpponentName();
  const who = (player: Seat | null) =>
    player === null ? "None" : player === seat ? "You" : opponentName;
  const name = (id: CardInstanceId | null | undefined) => {
    const card = id ? view.cards[id] : undefined;
    return card ? (defs[card.defId]?.name ?? "Unknown card") : "Unknown card";
  };
  const sourceName = (item: ChainItem) => (item.sourceId ? name(item.sourceId) : "Game");
  const itemLabel = (item: ChainItem) =>
    item.kind === "ability"
      ? `${sourceName(item)} · ${item.origin === "triggered" ? "Triggered ability" : "Ability"}`
      : name(item.sourceId);
  const targetsOf = (item: ChainItem) => Object.values(item.frame?.targets ?? {}).flat();
  // The targets with each Move's destination (355.4); a paid [Repeat] shows each execution (820.2).
  const battlefields = view.battlefields.map((bf) => ({ id: bf.card, name: name(bf.card) }));
  const targetsText = (item: ChainItem) =>
    chainChoices(item, name, (token) => locationLabel(token, battlefields));
  const newestFirst = [...items].reverse();
  const top = newestFirst[0];
  const under = newestFirst.slice(1, 3);
  const topName = top === undefined ? null : itemLabel(top);
  const priorityHolder = over ? null : view.chain.priority;
  const youAct = priorityHolder === seat || (view.showdown?.focus === seat && !over);
  // #1445: your item that Auto resolve is passing alone never pops in, neither while it
  // counts down, nor while the pass is on its way to the server (online, the view is
  // still the one counted), nor while the opponent holds Priority afterwards.
  const autoPass = useAutoPass();
  const passing = autoPass?.kind === "resolving" ? autoPass.itemId : null;
  const [passedAlone, setPassedAlone] = useState<{ id: string; view: typeof view } | null>(null);
  if (passing !== null && (passedAlone?.id !== passing || passedAlone.view !== view)) {
    setPassedAlone({ id: passing, view });
  }
  const passed =
    passedAlone !== null &&
    passedAlone.id === top?.id &&
    (passedAlone.view === view || priorityHolder !== seat);
  const roomForCard = useSyncExternalStore(subscribeResize, hasRoomForCard, () => true);
  // A decision answered in the rail takes the card's room, as the stage does (#642),
  // and a very low window has no room for even the smallest art.
  const large =
    position === "center" &&
    desktop &&
    roomForCard &&
    top !== undefined &&
    decisionLayout(view, pendingDecision) !== "objects" &&
    (top.controller !== seat || (passing !== top.id && !passed));

  return (
    <section
      className={styles.panel}
      aria-label="Chain"
      data-open={open}
      data-empty={count === 0 ? "true" : undefined}
      data-pending={decisionPending ? "true" : undefined}
      data-main-button={position}
      data-large={large ? "true" : undefined}
    >
      <button
        type="button"
        className={styles.toggle}
        aria-label={open ? "Hide chain" : "Show chain"}
        aria-expanded={open}
        aria-controls={sheetId}
        onClick={() => setOpen(!open)}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          width="12"
          height="12"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
        >
          {open ? <path d="m6 9 6 6 6-6" /> : <path d="m6 15 6-6 6 6" />}
        </svg>
        <span className={styles.toggleText}>{open ? "Hide chain" : "Show chain"}</span>
      </button>
      {top !== undefined ? (
        <ItemArt
          name={sourceName(top)}
          sizes="36px"
          className={styles.summaryThumb}
          chainSource={top.kind === "card" ? top.id : undefined}
        />
      ) : null}
      <div className={styles.summary}>
        <h2 className={styles.heading}>
          Chain <span className={styles.count}>{count}</span>
        </h2>
        {topName !== null ? (
          decisionPending ? (
            <span className={styles.chip} data-testid="chain-chip">
              Top: {topName}
            </span>
          ) : (
            <span className={styles.summaryName}>{topName}</span>
          )
        ) : null}
        <div className={styles.states}>
          <p
            className={styles.state}
            aria-live="polite"
            data-testid="chain-state"
            data-closed={count > 0 ? "true" : undefined}
          >
            {count > 0 ? "Closed" : "Open"} · {view.showdown ? "Showdown" : "Neutral"}
          </p>
          <p
            className={styles.state}
            aria-live="polite"
            data-testid="chain-priority"
            data-you={youAct ? "true" : undefined}
          >
            {position === "table" && tableNotice.fallback && tableNotice.text !== "" && !desktop ? (
              <span
                className={positionStyles.chainActionNotice}
                data-testid="table-action-pill"
                data-action-hard="true"
              >
                {tableNotice.text}
              </span>
            ) : (
              <>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  width="10"
                  height="10"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  className={styles.stateIcon}
                >
                  {youAct ? (
                    <>
                      <circle cx="12" cy="12" r="9" />
                      <path d="M12 7v5l3 2" />
                    </>
                  ) : (
                    <path d="m5 12 5 5 9-10" />
                  )}
                </svg>
                <span>Priority: {who(priorityHolder)}</span>
                {view.showdown && !over && (
                  <span className={styles.focus}> · Focus: {who(view.showdown.focus)}</span>
                )}
              </>
            )}
          </p>
        </div>
      </div>
      <div className={styles.resolve}>
        <ChainAction seat={seat} place="chain" />
      </div>
      {top !== undefined ? (
        <div className={styles.stage} aria-hidden="true">
          <div className={styles.stageCards}>
            {under
              .slice()
              .reverse()
              .map((item, index) => (
                <ItemArt
                  key={item.id}
                  name={sourceName(item)}
                  sizes="211px"
                  className={`${styles.stageCard} ${styles.stageUnder}`}
                  depth={under.length - index}
                />
              ))}
            <ItemArt
              name={sourceName(top)}
              sizes="211px"
              className={styles.stageCard}
              chainSource={top.kind === "card" ? top.id : undefined}
              chainTop
            />
          </div>
          <div className={styles.stageText}>
            <strong>{topName}</strong>
            <span>
              {who(top.controller)}
              {targetsText(top) === "" ? "" : ` → ${targetsText(top)}`}
            </span>
          </div>
        </div>
      ) : null}
      <div id={sheetId} className={styles.sheet}>
        {count > 0 ? (
          <ol aria-label="Chain items" className={styles.items}>
            {newestFirst.map((item, index) => {
              const targets = targetsOf(item);
              const big = large && index === 0;
              return (
                <li
                  key={item.id}
                  className={styles.item}
                  title={itemLabel(item)}
                  data-chain-source={item.kind === "card" ? item.id : undefined}
                >
                  {/* #725: the thumbnail is the View action of the item's card. */}
                  {big ? (
                    <div className={styles.largeArt}>
                      <ViewCardButton card={catalogPreview(sourceName(item))}>
                        <ItemArt name={sourceName(item)} sizes="320px" className={styles.thumb} />
                      </ViewCardButton>
                    </div>
                  ) : (
                    <ViewCardButton card={catalogPreview(sourceName(item))}>
                      <ItemArt name={sourceName(item)} sizes="36px" className={styles.thumb} />
                    </ViewCardButton>
                  )}
                  {big ? (
                    <p className={styles.next}>
                      Resolves next{" "}
                      <strong data-you={item.controller === seat ? "true" : undefined}>
                        {who(item.controller)}
                      </strong>
                    </p>
                  ) : null}
                  <span
                    className={styles.itemText}
                    data-you={item.controller === seat ? "true" : undefined}
                  >
                    {index === 0 && <span className={styles.top}>Top</span>}
                    <strong className={styles.source}>{itemLabel(item)}</strong>
                    <span className={styles.controller}>
                      {large ? <span className={styles.srOnly}>Controller: </span> : "Controller: "}
                      {who(item.controller)}
                    </span>
                    <span
                      className={styles.targets}
                      data-repeated={
                        Object.keys(item.frame?.targets ?? {}).some((key) => key.includes("#"))
                          ? "true"
                          : undefined
                      }
                    >
                      Targets: {targets.length ? targetsText(item) : "None"}
                      {targets.length === 0 && targetsText(item) !== ""
                        ? ` · ${targetsText(item)}`
                        : ""}
                    </span>
                  </span>
                  {index === 0 && targets.length > 0 ? (
                    <button
                      type="button"
                      className={styles.targetButton}
                      aria-label={`Show target arrow for ${name(item.sourceId)}`}
                      aria-pressed={showArrow}
                      onClick={() => setShowArrow((show) => !show)}
                    >
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 24 24"
                        width="14"
                        height="14"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                      >
                        <circle cx="12" cy="12" r="8" />
                        <circle cx="12" cy="12" r="1" />
                        <path d="M12 4v3M12 17v3M4 12h3M17 12h3" />
                      </svg>
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ol>
        ) : (
          <p className={styles.muted}>Nothing on the chain.</p>
        )}
      </div>
      <TargetArrow seat={seat} show={showArrow} />
    </section>
  );
}
