"use client";

/**
 * The match table shell: the areas of the board laid out (opponent,
 * battlefields, you, hand, and the panel with chain, decision and turn log),
 * connected to the interactive table. Each area's content comes in its own component later; this one
 * owns the layout, desktop beside and phone stacked. The root exposes the
 * state's `seq` as `data-seq` so E2E runs can tell two states apart.
 */

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { PlayTable } from "@/components/table/PlayTable";
import { CardImage, RulesText, type PreviewCard } from "@/components/cards";
import { visibleCards, type GamePhase, type GameState, type Seat } from "@/lib/sim/engine";
import type { BotLevel } from "@/lib/sim/ai";
import type { RematchView } from "@/lib/sim/online";
import type { SeatCosmetics } from "@/lib/cosmetics";
import type { ConnectionStatus } from "@/lib/sim/online/connection";
import { BotStatus } from "./bot-status";
import { TurnLog, type LogCardRef } from "./turn-log";
import { LogToast } from "./log-toast";
import { MatchNotice, useMatchFeedback } from "./match-feedback";
import { HighlightContext } from "@/components/table/highlight";
import { FeedbackContext } from "@/components/table/feedback";
import { botLevelLabel, type PracticeOpponent } from "./practice-params";
import type { ScoreFeedback } from "@/lib/sim/client/feedback";
import {
  useLegalIntents,
  useLog,
  usePendingDecision,
  useMatchController,
  useRematch,
  useUndoRedo,
  useView,
} from "@/lib/sim/client/react";
import {
  deriveSpotlight,
  showdownBattlefieldName,
  type SpotlightState,
} from "@/lib/sim/client/online/focus-cues";
import { responseSubject } from "@/lib/sim/client/online/response-window";
import { FocusHero, SpotlightChip } from "@/components/focus/Spotlight";
import { FocusSpotlightProvider } from "@/components/focus/focus-context";
import { usePhoneLayout } from "@/components/focus/use-phone-layout";
import { CueProvider, useFocusCueEngine } from "@/components/audio/CueProvider";
import { CueSettingsButton } from "@/components/audio/CueSettings";
import { DecisionHost } from "@/components/table/DecisionHost";
import { PickProvider, usePick } from "@/components/table/pick-interaction";
import { objectBounds, seatToAct, targetSides, type PracticeDecks } from "@/lib/sim/client";
import { ChainAction, ChainPanel } from "@/components/table/ChainPanel";
import { useResponseWindow } from "@/components/table/response-window-context";
import { BattlefieldPrompt } from "@/components/table/BattlefieldPrompt";
import {
  decisionFromChain,
  decisionLayout,
  pickFromHand,
  promptOnTable,
  targetPickSheet,
} from "@/components/table/decision-layout";
import { anchorVars, useAnchorRect } from "@/components/table/use-anchor-rect";
import { useBoardCanvas } from "@/components/table/use-board-canvas";
import { UndoRedoControls } from "./undo-redo";
import { ConcedeControl, MatchLifecycle, type OnlineLifecycle } from "./match-lifecycle";
import {
  DEFAULT_HOT_SEAT_PREFS,
  PracticeControls,
  SEAT_NAMES,
  type HotSeatPrefs,
  type PracticeControlsProps,
} from "./practice-controls";
import { useLeaveGuard } from "@/components/use-leave-guard";
import { activeTip, tipContent, tipContext, type TipId } from "@/lib/sim/client/onboarding-tips";
import {
  markTipSeen,
  parseSeenTips,
  replayTips,
  seenTipsRaw,
  SEEN_TIPS_EVENT,
} from "@/lib/sim/client/onboarding-store";
import { OnboardingTip } from "@/components/table/help/OnboardingTip";
import { BoardTextSizeControl } from "@/components/table/BoardTextSizeControl";
import { OfflineStatusBanner } from "@/components/offline/OfflineStatus";
import { HelpDrawer } from "@/components/table/help/HelpDrawer";
import { HelpOverlay } from "@/components/table/help/HelpOverlay";
import {
  OpponentNameProvider,
  possessive,
  useOpponentName,
  type OpponentName,
} from "@/components/table/opponent-name";
import { playerTurnNumber } from "@/lib/sim/client/turn-number";
import styles from "./match-table.module.css";

export interface OnlineTableSlots {
  readonly banners?: React.ReactNode;
  readonly reopen?: React.ReactNode;
  readonly panel?: React.ReactNode;
  readonly lifecycle?: OnlineLifecycle["slots"];
  readonly decision?: React.ReactNode;
}

export interface OnlineTableChrome {
  readonly title: string;
  readonly roomCode: string;
  readonly inviteUrl: string;
  readonly spectatorUrl?: string;
  readonly opponentName: string;
  readonly opponentSeat: Seat;
  readonly connection: ConnectionStatus;
  /** Explicit room/seat error kept by the room screen (e.g. seat replaced in another tab). */
  readonly error?: string | null;
  readonly pendingIntent?: boolean;
  readonly rematch: RematchView;
  readonly onRematch: () => void;
  readonly onLeaveRoom: () => void;
  readonly historyHref?: string;
  readonly lobbyPanel: React.ReactNode;
  readonly slots?: OnlineTableSlots;
}

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const PHASES: Readonly<Record<GamePhase, string>> = {
  awaken: "Awaken",
  beginning: "Beginning",
  channel: "Channel",
  draw: "Draw",
  main: "Main",
  ending: "Ending",
};

/** One line for the header: where the match is. `compact` drops the phase on phones. */
export function matchStatus(
  view: GameState,
  viewer: Seat,
  compact = false,
  opponentName: OpponentName = "Opponent",
): string {
  if (view.status.kind === "finished") return "Game over";
  const { phase, turnPlayer } = view.turn;
  const number = playerTurnNumber(view.turn);
  if (phase === "battlefield") return "Choose battlefield";
  if (phase === "turnOrder") return "Turn order";
  if (phase === "mulligan") return "Mulligan";
  if (phase === "ready") return "Ready to start";
  const who = turnPlayer === viewer ? "Your turn" : `${possessive(opponentName)} turn`;
  return compact
    ? `Turn ${number} · ${who} · ${PHASES[phase]}`
    : `Turn ${number} · ${who} · ${PHASES[phase]} phase`;
}

/** Whose turn it is from `viewer`'s chair, or null outside a played turn. */
export function turnSide(view: GameState, viewer: Seat): "self" | "other" | null {
  if (view.status.kind === "finished") return null;
  const { phase, turnPlayer } = view.turn;
  if (phase === "battlefield" || phase === "turnOrder") return null;
  if (phase === "mulligan" || phase === "ready") return null;
  return turnPlayer === viewer ? "self" : "other";
}

/** The panel's turn block (#503): a title and the line under it. */
export function turnHeading(
  view: GameState,
  viewer: Seat,
  opponentName: OpponentName = "Opponent",
): { readonly title: string; readonly detail: string } {
  if (view.status.kind === "finished") return { title: "Game over", detail: "Match complete" };
  const { phase, turnPlayer } = view.turn;
  const number = playerTurnNumber(view.turn);
  if (phase === "battlefield") return { title: "Battlefields", detail: "Setup" };
  if (phase === "turnOrder") return { title: "Turn order", detail: "Setup" };
  if (phase === "mulligan") return { title: "Mulligan", detail: "Setup" };
  if (phase === "ready") return { title: "Ready to start", detail: "Setup" };
  const who = turnPlayer === viewer ? "Your turn" : `${possessive(opponentName)} turn`;
  return { title: `Turn ${number}`, detail: `${who} · ${PHASES[phase]} phase` };
}

/** The turn in the phone's icon column (#504): "T5", or one short word. */
function shortHeading(title: string): string {
  if (title.startsWith("Turn ")) return `T${title.slice(5)}`;
  if (title === "Game over") return "Over";
  if (title === "Mulligan") return "Mull.";
  if (title === "Battlefields") return "Setup";
  if (title === "Turn order") return "Order";
  return "Ready";
}

/** Where online notices live so they never move or shrink the board (#1029):
 * desktop renders them inside the side panel below its header (no empty strip
 * above the board, #1163); a short landscape header shows them in its free
 * middle; a portrait phone puts them in the existing bottom rail. */
type NoticeSpot = "top" | "header" | "rail";

function useNoticeSpot(): NoticeSpot {
  const [spot, setSpot] = useState<NoticeSpot>("top");
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const portrait = window.matchMedia("(max-width: 899.98px) and (min-height: 501px)");
    const landscape = window.matchMedia("(max-height: 500px) and (min-width: 640px)");
    const update = () => setSpot(portrait.matches ? "rail" : landscape.matches ? "header" : "top");
    update();
    portrait.addEventListener("change", update);
    landscape.addEventListener("change", update);
    return () => {
      portrait.removeEventListener("change", update);
      landscape.removeEventListener("change", update);
    };
  }, []);
  return spot;
}

/** Which first-match tips the player already dismissed, from localStorage. */
function useSeenTips(): ReadonlySet<TipId> {
  const raw = useSyncExternalStore(
    (notify) => {
      window.addEventListener(SEEN_TIPS_EVENT, notify);
      window.addEventListener("storage", notify);
      return () => {
        window.removeEventListener(SEEN_TIPS_EVENT, notify);
        window.removeEventListener("storage", notify);
      };
    },
    seenTipsRaw,
    () => "",
  );
  return useMemo(() => new Set(parseSeenTips(raw)), [raw]);
}

export interface MatchTableProps {
  /** The accessible page heading, e.g. "Practice" or "Tutorial". */
  readonly title?: string;
  /** Where the match came from, e.g. "Seed 1" or "Scenario main-phase". */
  readonly sourceLabel: string;
  /** A deck match shows its source label on phones; a scenario keeps the compact header. */
  readonly sourceKind?: "deck" | "scenario";
  /** Who plays Player 2 (the bot plays it unless this is `hotseat`). */
  readonly vs?: PracticeOpponent;
  readonly onVsChange?: (vs: PracticeOpponent) => void;
  /** The bot's difficulty, shown on the table and chosen in the practice controls. */
  readonly botLevel?: BotLevel;
  readonly onLevelChange?: (level: BotLevel) => void;
  /** "Replay same shuffle" on the result screen (#666): same seed, same opening hands. */
  readonly onRematch?: () => void;
  /** Restart with the same setup (same opening hands). */
  readonly onRestart?: () => void;
  /** Start over with a new seed. */
  readonly onNewGame?: () => void;
  /** A seeded match: its seed and decks, for the practice controls. */
  readonly seeded?: PracticeControlsProps["seeded"];
  readonly onDecksChange?: (decks: PracticeDecks) => void;
  /** Cosméticos por assento e alt art visível (#1019). */
  readonly tableCosmetics?: Partial<Record<Seat, SeatCosmetics>>;
  readonly tableCardArts?: Readonly<Partial<Record<Seat, Readonly<Record<string, string>>>>>;
  /** The hot-seat preferences, kept by the caller across restarts; local state otherwise. */
  readonly prefs?: HotSeatPrefs;
  readonly onPrefsChange?: (prefs: HotSeatPrefs) => void;
  /** Undo/redo buttons and shortcuts; false outside practice mode (F7 online). Default true. */
  readonly undoEnabled?: boolean;
  /** F7 online mode: no hot-seat/undo/bot, remote opponent names, connection banner and leave. */
  readonly online?: OnlineTableChrome;
  /**
   * The guided tutorial (#688): its coach replaces the first-match tips and
   * stays on screen at every size. Leaving keeps the tutorial's progress, so it
   * asks nothing, and there is no concede.
   */
  readonly coach?: React.ReactNode;
}

/**
 * O hot-seat (#123): o assento que a tela joga. Com a troca automática ligada,
 * ele segue `seatToAct` sempre que quem age muda; uma troca manual vale até a
 * próxima mudança de quem age.
 */
function useHotSeat(autoSwitch: boolean) {
  const { viewer } = useMatchController();
  const actor = seatToAct(useView(viewer));
  const [seat, setSeat] = useState<Seat>(() => (autoSwitch ? (actor ?? viewer) : viewer));
  const [followed, setFollowed] = useState<{ actor: Seat | null; auto: boolean }>({
    actor,
    auto: autoSwitch,
  });
  // Estado ajustado no render: a troca acontece no mesmo commit da jogada.
  if (followed.actor !== actor || followed.auto !== autoSwitch) {
    setFollowed({ actor, auto: autoSwitch });
    if (autoSwitch && actor !== null && actor !== seat) setSeat(actor);
  }
  return [seat, setSeat] as const;
}

export function MatchTable({
  title = "Practice",
  sourceLabel,
  sourceKind = "deck",
  vs = "hotseat",
  onVsChange,
  botLevel,
  onLevelChange,
  onRematch,
  onRestart,
  onNewGame,
  seeded,
  onDecksChange,
  prefs: controlledPrefs,
  onPrefsChange,
  tableCosmetics,
  tableCardArts,
  undoEnabled = true,
  online,
  coach,
}: MatchTableProps) {
  const [localPrefs, setLocalPrefs] = useState(DEFAULT_HOT_SEAT_PREFS);
  const prefs = controlledPrefs ?? localPrefs;
  const setPrefs = onPrefsChange ?? setLocalPrefs;
  const { viewer, defs } = useMatchController();
  const onlineMode = online !== undefined;
  const bot = !onlineMode && vs === "bot";
  const opponentLabel: OpponentName = onlineMode ? online.opponentName : bot ? "Bot" : "Opponent";
  const botSeat: Seat = viewer === "p1" ? "p2" : "p1";
  const [handSeat, setSeat] = useHotSeat(prefs.autoSwitch && !bot && !onlineMode);
  // Against the bot and online the screen is always the human's seat.
  const seat = onlineMode ? viewer : bot ? viewer : handSeat;
  const view = useView(seat);
  const legalIntents = useLegalIntents(seat);
  const log = useLog();
  const rematch = useRematch();
  const phoneChrome = usePhoneLayout();
  const noticeSpot = useNoticeSpot();
  const response = useResponseWindow();
  const baseSpotlight = deriveSpotlight({
    seat,
    view,
    legalIntents,
    opponentName: opponentLabel,
    battlefieldName: showdownBattlefieldName(view, defs),
  });
  const responseWindow = response?.window ?? null;
  const spotlight =
    baseSpotlight !== null && responseWindow !== null
      ? {
          ...baseSpotlight,
          hint: `Respond to ${responseSubject(responseWindow.top)} or Pass.`,
          announcement: `${baseSpotlight.title}. ${baseSpotlight.detail} Respond to ${responseSubject(responseWindow.top)} or Pass.`,
        }
      : baseSpotlight;
  const cues = useFocusCueEngine({
    seat,
    view,
    log,
    rematchVotes: rematch.votes,
    opponentName: opponentLabel,
    opponentIsBot: bot,
    reconnecting: online !== undefined && online.connection !== "connected",
  });
  const headerSpotlight = phoneChrome && !onlineMode ? null : spotlight;
  const soundTop = phoneChrome && onlineMode ? <CueSettingsButton /> : null;
  const showPracticeHero =
    !phoneChrome &&
    online === undefined &&
    spotlight !== null &&
    spotlight.status === "turn" &&
    spotlight.chainSize === 0;
  const soundHero = showPracticeHero ? <CueSettingsButton /> : null;
  const soundMenu = !onlineMode && phoneChrome ? <CueSettingsButton /> : null;
  const feedback = useMatchFeedback(seat, opponentLabel);
  const pendingDecision = usePendingDecision(seat);
  const pending = pendingDecision !== null;
  const mobileSheet = useMobileSheet();
  const modalDecision = mobileSheet && pendingDecision !== null && pendingDecision.seat === seat;
  const finished = view.status.kind === "finished";
  const [pointed, setPointed] = useState<LogCardRef | null>(null);
  const highlighted = useMemo(
    () => new Set(pointed && visibleCards(view, seat).has(pointed.ref) ? [pointed.ref] : []),
    [pointed, view, seat],
  );
  // Phone: the log is a sheet opened from the header.
  const [logOpen, setLogOpen] = useState(false);
  // Phone: the practice controls (opponent, decks, seed, restart) live behind
  // "Setup"; on desktop they stay at the top of the panel (#272).
  const [setupOpen, setSetupOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const setupOverlayRef = useRef<HTMLDivElement>(null);
  const setupDialogRef = useRef<HTMLElement>(null);
  const setupCloseRef = useRef<HTMLButtonElement>(null);
  const setupOpener = useRef<HTMLElement | null>(null);
  const setupWasOpen = useRef(false);
  const [selectedPreview, setSelectedPreview] = useState<PreviewCard | null>(null);
  if (finished && menuOpen) setMenuOpen(false);
  // #502: the result opens over the frozen final board and can fold away.
  const [resultMinimized, setResultMinimized] = useState(false);
  if (!finished && resultMinimized) setResultMinimized(false);
  // A live match (mulligan included) is worth protecting: destructive actions
  // ask inline before remounting or leaving (#273).
  const live = view.status.kind !== "finished";
  const playing = live && view.status.kind === "playing";
  // The tutorial saves every step and online resumes by token: neither is guarded.
  const guarded = live && coach === undefined && !onlineMode;
  type PendingLeave =
    | { readonly kind: "action"; readonly confirmLabel: string; readonly run: () => void }
    | { readonly kind: "link"; readonly confirmLabel: string; readonly href: string }
    | { readonly kind: "back"; readonly confirmLabel: string };
  const [leave, setLeave] = useState<PendingLeave | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const wasAsking = useRef(false);
  const ask = (next: PendingLeave) => {
    if (!wasAsking.current && document.activeElement instanceof HTMLElement) {
      opener.current = document.activeElement;
    }
    setLeave(next);
  };
  useEffect(() => {
    if (leave && !wasAsking.current) wasAsking.current = true;
    if (!leave && wasAsking.current) {
      wasAsking.current = false;
      opener.current?.focus();
      opener.current = null;
    }
  }, [leave]);
  const guard = (run: () => void) => {
    if (guarded) ask({ kind: "action", confirmLabel: "Abandon match", run });
    else run();
  };
  const leaveGuard = useLeaveGuard({
    active: guarded,
    fallbackHref: "/play",
    onAttempt: () => ask({ kind: "back", confirmLabel: "Leave match" }),
  });
  const abandon = () => {
    const current = leave;
    setLeave(null);
    if (!current) return;
    if (current.kind === "action") current.run();
    else if (current.kind === "link") leaveGuard.leaveTo(current.href);
    else leaveGuard.leaveBack();
  };
  const guardedVsChange = onVsChange
    ? (next: PracticeOpponent) => guard(() => onVsChange(next))
    : undefined;
  const guardedDecksChange = onDecksChange
    ? (next: PracticeDecks) => guard(() => onDecksChange(next))
    : undefined;
  const guardedRematch = onRematch ? () => guard(onRematch) : undefined;
  const guardedRestart = onRestart ? () => guard(onRestart) : undefined;
  const guardedNewGame = onNewGame ? () => guard(onNewGame) : undefined;
  const protectPlayLink = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (!guarded) return;
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    event.preventDefault();
    ask({ kind: "link", confirmLabel: "Leave match", href: "/play" });
  };
  // #577: Help opens the board overlay; the glossary drawer opens from it.
  const [helpView, setHelpView] = useState<"overlay" | "glossary" | null>(null);
  const helpOpen = helpView !== null;
  const helpOpener = useRef<HTMLElement | null>(null);
  const observeField = useBoardCanvas();
  const openHelp = useCallback(() => {
    helpOpener.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setHelpView("overlay");
  }, []);
  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest('[data-testid="match-header"]')) return;
      setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [menuOpen]);
  // #1041: the Setup sheet is a modal overlay at the root of the table. While
  // it is open every other area of the board is inert (the abandon
  // confirmation stays live above it) and focus moves into the sheet; closing
  // restores focus to the control that opened it, or to Menu when that control
  // was folded away inside the header menu.
  useEffect(() => {
    if (!setupOpen) return;
    const active = document.activeElement;
    setupOpener.current =
      active instanceof HTMLElement &&
      active !== document.body &&
      active !== document.documentElement
        ? active
        : null;
    const overlay = setupOverlayRef.current;
    const main = overlay?.closest<HTMLElement>('[data-testid="match-table"]') ?? null;
    const changed: Array<{
      readonly element: HTMLElement;
      readonly ariaHidden: string | null;
    }> = [];
    if (main !== null && overlay !== null) {
      for (const child of Array.from(main.children)) {
        if (!(child instanceof HTMLElement) || child === overlay) continue;
        if (child.getAttribute("data-testid") === "abandon-confirm") continue;
        changed.push({
          element: child,
          ariaHidden: child.getAttribute("aria-hidden"),
        });
        // Own the inert state with a marker so the decision sheet (#275) and
        // this modal never undo each other while both are closing/opening.
        child.setAttribute("data-setup-inert", "true");
        child.inert = true;
        child.setAttribute("inert", "");
        child.setAttribute("aria-hidden", "true");
      }
    }
    setupCloseRef.current?.focus({ preventScroll: true });
    return () => {
      for (const { element, ariaHidden } of changed) {
        element.removeAttribute("data-setup-inert");
        if (ariaHidden === null) element.removeAttribute("aria-hidden");
        else element.setAttribute("aria-hidden", ariaHidden);
        if (element.getAttribute("data-decision-inert") === null) {
          element.inert = false;
          element.removeAttribute("inert");
        }
      }
    };
  }, [setupOpen]);
  useEffect(() => {
    if (setupOpen) {
      setupWasOpen.current = true;
      return;
    }
    if (!setupWasOpen.current) return;
    setupWasOpen.current = false;
    const opener = setupOpener.current;
    setupOpener.current = null;
    const visible = (element: HTMLElement | null): element is HTMLElement =>
      element !== null &&
      element.isConnected &&
      (document.documentElement.clientWidth === 0 || element.getClientRects().length > 0);
    let target: HTMLElement | null = visible(opener) ? opener : null;
    if (target === null) {
      const menu = document.querySelector<HTMLElement>('[data-testid="match-menu-toggle"]');
      if (visible(menu)) target = menu;
    }
    if (target === null) {
      const boardSetup = document.querySelector<HTMLElement>('[aria-label="Board setup"]');
      if (visible(boardSetup)) target = boardSetup;
    }
    if (target === null) {
      const headerSetup = document.querySelector<HTMLElement>('[data-testid="setup-toggle"]');
      if (visible(headerSetup)) target = headerSetup;
    }
    if (target !== null) target.focus({ preventScroll: true });
    else
      setupOverlayRef.current
        ?.closest<HTMLElement>('[data-testid="match-table"]')
        ?.focus({ preventScroll: true });
  }, [setupOpen]);
  useEffect(() => {
    if (!setupOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (leave !== null) return;
      if (event.key === "Escape") {
        event.preventDefault();
        setSetupOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = setupDialogRef.current;
      if (dialog === null) return;
      const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (element) => element.tabIndex !== -1 && !element.closest("[inert]"),
      );
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement;
      const index = items.indexOf(active as HTMLElement);
      if (index === -1) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [setupOpen, leave]);

  const seenTips = useSeenTips();
  const tips = tipContext(view);
  const tip = coach === undefined ? activeTip(tips, seenTips) : null;
  // #532: on desktop the tip floats over the bottom of the rail; the rail
  // reserves its height so a decision's Confirm is never under it.
  const [tipHeight, setTipHeight] = useState(0);
  const observeTip = useCallback((node: HTMLDivElement | null) => {
    if (node === null || typeof ResizeObserver === "undefined") return;
    const update = () => setTipHeight(Math.ceil(node.getBoundingClientRect().height));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => {
      observer.disconnect();
      setTipHeight(0);
    };
  }, []);
  const closeHelp = useCallback(() => setHelpView(null), []);
  // Once help is gone (after its dialogs unmount), focus goes back to the control
  // that opened it, or to the menu toggle when that control is folded away.
  useEffect(() => {
    if (helpView !== null) return;
    const opener = helpOpener.current;
    helpOpener.current = null;
    if (opener === null) return;
    if (opener.isConnected && opener.getClientRects().length > 0) opener.focus();
    else {
      const toggle = document.querySelector<HTMLElement>('[data-testid="match-menu-toggle"]');
      if (toggle !== null && toggle.getClientRects().length > 0) toggle.focus();
      else if (opener.isConnected) opener.focus();
    }
  }, [helpView]);
  const openGlossary = useCallback(() => setHelpView("glossary"), []);
  const replay = useCallback(() => {
    replayTips();
    setHelpView(null);
  }, []);
  const opponent = seat === "p1" ? "p2" : "p1";
  const side = turnSide(view, seat);
  const onlineNotices =
    online === undefined ? null : (
      <div
        className={`${styles.noticeRail} ${
          noticeSpot === "header"
            ? styles.headerNotice
            : noticeSpot === "rail"
              ? styles.railNotice
              : ""
        }`}
        data-testid="online-notice-rail"
        data-error={online.error ? "true" : undefined}
      >
        {online.connection !== "connected" ? (
          <div
            className={styles.onlineBanner}
            role="status"
            data-testid="online-connection-banner"
            data-connection={online.connection}
          >
            {online.connection === "reconnecting"
              ? "Reconnecting…"
              : online.connection === "connecting"
                ? "Connecting…"
                : "Offline"}
          </div>
        ) : null}
        {online.error ? (
          <p className={styles.onlineError} role="alert" data-testid="online-room-error">
            {online.error}
          </p>
        ) : null}
        {online.pendingIntent ? (
          <div
            className={styles.onlineBanner}
            role="status"
            data-testid="online-pending"
            data-connection="pending"
          >
            Sending…
          </div>
        ) : null}
        {online.slots?.banners}
      </div>
    );
  const toggleSetup = () => {
    setMenuOpen(false);
    setSetupOpen((open) => !open);
  };
  const setupButton = (
    <button
      type="button"
      className={styles.setupToggle}
      data-testid="setup-toggle"
      aria-label="Setup"
      aria-expanded={setupOpen}
      aria-controls="practice-setup"
      onClick={toggleSetup}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18">
        <path
          d="M4 7h10M18 7h2M4 17h4M12 17h8M14 4v6M8 14v6"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
      <span data-label>Setup</span>
    </button>
  );
  return (
    <CueProvider controller={cues.controller}>
      <FocusSpotlightProvider state={spotlight}>
        <OpponentNameProvider value={opponentLabel}>
          <FeedbackContext.Provider value={feedback}>
            <HighlightContext.Provider value={highlighted}>
              <main
                className={styles.table}
                aria-label={online?.title ?? title}
                data-testid="match-table"
                tabIndex={-1}
                data-seq={view.seq}
                data-seat={seat}
                data-playing={playing ? "true" : undefined}
                data-decision={pending ? "pending" : undefined}
                data-status={view.status.kind}
                data-online={onlineMode ? "true" : undefined}
                data-last-cue={cues.lastCueId ?? ""}
                data-focus-status={spotlight?.status}
                data-focus-you={spotlight === null ? undefined : spotlight.yours ? "true" : "false"}
                data-tip-muted={view.turn.number > 1 ? "true" : undefined}
                style={
                  tip !== null && tipHeight > 0
                    ? ({ "--tip-height": `${tipHeight}px` } as React.CSSProperties)
                    : undefined
                }
              >
                <MatchHeader
                  title={title}
                  sourceLabel={sourceLabel}
                  sourceKind={sourceKind}
                  status={matchStatus(view, seat, mobileSheet, opponentLabel)}
                  heading={turnHeading(view, seat, opponentLabel)}
                  side={side}
                  phase={view.status.kind === "finished" ? "over" : view.turn.phase}
                  seat={seat}
                  bot={bot ? botSeat : null}
                  scoreFeedback={feedback.score}
                  botLevel={botLevel}
                  you={view.players[seat].points}
                  opponent={view.players[opponent].points}
                  victoryScore={view.victoryScore}
                  logOpen={logOpen}
                  helpOpen={helpOpen}
                  undoEnabled={undoEnabled && !finished}
                  menuOpen={menuOpen}
                  setupButton={modalDecision ? null : setupButton}
                  onToggleMenu={() => setMenuOpen((open) => !open)}
                  onCloseMenu={() => setMenuOpen(false)}
                  onToggleLog={() => setLogOpen((open) => !open)}
                  onPlayLinkClick={protectPlayLink}
                  onOpenHelp={openHelp}
                  concede={coach === undefined}
                  online={online}
                  notice={noticeSpot === "header" ? onlineNotices : undefined}
                  spotlight={headerSpotlight}
                  soundTop={soundTop}
                  soundMenu={soundMenu}
                />
                {online === undefined ? (
                  <div className={styles.fixedNotice}>
                    <OfflineStatusBanner compact testId="practice-offline-banner" />
                  </div>
                ) : null}
                {online?.slots?.reopen !== undefined ? (
                  <div className={styles.reopenLayer} data-testid="online-reopen-layer">
                    {online.slots.reopen}
                  </div>
                ) : null}
                {leave && guarded && (
                  <AbandonConfirmation
                    confirmLabel={leave.confirmLabel}
                    onKeepPlaying={() => setLeave(null)}
                    onAbandon={abandon}
                  />
                )}
                {tip !== null ? (
                  <div className={styles.tipOverlay} ref={observeTip}>
                    <OnboardingTip
                      key={tip}
                      tip={tip}
                      context={tips}
                      seat={seat}
                      onDismiss={(id) => markTipSeen(id)}
                    />
                  </div>
                ) : null}
                {coach !== undefined ? <div className={styles.coachOverlay}>{coach}</div> : null}
                <PickProvider seat={seat}>
                  <div className={styles.body}>
                    {/* #502: the final board stays; the engine offers no intent once the
                  game is over, and it is inert while the result covers it. */}
                    <div
                      ref={observeField}
                      className={styles.field}
                      data-area="field"
                      data-frozen={finished ? "true" : undefined}
                      data-turn={side ?? undefined}
                      inert={finished && !resultMinimized}
                    >
                      <PlayTable
                        seat={seat}
                        reveal={onlineMode ? false : prefs.reveal}
                        opponentName={opponentLabel}
                        cosmetics={tableCosmetics}
                        cardArts={tableCardArts}
                        onSelectedPreview={setSelectedPreview}
                        turnAction={
                          <TurnColumn
                            seat={seat}
                            side={side}
                            phase={playing ? PHASES[view.turn.phase as GamePhase] : null}
                            onSwitchSeat={
                              !bot && !onlineMode && live
                                ? () => setSeat(seat === "p1" ? "p2" : "p1")
                                : undefined
                            }
                          />
                        }
                      />
                    </div>
                    <aside className={styles.panel} aria-label="Match panel" data-area="panel">
                      {online !== undefined && noticeSpot === "top" ? onlineNotices : null}
                      {bot ? (
                        <BotStatus
                          viewer={seat}
                          bot={botSeat}
                          skipAnimation={prefs.skipBotDelay}
                          onSkipAnimationChange={(skip) =>
                            setPrefs({ ...prefs, skipBotDelay: skip })
                          }
                        />
                      ) : null}
                      {online?.slots?.panel}
                      {showPracticeHero ? (
                        <FocusHero
                          state={spotlight}
                          className={styles.panelSection}
                          testId="focus-hero"
                          titleTestId="focus-hero-title"
                          detailTestId="focus-hero-detail"
                          hintTestId="focus-hero-hint"
                          action={soundHero}
                        />
                      ) : null}
                      <ChainPanel key={seat} seat={seat} defs={defs} />
                      <BattlefieldPrompt
                        key={`prompt-${seat}`}
                        seat={seat}
                        defs={defs}
                        conquest={feedback.conquest}
                      />
                      {online?.slots?.decision !== undefined ? (
                        online.slots.decision
                      ) : (
                        <DecisionSection
                          seat={seat}
                          setupOpen={setupOpen}
                          setupButton={modalDecision ? setupButton : null}
                        />
                      )}
                      {selectedPreview !== null && !finished ? (
                        <section
                          className={`${styles.panelSection} ${styles.railPreview}`}
                          aria-label="Selected card"
                        >
                          <h2 className={styles.panelTitle}>Selected card</h2>
                          <div className={styles.railPreviewBody}>
                            <div className={styles.railPreviewArt}>
                              <CardImage
                                src={selectedPreview.imageUrl}
                                sizes="120px"
                                landscape={selectedPreview.landscape}
                                fallback={
                                  <span className={styles.railPreviewFallback}>
                                    {selectedPreview.name}
                                  </span>
                                }
                              />
                            </div>
                            <div className={styles.railPreviewText}>
                              <strong>{selectedPreview.name}</strong>
                              {selectedPreview.typeLine ? (
                                <span>{selectedPreview.typeLine}</span>
                              ) : null}
                              {selectedPreview.rulesText.length > 0 ? (
                                <RulesText lines={selectedPreview.rulesText} />
                              ) : null}
                            </div>
                          </div>
                        </section>
                      ) : null}
                      <section
                        className={styles.logDrawer}
                        id="practice-turn-log"
                        aria-label="Turn log"
                        data-testid="log-section"
                        data-open={logOpen ? "true" : undefined}
                      >
                        <div className={styles.logHead}>
                          <h2 className={styles.panelTitle}>Turn log</h2>
                          <button
                            type="button"
                            className={styles.logClose}
                            onClick={() => setLogOpen(false)}
                          >
                            Close log
                          </button>
                        </div>
                        <TurnLog
                          viewer={seat}
                          bot={bot ? botSeat : null}
                          onHighlight={setPointed}
                        />
                      </section>
                    </aside>
                    <div className={styles.lifecycleLayer}>
                      <MatchLifecycle
                        seat={seat}
                        botSeat={bot ? botSeat : undefined}
                        remoteSeat={online?.opponentSeat}
                        online={
                          online === undefined
                            ? undefined
                            : {
                                rematch: online.rematch,
                                onRematch: online.onRematch,
                                onLeaveRoom: online.onLeaveRoom,
                                ...(online.historyHref === undefined
                                  ? {}
                                  : { historyHref: online.historyHref }),
                                ...(online.slots?.lifecycle === undefined
                                  ? {}
                                  : { slots: online.slots.lifecycle }),
                              }
                        }
                        onRematch={guardedRematch}
                        onNewGame={guardedNewGame}
                        resultMinimized={resultMinimized}
                        onResultMinimizedChange={setResultMinimized}
                      />
                    </div>
                  </div>
                </PickProvider>
                {/* Phones (#504): the bottom rail holds pills in groups, the turn's
              actions and the tools; the icon column at the top right holds
              Log, Help and Setup under the Menu. Desktop shows neither. */}
                <nav className={styles.rail} aria-label="Board rail" data-testid="board-rail">
                  {noticeSpot === "rail" ? onlineNotices : null}
                  <RailUndoRedo enabled={undoEnabled && !finished} />
                  <div className={styles.railGroup} role="group" aria-label="Tools">
                    {online !== undefined ? (
                      <button
                        type="button"
                        className={styles.boardRailButton}
                        data-testid="board-leave"
                        onClick={online.onLeaveRoom}
                      >
                        Leave
                      </button>
                    ) : (
                      <Link
                        href="/play"
                        className={styles.boardRailButton}
                        data-testid="board-leave"
                        onClick={protectPlayLink}
                      >
                        Leave
                      </Link>
                    )}
                  </div>
                </nav>
                <nav className={styles.icons} aria-label="Board tools" data-testid="board-icons">
                  <button
                    type="button"
                    className={styles.boardIcon}
                    aria-label="Board log"
                    aria-expanded={logOpen}
                    aria-controls="practice-turn-log"
                    onClick={() => setLogOpen((open) => !open)}
                  >
                    <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16">
                      <path
                        d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                      />
                    </svg>
                    <span>Log</span>
                  </button>
                  <button
                    type="button"
                    className={styles.boardIcon}
                    aria-label="Board help"
                    aria-haspopup="dialog"
                    onClick={openHelp}
                  >
                    <span aria-hidden="true" className={styles.boardIconMark}>
                      ?
                    </span>
                    <span>Help</span>
                  </button>
                  <button
                    type="button"
                    className={styles.boardIcon}
                    aria-label="Board setup"
                    aria-expanded={setupOpen}
                    aria-controls="practice-setup"
                    onClick={toggleSetup}
                  >
                    <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16">
                      <path
                        d="M4 7h10M18 7h2M4 17h4M12 17h8M14 4v6M8 14v6"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                      />
                    </svg>
                    <span>Setup</span>
                  </button>
                </nav>
                <div className={styles.toasts} data-testid="match-toasts">
                  <MatchNotice notices={feedback.notices} />
                  {bot && (
                    <LogToast
                      viewer={seat}
                      bot={botSeat}
                      logOpen={logOpen}
                      onOpen={() => setLogOpen(true)}
                    />
                  )}
                </div>
                {helpView === "overlay" ? (
                  <HelpOverlay
                    tip={tip !== null ? tipContent(tip, tips, seat) : null}
                    onClose={closeHelp}
                    onOpenGlossary={openGlossary}
                    onReplayTips={replay}
                  />
                ) : null}
                {helpView === "glossary" ? (
                  <HelpDrawer onClose={closeHelp} onReplayTips={replay} />
                ) : null}
                {setupOpen ? (
                  <div
                    ref={setupOverlayRef}
                    className={styles.drawerBackdrop}
                    data-testid="setup-backdrop"
                    onPointerDown={(event) => {
                      if (event.target === event.currentTarget && leave === null) {
                        setSetupOpen(false);
                      }
                    }}
                  >
                    <aside
                      ref={setupDialogRef}
                      className={styles.drawer}
                      id="practice-setup"
                      role="dialog"
                      aria-modal="true"
                      aria-labelledby="practice-setup-title"
                    >
                      <div className={styles.drawerHead}>
                        <h2 id="practice-setup-title" className={styles.panelTitle}>
                          Setup
                        </h2>
                        <button
                          type="button"
                          ref={setupCloseRef}
                          className={styles.logClose}
                          onClick={() => setSetupOpen(false)}
                        >
                          Close setup
                        </button>
                      </div>
                      <div className={styles.drawerScroll}>
                        <BoardTextSizeControl />
                        <div
                          className={styles.setupBody}
                          data-panel-section={onlineMode ? "online" : "practice"}
                          data-testid="setup-section"
                        >
                          {onlineMode ? (
                            online.lobbyPanel
                          ) : (
                            <PracticeControls
                              seat={seat}
                              vs={vs}
                              onVsChange={guardedVsChange}
                              level={botLevel}
                              onLevelChange={
                                onLevelChange
                                  ? (level) => {
                                      setSetupOpen(false);
                                      onLevelChange(level);
                                    }
                                  : undefined
                              }
                              onSeatChange={setSeat}
                              prefs={prefs}
                              onPrefsChange={setPrefs}
                              seeded={seeded}
                              onDecksChange={guardedDecksChange}
                              onRestart={guardedRestart}
                              onNewSeed={seeded ? guardedNewGame : undefined}
                            />
                          )}
                        </div>
                      </div>
                    </aside>
                  </div>
                ) : null}
              </main>
            </HighlightContext.Provider>
          </FeedbackContext.Provider>
        </OpponentNameProvider>
      </FocusSpotlightProvider>
    </CueProvider>
  );
}

function AbandonConfirmation({
  confirmLabel,
  onKeepPlaying,
  onAbandon,
}: {
  confirmLabel: string;
  onKeepPlaying: () => void;
  onAbandon: () => void;
}) {
  const keepPlaying = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    keepPlaying.current?.focus();
  }, []);
  return (
    <div
      role="group"
      aria-label="Confirm abandon match"
      className={styles.confirm}
      data-testid="abandon-confirm"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onKeepPlaying();
        }
      }}
    >
      <p>Abandon current match?</p>
      <div className={styles.confirmActions}>
        <button
          type="button"
          ref={keepPlaying}
          className={styles.confirmButton}
          onClick={onKeepPlaying}
        >
          Keep playing
        </button>
        <button type="button" className={styles.abandonButton} onClick={onAbandon}>
          {confirmLabel}
        </button>
      </div>
    </div>
  );
}

/**
 * The turn's actions in the phone's bottom rail (#504): Undo and Redo as pills.
 * The Menu keeps the full history control and binds the keyboard shortcuts;
 * these only run the same commands.
 */
function RailUndoRedo({ enabled }: { readonly enabled: boolean }) {
  const { canUndo, canRedo, undo, redo } = useUndoRedo();
  if (!enabled) return null;
  return (
    <div className={styles.railGroup} role="group" aria-label="Turn actions">
      <button
        type="button"
        className={styles.boardRailButton}
        aria-label="Board undo"
        disabled={!canUndo}
        onClick={() => undo()}
      >
        Undo
      </button>
      <button
        type="button"
        className={styles.boardRailButton}
        aria-label="Board redo"
        disabled={!canRedo}
        onClick={() => redo()}
      >
        Redo
      </button>
    </div>
  );
}

/**
 * The turn controls beside the table (#503): the phase label, Switch seat in
 * hot-seat and the chain's End Turn / Pass, in one column.
 */
function TurnColumn({
  seat,
  side,
  phase,
  onSwitchSeat,
}: {
  readonly seat: Seat;
  readonly side: "self" | "other" | null;
  readonly phase: string | null;
  readonly onSwitchSeat?: () => void;
}) {
  const opponentLabel = useOpponentName();
  return (
    <div className={styles.turnColumn}>
      {onSwitchSeat ? (
        <button
          type="button"
          className={styles.switchSeat}
          data-testid="switch-seat"
          onClick={onSwitchSeat}
        >
          Switch seat
        </button>
      ) : null}
      <ChainAction seat={seat} />
      {phase !== null && side !== null ? (
        <p className={styles.phaseLabel} data-testid="phase-label" data-turn={side}>
          <span>{phase} phase</span>
          <span className={styles.phaseWho}>{side === "self" ? "Your turn" : opponentLabel}</span>
        </p>
      ) : null}
    </div>
  );
}

function MatchHeader({
  title,
  sourceLabel,
  sourceKind,
  status,
  heading,
  side,
  phase,
  seat,
  bot,
  botLevel,
  you,
  opponent,
  victoryScore,
  scoreFeedback,
  logOpen,
  helpOpen,
  undoEnabled,
  menuOpen,
  setupButton,
  onToggleMenu,
  onCloseMenu,
  onToggleLog,
  onPlayLinkClick,
  onOpenHelp,
  concede,
  online,
  spotlight,
  soundTop,
  soundMenu,
  notice,
}: {
  title: string;
  sourceLabel: string;
  sourceKind: "deck" | "scenario";
  status: string;
  heading: { readonly title: string; readonly detail: string };
  side: "self" | "other" | null;
  phase: string;
  seat: Seat;
  bot: Seat | null;
  botLevel?: BotLevel;
  you: number;
  opponent: number;
  victoryScore: number;
  scoreFeedback?: ScoreFeedback | null;
  logOpen: boolean;
  helpOpen: boolean;
  undoEnabled: boolean;
  menuOpen: boolean;
  setupButton?: React.ReactNode;
  onToggleMenu: () => void;
  onCloseMenu: () => void;
  onToggleLog: () => void;
  onPlayLinkClick: (event: React.MouseEvent<HTMLAnchorElement>) => void;
  onOpenHelp: () => void;
  /** The Concede control; off in the tutorial (#688). */
  concede: boolean;
  online?: OnlineTableChrome;
  /** Spotlight (#988): chip do header e estado do foco. */
  spotlight: SpotlightState | null;
  soundTop?: React.ReactNode;
  soundMenu?: React.ReactNode;
  notice?: React.ReactNode;
}) {
  const opponentSeat: Seat = seat === "p1" ? "p2" : "p1";
  const opponentLabel = useOpponentName();
  const response = useResponseWindow();
  const newlyScored = (who: Seat) => scoreFeedback?.seat === who;
  const deadConnection = online?.connection === "closed";
  return (
    <header
      className={styles.header}
      data-testid="match-header"
      data-source-kind={sourceKind}
      data-turn={side ?? undefined}
      data-phase={phase}
      data-online={online === undefined ? undefined : "true"}
      data-focus-status={spotlight?.status}
      data-focus-you={spotlight === null ? undefined : spotlight.yours ? "true" : "false"}
    >
      {/* Desktop (#503): the head of the side panel, the turn in large type
          with a bar in the active player's colour. CSS draws its words from
          the data attributes: the status line below carries the same words for
          screen readers and phones, once. */}
      <div
        className={styles.turnBlock}
        data-testid="turn-block"
        data-title={heading.title}
        data-detail={heading.detail}
        data-short={shortHeading(heading.title)}
        aria-hidden="true"
      >
        <span className={styles.turnBar} />
        {spotlight !== null ? (
          <SpotlightChip state={spotlight} className={styles.headerChip} />
        ) : (
          <span className={styles.turnText}>
            <span className={styles.turnTitle} data-title={heading.title} />
            <span className={styles.turnDetail} data-detail={heading.detail} />
          </span>
        )}
      </div>
      {notice}
      {online !== undefined ? (
        <button type="button" className={styles.back} onClick={online.onLeaveRoom}>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18">
            <path d="m15 18-6-6 6-6" fill="none" stroke="currentColor" strokeWidth="2" />
          </svg>
          Leave
        </button>
      ) : (
        <Link href="/play" className={styles.back} onClick={onPlayLinkClick}>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18">
            <path d="m15 18-6-6 6-6" fill="none" stroke="currentColor" strokeWidth="2" />
          </svg>
          Play
        </Link>
      )}
      <h1 className={styles.title}>{online?.title ?? title}</h1>
      <p
        className={styles.status}
        aria-live={response?.open === true ? "off" : "polite"}
        aria-atomic="true"
        data-testid="focus-status"
        data-response={response?.window != null ? "true" : undefined}
      >
        {spotlight !== null
          ? `${spotlight.announcement}${spotlight.yours ? ` ${spotlight.sub}.` : ""}`
          : status}
      </p>
      <div className={styles.score} aria-label="Score">
        <span
          key={newlyScored(seat) ? scoreFeedback!.nonce : "you"}
          className={`${styles.scoreSide} ${you > opponent ? styles.scoreLeading : ""} ${newlyScored(seat) ? styles.scoreGain : ""}`}
          role="group"
          aria-label={`You: ${you} of ${victoryScore} points`}
          data-feedback={newlyScored(seat) ? "score" : undefined}
        >
          <span className={styles.scoreWho}>You</span>
          <b className={styles.scoreValue}>{you}</b>
        </span>
        <span className={styles.scoreSep} aria-hidden="true">
          –
        </span>
        <span
          key={newlyScored(opponentSeat) ? scoreFeedback!.nonce : "opponent"}
          className={`${styles.scoreSide} ${opponent > you ? styles.scoreLeading : ""} ${newlyScored(opponentSeat) ? styles.scoreGain : ""}`}
          role="group"
          aria-label={`${opponentLabel}: ${opponent} of ${victoryScore} points`}
          data-feedback={newlyScored(opponentSeat) ? "score" : undefined}
        >
          <b className={styles.scoreValue}>{opponent}</b>
          <span className={styles.scoreWho}>{opponentLabel}</span>
        </span>
        <span className={styles.victory}>First to {victoryScore}</span>
      </div>
      {soundTop !== undefined && soundTop !== null ? (
        <div className={styles.soundSlot}>{soundTop}</div>
      ) : null}
      <span className={styles.source} data-testid="match-source">
        {sourceLabel}
      </span>
      {botLevel && (
        <span className={styles.level} data-testid="match-level">
          Bot · {botLevelLabel(botLevel)}
        </span>
      )}
      <span className={styles.seat} data-testid="active-seat">
        {SEAT_NAMES[seat]}
      </span>
      <button
        type="button"
        className={styles.menuToggle}
        data-testid="match-menu-toggle"
        aria-label="Menu"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-controls="match-menu"
        disabled={deadConnection}
        onClick={onToggleMenu}
      >
        Menu
      </button>
      <div
        id="match-menu"
        className={styles.headerMenu}
        data-open={menuOpen ? "true" : undefined}
        onClick={(event) => {
          if (!menuOpen) return;
          const target = event.target;
          if (!(target instanceof Element)) return;
          if (
            target.closest('[data-testid="history-toggle"]') ||
            target.closest('[data-testid="history-timeline"]') ||
            target.closest(`.${styles.concedeArea}`)
          )
            return;
          onCloseMenu();
        }}
      >
        <div className={styles.headerActions}>
          {soundMenu}
          <UndoRedoControls enabled={undoEnabled} viewer={seat} bot={bot} />
          <button
            type="button"
            className={styles.helpToggle}
            aria-label="Help"
            aria-haspopup="dialog"
            aria-expanded={helpOpen}
            onClick={onOpenHelp}
          >
            <span aria-hidden="true" className={styles.helpMark}>
              ?
            </span>{" "}
            <span data-label>Help</span>
          </button>
          <button
            type="button"
            className={styles.logToggle}
            aria-expanded={logOpen}
            aria-controls="practice-turn-log"
            onClick={onToggleLog}
          >
            Log
          </button>
          {setupButton}
        </div>
        {/* Keyed by seat: a confirmation never carries over to the other player. */}
        {concede ? (
          <div className={styles.concedeArea}>
            <ConcedeControl key={seat} seat={seat} disabled={deadConnection} />
          </div>
        ) : null}
      </div>
    </header>
  );
}

/** Below 900px a pending decision is a modal bottom sheet over the board. */
function useMobileSheet(): boolean {
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(max-width: 899.98px)");
    const update = () => setMobile(query.matches);
    update();
    if (typeof query.addEventListener === "function") {
      query.addEventListener("change", update);
      return () => query.removeEventListener("change", update);
    }
    query.addListener(update);
    return () => query.removeListener(update);
  }, []);
  return mobile;
}

/**
 * The pending decision, answered through the `DecisionHost` (#118). On a phone
 * a pending decision turns the section into a modal bottom sheet over the page,
 * whose bottom padding (`data-decision`) leaves room to scroll every card,
 * the source on the chain included, above it.
 */
function DecisionSection({
  seat,
  setupOpen,
  setupButton,
}: {
  seat: Seat;
  setupOpen: boolean;
  setupButton?: React.ReactNode;
}) {
  const { defs } = useMatchController();
  const decision = usePendingDecision(seat);
  const pending = decision !== null;
  const mobile = useMobileSheet();
  const view = useView(seat);
  // #474: where the decision sits: over the battlefields (prompt), in a sheet
  // from the top (deck peek) or out of the way of the table's targets.
  const layout =
    decision !== null && decision.seat === seat ? decisionLayout(view, decision) : null;
  const bfRow = useAnchorRect(layout === null ? null : '[data-area="battlefields"]', decision?.id);
  // #578: the optional effect of the resolving chain item sits beside that
  // item on desktop (the large top card of the side column) and at the top of
  // the field on phones, where the chain is a small floating card.
  const atChain = layout === "prompt" && decisionFromChain(view, decision);
  const field = useAnchorRect(
    layout === "top" || atChain ? '[data-area="field"]' : null,
    decision?.id,
  );
  const chainTop = useAnchorRect(atChain ? '[data-chain-top="true"]' : null, decision?.id);
  const chainCard = chainTop !== null && chainTop.width > 0 ? chainTop : null;
  // A prompt during a Showdown (combat damage, a reaction's choice) keeps the
  // contested battlefield in sight: it sits over the other half of the row.
  const contested = layout === "prompt" ? (view.showdown?.battlefield ?? null) : null;
  const target = useAnchorRect(
    contested === null ? null : `[data-battlefield-id="${contested}"]`,
    decision?.id,
  );
  const side =
    bfRow === null || target === null
      ? undefined
      : target.left + target.width / 2 >= bfRow.left + bfRow.width / 2
        ? "left"
        : "right";
  // #579: a play's target is chosen on the table under the target toast: a
  // single target opens no sheet over the hand, several start folded.
  const pick = usePick();
  const targetSheet =
    decision !== null && pick !== null && pick.decisionId === decision.id
      ? targetPickSheet({
          targeting: pick.targeting,
          onTable: pick.onTable,
          bounds: objectBounds(decision),
          selected: pick.selected.length,
          onlyFriendly: targetSides(view, defs, decision)?.onlyFriendly === true,
        })
      : "open";
  const sheetOpen =
    mobile && decision !== null && decision.seat === seat && targetSheet !== "hidden";
  // #534: on a phone, a prompt about units on the table (damage, distribution)
  // sits beside their battlefield, not over it.
  const tablePrompt = sheetOpen && layout === "prompt" && promptOnTable(decision);
  // #684: a discard from the hand: on a landscape phone the bar sits at the top.
  const fromHand = sheetOpen && layout === "objects" && pickFromHand(view, decision, seat);
  // #537: on desktop, combat damage is assigned right beside the contested
  // battlefield, on the side facing the rest of the row, with its units in sight.
  const beside =
    !mobile && layout === "prompt" && promptOnTable(decision) && target !== null ? side : undefined;
  // The decision whose sheet the player folded or unfolded, against its default.
  const [toggledId, setToggledId] = useState<string | null>(null);
  const decisionId = decision?.id;
  const toggled = decisionId !== undefined && toggledId === decisionId;
  const collapsed = sheetOpen && (targetSheet === "collapsed") !== toggled;
  const modal = sheetOpen && !collapsed;
  // Choosing objects happens on the table itself: keep those targets clickable
  // even though keyboard focus stays trapped inside the sheet.
  const tableStaysLive = decision?.kind === "chooseObjects";
  const headingId = useId();
  const sectionRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const desktopPreviousFocus = useRef<HTMLElement | null>(null);
  const desktopOpen = useRef(false);
  const desktopFocusId = useRef<string | null>(null);
  const setupOpenRef = useRef(setupOpen);
  useEffect(() => {
    setupOpenRef.current = setupOpen;
  }, [setupOpen]);

  // The modal sheet takes focus, keeps the rest of the table out of the tab
  // order (`inert`) and, when it resolves, gives focus back to where it was.
  useEffect(() => {
    if (!modal || setupOpen) return;
    const section = sectionRef.current;
    const main = section?.closest<HTMLElement>('[data-testid="match-table"]') ?? null;
    const active = document.activeElement;
    previousFocus.current =
      active instanceof HTMLElement &&
      active !== document.body &&
      active !== document.documentElement &&
      !(section?.contains(active) ?? false)
        ? active
        : null;
    const inerted: HTMLElement[] = [];
    const marked: HTMLElement[] = [];
    const onKey = (event: KeyboardEvent) => {
      if (setupOpenRef.current) return;
      if (event.key !== "Tab" || section === null) return;
      const items = [...section.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (element) => element.tabIndex !== -1 && !element.closest("[inert]"),
      );
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement;
      const index = items.indexOf(active as HTMLElement);
      if (index === -1) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    let node: HTMLElement | null = section;
    while (node !== null && node !== main) {
      const parent = node.parentElement;
      if (parent === null) break;
      for (const child of Array.from(parent.children)) {
        if (child === node || !(child instanceof HTMLElement)) continue;
        if (tableStaysLive && child.getAttribute("data-area") === "field") continue;
        // The Setup controls stay usable so the player can change seats/setup
        // even while a modal decision is open; the focus trap still keeps
        // keyboard focus inside the sheet.
        if (child.getAttribute("data-testid") === "setup-section") continue;
        child.setAttribute("data-decision-inert", "true");
        marked.push(child);
        if (child.hasAttribute("inert")) continue;
        child.inert = true;
        child.setAttribute("inert", "");
        inerted.push(child);
      }
      node = parent;
    }
    return () => {
      document.removeEventListener("keydown", onKey);
      for (const element of marked) element.removeAttribute("data-decision-inert");
      for (const element of inerted) {
        if (element.getAttribute("data-setup-inert") === null) {
          element.inert = false;
          element.removeAttribute("inert");
        }
      }
      const target = previousFocus.current;
      previousFocus.current = null;
      if (setupOpenRef.current) return;
      if (target !== null && target.isConnected && !target.hasAttribute("disabled")) {
        target.focus({ preventScroll: true });
      } else if (main !== null) {
        main.focus({ preventScroll: true });
      }
    };
  }, [modal, tableStaysLive, setupOpen]);

  useEffect(() => {
    if (!modal) return;
    headingRef.current?.focus({ preventScroll: true });
  }, [modal, decisionId]);

  // #961: on desktop the decision takes focus when it opens (the heading, like
  // the mobile sheet) and, once it resolves, returns focus to the primary
  // action or the table instead of letting it fall back to the body.
  const decidesHere = pending && decision !== null && decision.seat === seat;
  useEffect(() => {
    if (mobile) {
      desktopOpen.current = false;
      desktopFocusId.current = null;
      desktopPreviousFocus.current = null;
      return;
    }
    const section = sectionRef.current;
    const main = section?.closest<HTMLElement>('[data-testid="match-table"]') ?? null;
    if (!decidesHere) {
      if (!desktopOpen.current) return;
      desktopOpen.current = false;
      desktopFocusId.current = null;
      const active = document.activeElement;
      const focusLost =
        active === null ||
        active === document.body ||
        active === document.documentElement ||
        !active.isConnected ||
        (section !== null && section.contains(active));
      const previous = desktopPreviousFocus.current;
      desktopPreviousFocus.current = null;
      if (!focusLost) return;
      if (
        previous !== null &&
        previous.isConnected &&
        !previous.hasAttribute("disabled") &&
        previous.getAttribute("aria-disabled") !== "true"
      ) {
        previous.focus({ preventScroll: true });
        return;
      }
      const primary = main?.querySelector<HTMLElement>(
        '[data-testid="chain-action"]:not([disabled])',
      );
      if (primary !== null && primary !== undefined) {
        primary.focus({ preventScroll: true });
        return;
      }
      main?.focus({ preventScroll: true });
      return;
    }
    if (!desktopOpen.current) {
      desktopOpen.current = true;
      const active = document.activeElement;
      desktopPreviousFocus.current =
        active instanceof HTMLElement &&
        active !== document.body &&
        active !== document.documentElement &&
        !(section?.contains(active) ?? false)
          ? active
          : null;
    }
    if (desktopFocusId.current !== decisionId) {
      desktopFocusId.current = decisionId ?? null;
      headingRef.current?.focus({ preventScroll: true });
    }
  }, [mobile, decidesHere, decisionId]);

  return (
    <section
      ref={sectionRef}
      className={`${pending && (!mobile || sheetOpen) ? `${styles.panelSection} ${styles.sheet}` : styles.panelSection}${
        collapsed ? ` ${styles.sheetCollapsed}` : ""
      }`}
      role={modal ? "dialog" : undefined}
      aria-modal={modal ? true : undefined}
      aria-labelledby={modal ? headingId : undefined}
      aria-label={modal ? undefined : "Decision"}
      data-testid="decision"
      data-preview-avoid={pending ? true : undefined}
      data-modal={modal ? "true" : undefined}
      data-collapsed={collapsed ? "true" : undefined}
      data-target-sheet={pending && targetSheet !== "open" ? targetSheet : undefined}
      data-layout={layout ?? undefined}
      data-anchored={bfRow !== null ? "true" : undefined}
      data-side={side}
      data-table-prompt={tablePrompt ? "true" : undefined}
      data-from-hand={fromHand ? "true" : undefined}
      data-beside={beside}
      data-at-chain={atChain && bfRow !== null ? (chainCard !== null ? "card" : "top") : undefined}
      style={
        bfRow !== null
          ? {
              ...anchorVars("bf-row", bfRow),
              ...(field !== null ? anchorVars("field", field) : {}),
              ...(beside !== undefined && target !== null ? anchorVars("bf-target", target) : {}),
              ...(chainCard !== null ? anchorVars("chain-card", chainCard) : {}),
            }
          : undefined
      }
    >
      <div className={styles.sheetHead}>
        <h2 id={headingId} ref={headingRef} tabIndex={-1} className={styles.panelTitle}>
          Decision
        </h2>
        {sheetOpen ? (
          <div className={styles.sheetControls}>
            {setupButton}
            <button
              type="button"
              className={styles.sheetToggle}
              aria-expanded={!collapsed}
              onClick={() => setToggledId(toggled ? null : (decisionId ?? null))}
            >
              {collapsed ? "Show decision" : "Minimize"}
            </button>
          </div>
        ) : null}
      </div>
      {collapsed ? null : <DecisionHost seat={seat} defs={defs} />}
    </section>
  );
}
