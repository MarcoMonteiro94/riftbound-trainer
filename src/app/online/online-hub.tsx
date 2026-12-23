"use client";

/**
 * Hub online (craft #996, Opção A — Match Finder): escolher deck → Casual ou
 * Ranked → fila, com sala privada, entrar por código e assistir como caminhos
 * secundários. Toda a área exige sessão logada (#1042); o token da sessão vai
 * no handshake WS. O cliente de fila é o `connectQuickMatch` existente.
 */

import {
  ChevronLeft,
  ChevronRight,
  Eye,
  Lock,
  LogIn,
  Plus,
  RefreshCw,
  Search,
  Trophy,
  User,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  connectQuickMatch,
  queueJoinMessage,
  type QuickMatchClient,
} from "@/lib/sim/client/online/extensions/queue";
import { connectOnline, type OnlineConnection } from "@/lib/sim/online/connection";
import { PROTOCOL_VERSION, type DeckChoice } from "@/lib/sim/online";
import { DEFAULT_SEAT_COSMETICS, type SeatCosmetics } from "@/lib/cosmetics";
import { useIsOnline } from "@/components/offline/OfflineProvider";
import { MatchModeChoice, type MatchMode, type OnlineAccount } from "./match-mode-choice";
import {
  deckChoiceOf,
  deckMeta,
  deckOptionKey,
  defaultHubDeckKey,
  type OnlineDeckOption,
} from "./online-decks";
import { DeckArt, DeckBadge, OnlineDeckPicker } from "./online-deck-picker";
import { QueueBar, QueuePanel, type QueueViewState } from "./queue-panel";
import {
  ONLINE_ROOM_CODE,
  normalizeOnlineName,
  onlineWsUrl,
  readOnlineAuthToken,
  takeRequeueRequest,
  takeRoomRequest,
  writeMatchOrigin,
  writeOnlineName,
  writeOnlineSession,
} from "./online-session";
import styles from "./online.module.css";

export interface OnlineHubProps {
  /** `?seed=<n>` is only for tests/replay; absent means a random seed on the server. */
  readonly seedParam?: string;
  /** `?notice=room-closed` shows why the hub brought the player back. */
  readonly noticeParam?: string;
  /** Starters and saved decks offered in the hub (invalid saved decks included). */
  readonly decks?: readonly OnlineDeckOption[];
  /** Conta logada exibida no hub (nome vem do servidor). */
  readonly account: OnlineAccount;
  /** Id da conta logada: escopa o nome escolhido no hub (#1243). */
  readonly accountId?: string;
  /** Access token da sessão Supabase (lido no servidor) para o handshake WS. */
  readonly authToken?: string;
  /** `?mode=ranked` selects the ranked queue without changing the hub layout. */
  readonly modeParam?: string;
  /** Cosméticos do assento (perfil premium); default Archive Gold. */
  readonly seatCosmetics?: SeatCosmetics;
  /** Contas beta (#1209): usuários novos não veem Ranked nem o leaderboard. */
  readonly betaAccess?: boolean;
}

type View = "home" | "private";

type QueueFailure =
  { readonly kind: "network" } | { readonly kind: "server"; readonly message: string };

interface QueueState extends QueueViewState {
  readonly deckKey: string;
}

function parseSeed(raw: string | undefined): { readonly seed?: number; readonly error?: string } {
  const text = raw?.trim() ?? "";
  if (text === "") return {};
  if (!/^\d+$/.test(text)) {
    return { error: "Seed must be a whole number between 0 and 4294967295." };
  }
  const value = Number(text);
  if (!Number.isSafeInteger(value) || value < 0 || value > 0xffffffff) {
    return { error: "Seed must be a whole number between 0 and 4294967295." };
  }
  return { seed: value };
}

const ROOM_CLOSED_NOTICE = "The room was closed because the host left.";
const CANCEL_NOTICE = "Search cancelled.";
const OPPONENT_LEFT_NOTICE = "Your opponent left before the match started.";
const OPPONENT_LEFT_REQUEUE_NOTICE =
  "Your opponent left before the match started. Searching again…";
const ROOM_CODE_ERROR = "Enter a room code (4–16 uppercase letters and digits).";
const RANKED_AVAILABLE = true;
const subscribeAuthToken = () => () => {};

/** The queue failure copy per failure kind; server rejections keep the engine/server message. */
export function queueErrorCopy(failure: QueueFailure): { title: string; text: string } {
  if (failure.kind === "network") {
    return {
      title: "Could not reach the game server",
      text: "Check your connection and try again.",
    };
  }
  return { title: "Could not start the search", text: failure.message };
}

export function OnlineHub({
  seedParam,
  noticeParam,
  decks = [],
  account,
  accountId,
  authToken: serverAuthToken,
  modeParam,
  seatCosmetics = DEFAULT_SEAT_COSMETICS,
  betaAccess = true,
}: OnlineHubProps) {
  const router = useRouter();
  const online = useIsOnline();
  const mainRef = useRef<HTMLElement | null>(null);
  const connectionRef = useRef<OnlineConnection | null>(null);
  const clientRef = useRef<QuickMatchClient | null>(null);
  const startedAtRef = useRef<number | null>(null);

  const [view, setView] = useState<View>("home");
  const [mode, setMode] = useState<MatchMode>(
    betaAccess && modeParam === "ranked" ? "ranked" : "casual",
  );
  const authTokenSnapshot = useCallback(
    () => readOnlineAuthToken(serverAuthToken),
    [serverAuthToken],
  );
  const authToken = useSyncExternalStore(subscribeAuthToken, authTokenSnapshot, authTokenSnapshot);
  const [deckKey, setDeckKey] = useState<string>(() => defaultHubDeckKey(decks) ?? "");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerDraft, setPickerDraft] = useState<string | undefined>(undefined);
  const [queue, setQueue] = useState<QueueState | null>(null);
  const [queueError, setQueueError] = useState<QueueFailure | null>(null);
  const [notice, setNotice] = useState<string | null>(
    noticeParam === "room-closed"
      ? ROOM_CLOSED_NOTICE
      : noticeParam === "opponent-left"
        ? OPPONENT_LEFT_NOTICE
        : null,
  );
  const [queueNotice, setQueueNotice] = useState<string | null>(null);
  const [pendingFocus, setPendingFocus] = useState<string | null>(null);
  const requeuedRef = useRef(false);

  const defaultSeatName = normalizeOnlineName(account.name) ?? "Player";
  const [name, setName] = useState(() => defaultSeatName);
  const [joinName, setJoinName] = useState(() => defaultSeatName);
  const [code, setCode] = useState("");
  const [inlineJoinCode, setInlineJoinCode] = useState("");
  const [inlineJoinError, setInlineJoinError] = useState<string | null>(null);
  const [watchCode, setWatchCode] = useState("");
  const [watchError, setWatchError] = useState<string | null>(null);
  const [seedText, setSeedText] = useState(seedParam ?? "");
  const [practice, setPractice] = useState(false);
  const [busy, setBusy] = useState<"create" | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);

  const parsedSeed = parseSeed(seedText);
  const seedError = parsedSeed.error ?? null;
  const selectedDeck = decks.find((option) => deckOptionKey(option) === deckKey);
  const effectiveAccount = account;
  const rankedLocked = false;
  const rankedUnavailable = mode === "ranked" && !RANKED_AVAILABLE;

  useEffect(() => {
    if (noticeParam === "room-closed")
      window.history.replaceState(null, "", window.location.pathname);
  }, [noticeParam]);

  useEffect(() => {
    const root = mainRef.current;
    if (pendingFocus === null || root === null) return;
    const target = root.querySelector<HTMLElement>(`[data-testid="${pendingFocus}"]`);
    target?.focus({ preventScroll: true });
    setPendingFocus(null);
  }, [pendingFocus]);

  const timerActive = queue !== null && !queue.paused && !queue.hidden;

  useEffect(() => {
    if (!timerActive) return;
    const startedAt = startedAtRef.current;
    if (startedAt === null) return;
    const tick = () => {
      const elapsed = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
      setQueue((current) =>
        current === null || current.paused ? current : { ...current, elapsedSeconds: elapsed },
      );
    };
    const interval = window.setInterval(tick, 1000);
    return () => window.clearInterval(interval);
  }, [timerActive]);

  const disposeClient = useCallback(() => {
    clientRef.current?.dispose();
    clientRef.current = null;
    startedAtRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      connectionRef.current?.dispose();
      connectionRef.current = null;
      disposeClient();
    };
  }, [disposeClient]);

  const clearFeedback = () => {
    setQueueError(null);
    setNotice(null);
    setQueueNotice(null);
  };

  const startSearch = useCallback(
    (kind: MatchMode, key: string, keepQueueNotice = false) => {
      if (!online) {
        setQueueError({
          kind: "server",
          message: "You're offline. Quick match needs a connection.",
        });
        setPendingFocus("retry-match");
        return;
      }
      const option = decks.find((candidate) => deckOptionKey(candidate) === key);
      if (option?.isLegal === false) return;
      if (kind === "ranked" && (!RANKED_AVAILABLE || !betaAccess)) return;
      disposeClient();
      setQueueError(null);
      setNotice(null);
      if (!keepQueueNotice) setQueueNotice(null);
      const startedAt = Date.now();
      startedAtRef.current = startedAt;
      setQueue({
        kind,
        deckKey: key,
        deck: option,
        elapsedSeconds: 0,
        hidden: false,
        paused: false,
        cancelling: false,
      });
      setPendingFocus("queue-cancel");

      const deck = option === undefined ? undefined : deckChoiceOf(option, seatCosmetics);
      const joinMessage = queueJoinMessage({
        mode: kind,
        name: defaultSeatName,
        ...(deck === undefined ? {} : { deck }),
        ...(authToken === undefined ? {} : { authToken }),
      });
      let opened = false;
      const fail = (failure: QueueFailure) => {
        disposeClient();
        setQueue(null);
        setQueueNotice(null);
        setQueueError(failure);
        setPendingFocus("retry-match");
      };
      try {
        const client = connectQuickMatch({
          url: onlineWsUrl(),
          onStatus(status) {
            if (clientRef.current !== client) return;
            if (status === "connected") {
              opened = true;
              if (!client.send(joinMessage)) fail({ kind: "network" });
            } else if (status === "closed") {
              if (!opened) {
                fail({ kind: "network" });
                return;
              }
              disposeClient();
              setQueue((current) =>
                current === null ? current : { ...current, paused: true, cancelling: false },
              );
              setPendingFocus("queue-retry");
            }
          },
          onQueue(message) {
            if (clientRef.current !== client) return;
            if (
              message.state === "matched" &&
              message.roomCode !== undefined &&
              message.seat !== undefined &&
              message.token !== undefined
            ) {
              const { roomCode, seat, token } = message;
              disposeClient();
              writeOnlineSession(roomCode, token, seat);
              writeMatchOrigin(roomCode, {
                kind: "queue",
                mode: kind,
                ...(key === "" ? {} : { deckKey: key }),
                ...(message.ratings === undefined ? {} : { ratings: message.ratings }),
              });
              setQueue(null);
              router.push(`/online/room/${roomCode}`);
            } else if (message.state === "cancelled") {
              disposeClient();
              setQueue(null);
              setQueueNotice(null);
              setNotice(CANCEL_NOTICE);
              setPendingFocus("quick-match");
            } else if (message.state === "waiting") {
              setQueue((current) =>
                current === null || current.cancelling
                  ? current
                  : {
                      ...current,
                      cancelling: false,
                      ...(message.rating === undefined ? {} : { rating: message.rating.rating }),
                      ...(message.position === undefined ? {} : { position: message.position }),
                    },
              );
            }
          },
          onError(message) {
            if (clientRef.current !== client) return;
            fail({ kind: "server", message: message.message });
          },
        });
        clientRef.current = client;
      } catch {
        startedAtRef.current = null;
        setQueueError({ kind: "network" });
        setPendingFocus("retry-match");
      }
    },
    [betaAccess, decks, defaultSeatName, disposeClient, online, router, seatCosmetics, authToken],
  );

  // A saída da partida encontrada e o "Find match" do /play voltam para a fila sozinhos.
  useEffect(() => {
    if ((noticeParam !== "opponent-left" && noticeParam !== "find-match") || !online) return;
    const timer = window.setTimeout(() => {
      if (requeuedRef.current) return;
      requeuedRef.current = true;
      const request = takeRequeueRequest();
      if (request === null) return;
      const hasDeck =
        request.deckKey !== undefined &&
        decks.some((option) => deckOptionKey(option) === request.deckKey);
      const nextDeck = hasDeck ? request.deckKey : defaultHubDeckKey(decks);
      const nextMode: MatchMode =
        request.mode === "ranked" && !betaAccess ? "casual" : request.mode;
      setMode(nextMode);
      if (nextDeck !== undefined) setDeckKey(nextDeck);
      startSearch(nextMode, nextDeck ?? "", true);
      if (noticeParam === "opponent-left") setQueueNotice(OPPONENT_LEFT_REQUEUE_NOTICE);
      else window.history.replaceState(null, "", window.location.pathname);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [betaAccess, decks, noticeParam, online, startSearch]);

  const cancelSearch = () => {
    const client = clientRef.current;
    setQueueNotice(null);
    if (client === null) {
      setQueue(null);
      return;
    }
    if (!client.cancel()) {
      disposeClient();
      setQueue(null);
      setNotice(CANCEL_NOTICE);
      setPendingFocus("quick-match");
      return;
    }
    setQueue((current) => (current === null ? current : { ...current, cancelling: true }));
  };

  const hideQueue = () => {
    setQueue((current) => (current === null ? current : { ...current, hidden: true }));
    setPendingFocus("queue-show");
  };

  const showQueue = () => {
    setQueue((current) => (current === null ? current : { ...current, hidden: false }));
    setPendingFocus("queue-hide");
  };

  const retryQueue = () => {
    if (queue !== null) {
      startSearch(queue.kind, queue.deckKey);
      return;
    }
    startSearch(mode, deckKey);
  };

  const chooseMode = (next: MatchMode) => {
    setMode(next === "ranked" && !betaAccess ? "casual" : next);
    setQueueError(null);
    setNotice(null);
    setQueueNotice(null);
  };

  const openPicker = () => {
    setPickerDraft(deckKey);
    setPickerOpen(true);
    clearFeedback();
  };

  const closePicker = (focusKey = "deck-change") => {
    setPickerOpen(false);
    setPickerDraft(undefined);
    setPendingFocus(focusKey);
  };

  const applyDeck = (option: OnlineDeckOption) => {
    setDeckKey(deckOptionKey(option));
    setPickerOpen(false);
    setPickerDraft(undefined);
    clearFeedback();
    setPendingFocus(
      betaAccess && (rankedLocked || rankedUnavailable) ? "mode-ranked" : "quick-match",
    );
  };

  const goHome = () => {
    setView("home");
    setJoinError(null);
    setInlineJoinError(null);
    setWatchError(null);
    setCreateError(null);
    setNotice(null);
  };

  const openPrivate = () => {
    setView("private");
    setJoinError(null);
    setInlineJoinError(null);
    setWatchError(null);
    setNotice(null);
    setPendingFocus("online-create-name");
  };

  const startCreate = useCallback(
    ({
      seatName,
      seed,
      undo,
      deck,
    }: {
      readonly seatName: string;
      readonly seed?: number;
      readonly undo: boolean;
      readonly deck?: DeckChoice;
    }) => {
      connectionRef.current?.dispose();
      setCreateError(null);
      setBusy("create");
      let settled = false;
      const connection = connectOnline({
        url: onlineWsUrl(),
        hello: () => ({
          type: "hello",
          v: PROTOCOL_VERSION,
          action: "create",
          name: seatName,
          ...(seed === undefined ? {} : { seed }),
          ...(undo ? { practice: true } : {}),
          ...(deck === undefined ? {} : { deck }),
          ...(authToken === undefined ? {} : { authToken }),
        }),
        handlers: {
          onStatus(status) {
            if (!settled && (status === "reconnecting" || status === "closed")) {
              settled = true;
              setBusy(null);
              setCreateError("Could not reach the game server.");
              connection.dispose();
            }
          },
          onMessage(message) {
            if (message.type === "welcome") {
              if (message.token !== undefined && message.seat !== undefined) {
                writeOnlineSession(message.roomCode, message.token, message.seat);
              }
              writeOnlineName(seatName, accountId);
              settled = true;
              setBusy(null);
              connection.dispose();
              router.push(`/online/room/${message.roomCode}`);
            } else if (message.type === "error") {
              settled = true;
              setBusy(null);
              setCreateError(message.message);
              connection.dispose();
            }
          },
        },
      });
      connectionRef.current = connection;
    },
    [accountId, authToken, router],
  );

  const createRoom = (event: React.FormEvent) => {
    event.preventDefault();
    if (!online) {
      setCreateError("You're offline. Online play needs a connection.");
      return;
    }
    if (seedError !== null) return;
    if (busy !== null) return;
    startCreate({
      seatName: normalizeOnlineName(name) ?? defaultSeatName,
      ...(parsedSeed.seed === undefined ? {} : { seed: parsedSeed.seed }),
      undo: practice,
    });
  };

  // "Create a room" do /play: cria na chegada, com o deck e o undo escolhidos lá.
  useEffect(() => {
    if (noticeParam !== "create-room" || !online) return;
    const timer = window.setTimeout(() => {
      const request = takeRoomRequest();
      if (request === null) return;
      window.history.replaceState(null, "", window.location.pathname);
      const option = decks.find((candidate) => deckOptionKey(candidate) === request.deckKey);
      if (option !== undefined) setDeckKey(request.deckKey);
      setPractice(request.undo);
      setView("private");
      startCreate({
        seatName: defaultSeatName,
        undo: request.undo,
        ...(option?.isLegal === true ? { deck: deckChoiceOf(option, seatCosmetics) } : {}),
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [decks, defaultSeatName, noticeParam, online, seatCosmetics, startCreate]);

  const goToRoom = (rawCode: string, nameValue: string | undefined) => {
    const normalized = rawCode.trim().toUpperCase();
    if (!ONLINE_ROOM_CODE.test(normalized)) return { ok: false as const, error: ROOM_CODE_ERROR };
    if (nameValue !== undefined) writeOnlineName(nameValue, accountId);
    router.push(`/online/room/${normalized}`);
    return { ok: true as const, code: normalized };
  };

  const joinRoom = (event: React.FormEvent) => {
    event.preventDefault();
    if (!online) {
      setJoinError("You're offline. Online play needs a connection.");
      return;
    }
    setJoinError(null);
    const result = goToRoom(code, normalizeOnlineName(joinName) ?? defaultSeatName);
    if (!result.ok) {
      setJoinError(result.error);
      setPendingFocus("online-join-code");
      return;
    }
    setCode(result.code);
  };

  const joinInline = (event: React.FormEvent) => {
    event.preventDefault();
    if (!online) {
      setInlineJoinError("You're offline. Online play needs a connection.");
      return;
    }
    setInlineJoinError(null);
    const result = goToRoom(inlineJoinCode, defaultSeatName);
    if (!result.ok) {
      setInlineJoinError(result.error);
      setPendingFocus("join-code-inline");
      return;
    }
    setInlineJoinCode(result.code);
  };

  const watchRoom = (event: React.FormEvent) => {
    event.preventDefault();
    if (!online) {
      setWatchError("You're offline. Watching a room needs a connection.");
      return;
    }
    const normalized = watchCode.trim().toUpperCase();
    if (!ONLINE_ROOM_CODE.test(normalized)) {
      setWatchError(ROOM_CODE_ERROR);
      setPendingFocus("watch-room-code-input");
      return;
    }
    setWatchError(null);
    setWatchCode(normalized);
    router.push(`/online/watch/${normalized}`);
  };

  const offlineBanner = !online ? (
    <p className={styles.banner} role="status" data-testid="online-offline-banner">
      You&apos;re offline. Online play needs a connection — practice vs the bot still works offline
      from Play.
    </p>
  ) : null;

  const accountChip = (
    <div className={styles.account} data-testid="account-chip" data-account="signed-in">
      <span className={styles.accountAvatar} aria-hidden="true">
        <User size={18} strokeWidth={1.8} />
      </span>
      <span className={styles.accountText}>
        <span className={styles.accountName} data-testid="account-name">
          {effectiveAccount.name}
        </span>
        <span className={styles.accountSub}>
          {effectiveAccount.rating === undefined
            ? "Signed in"
            : `Ranked ${effectiveAccount.rating}`}
        </span>
      </span>
    </div>
  );

  const deckSummary =
    selectedDeck === undefined ? null : (
      <div className={`${styles.deckRow} ${styles.findDeckRow}`} data-testid="deck-summary">
        <DeckArt option={selectedDeck} size="feature" />
        <span className={styles.deckInfo}>
          <span className={styles.eyebrow}>Your deck</span>
          <span className={styles.deckName} data-testid="selected-deck-name">
            {selectedDeck.name}
          </span>
          <span className={styles.deckMeta}>{deckMeta(selectedDeck)}</span>
          <DeckBadge legal={selectedDeck.isLegal} />
        </span>
        <button
          type="button"
          className={`${styles.secondary} ${styles.deckChange}`}
          data-testid="deck-change"
          aria-label="Change deck"
          disabled={queue !== null}
          onClick={openPicker}
        >
          <RefreshCw aria-hidden="true" size={15} />
          Change
        </button>
      </div>
    );

  const unavailableNotice = rankedUnavailable ? (
    <div
      className={`${styles.notice} ${styles.noticeGold}`}
      id="ranked-note"
      data-testid="ranked-unavailable"
    >
      <span className={styles.noticeIcon} aria-hidden="true">
        <Lock size={16} strokeWidth={1.8} />
      </span>
      <div className={styles.noticeBody}>
        <p className={styles.noticeTitle}>Ranked isn&apos;t available yet</p>
        <p className={styles.noticeText}>
          Ranked play needs the rating service. Play Casual while Ranked is on the way.
        </p>
        <div className={styles.noticeActions}>
          <button
            type="button"
            className={styles.primary}
            data-testid="play-casual"
            onClick={() => {
              chooseMode("casual");
              setPendingFocus("mode-casual");
            }}
          >
            Play Casual instead
          </button>
        </div>
      </div>
    </div>
  ) : null;

  const errorBody =
    queueError === null ? null : (
      <div className={styles.alert} role="alert" data-testid="queue-error">
        <p className={styles.alertTitle}>{queueErrorCopy(queueError).title}</p>
        <p className={styles.alertText}>{queueErrorCopy(queueError).text}</p>
      </div>
    );

  const leaderboardLink =
    betaAccess && mode === "ranked" ? (
      <p className={styles.leaderboardRow}>
        <Link href="/leaderboard" className={styles.leaderboardLink} data-testid="leaderboard-link">
          <Trophy aria-hidden="true" size={14} strokeWidth={1.8} />
          View leaderboard
        </Link>
      </p>
    ) : null;

  const findBody = (() => {
    if (pickerOpen) {
      return (
        <OnlineDeckPicker
          decks={decks}
          selectedKey={pickerDraft ?? deckKey}
          onSelect={setPickerDraft}
          onUse={applyDeck}
          onCancel={() => closePicker()}
        />
      );
    }
    if (queue !== null && !queue.hidden) {
      return (
        <QueuePanel
          view={queue}
          cancelRef={undefined}
          onHide={hideQueue}
          onCancel={cancelSearch}
          onRetry={retryQueue}
        />
      );
    }
    if (queueError !== null) {
      return (
        <div className={styles.findGrid}>
          {selectedDeck === undefined ? null : (
            <div className={styles.findDeckCol}>{deckSummary}</div>
          )}
          <div className={styles.findControls}>
            <MatchModeChoice
              mode={mode}
              account={effectiveAccount}
              showRanked={betaAccess}
              onChange={chooseMode}
            />
            {leaderboardLink}
            {errorBody}
            <div className={styles.ctaRow}>
              <button
                type="button"
                className={styles.primary}
                data-testid="retry-match"
                onClick={retryQueue}
              >
                <RefreshCw aria-hidden="true" size={15} />
                Try again
              </button>
              <p className={styles.hint}>Your deck and mode are kept.</p>
            </div>
          </div>
        </div>
      );
    }
    const ctaLabel = mode === "ranked" ? "Find Ranked match" : "Find Casual match";
    return (
      <div className={styles.findGrid}>
        {selectedDeck === undefined ? null : (
          <div className={styles.findDeckCol}>{deckSummary}</div>
        )}
        <div className={styles.findControls}>
          <MatchModeChoice
            mode={mode}
            account={effectiveAccount}
            rankedLocked={rankedLocked}
            showRanked={betaAccess}
            onChange={chooseMode}
          />
          {leaderboardLink}
          {unavailableNotice}
          {rankedLocked || rankedUnavailable ? null : (
            <div className={styles.ctaRow}>
              <button
                type="button"
                className={styles.primary}
                data-testid="quick-match"
                disabled={selectedDeck?.isLegal === false || !online}
                aria-disabled={!online || undefined}
                onClick={() => startSearch(mode, deckKey)}
              >
                <Search aria-hidden="true" size={16} strokeWidth={1.8} />
                {ctaLabel}
              </button>
              <p className={styles.hint}>You can cancel any time.</p>
              {notice !== null &&
              notice !== ROOM_CLOSED_NOTICE &&
              notice !== OPPONENT_LEFT_NOTICE ? (
                <p className={styles.hint} role="status" data-testid="online-hub-notice">
                  {notice}
                </p>
              ) : null}
            </div>
          )}
        </div>
      </div>
    );
  })();

  const queueBar =
    queue !== null && queue.hidden ? (
      <QueueBar view={queue} onShow={showQueue} onCancel={cancelSearch} onRetry={retryQueue} />
    ) : null;

  const friendCards = (
    <div className={styles.friendGrid}>
      <section className={`${styles.card} ${styles.friendCard}`} aria-labelledby="private-title">
        <div className={styles.friendHead}>
          <span className={styles.friendIcon} aria-hidden="true">
            <Users size={18} strokeWidth={1.8} />
          </span>
          <div className={styles.friendCopy}>
            <h2 id="private-title" className={styles.friendTitle}>
              Private room
            </h2>
            <p className={styles.friendText}>
              Join with a room code, or create one to invite a friend.
            </p>
          </div>
        </div>
        <form className={styles.inlineForm} onSubmit={joinInline}>
          <label className={styles.field}>
            <span className={styles.label}>Room code</span>
            <input
              className={`${styles.input} ${styles.codeInput}`}
              data-testid="join-code-inline"
              name="join-code-inline"
              value={inlineJoinCode}
              maxLength={16}
              placeholder="ABCD2345"
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              aria-invalid={inlineJoinError !== null || undefined}
              aria-describedby={inlineJoinError !== null ? "join-error-inline" : undefined}
              onChange={(event) => setInlineJoinCode(event.target.value.toUpperCase())}
            />
          </label>
          <button
            type="submit"
            className={styles.secondary}
            data-testid="join-room-inline"
            disabled={!online}
          >
            Join room
          </button>
        </form>
        {inlineJoinError !== null ? (
          <p
            className={styles.alert}
            id="join-error-inline"
            role="alert"
            data-testid="join-error-inline"
          >
            {inlineJoinError}
          </p>
        ) : null}
        <button
          type="button"
          className={`${styles.secondary} ${styles.friendAction}`}
          data-testid="open-private"
          disabled={!online}
          onClick={openPrivate}
        >
          <Plus aria-hidden="true" size={15} />
          Create a room
        </button>
      </section>
      <section className={`${styles.card} ${styles.friendCard}`} aria-labelledby="watch-title">
        <div className={styles.friendHead}>
          <span className={styles.friendIcon} aria-hidden="true">
            <Eye size={18} strokeWidth={1.8} />
          </span>
          <div className={styles.friendCopy}>
            <h2 id="watch-title" className={styles.friendTitle}>
              Watch a match
            </h2>
            <p className={styles.friendText}>Enter a room code to watch.</p>
          </div>
        </div>
        <form className={styles.inlineForm} onSubmit={watchRoom} aria-label="Watch a room">
          <label className={styles.field}>
            <span className={styles.label}>Room code to watch</span>
            <input
              className={`${styles.input} ${styles.codeInput}`}
              data-testid="watch-room-code-input"
              name="watch-room-code"
              value={watchCode}
              maxLength={16}
              placeholder="ABCD2345"
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              aria-invalid={watchError !== null || undefined}
              aria-describedby={watchError !== null ? "watch-entry-error" : undefined}
              onChange={(event) => setWatchCode(event.target.value.toUpperCase())}
            />
          </label>
          <button
            type="submit"
            className={styles.secondary}
            data-testid="watch-room"
            disabled={!online}
            aria-disabled={!online}
          >
            <Eye aria-hidden="true" size={15} />
            Watch
          </button>
        </form>
        {watchError !== null ? (
          <p
            className={styles.alert}
            id="watch-entry-error"
            role="alert"
            data-testid="watch-entry-error"
          >
            {watchError}
          </p>
        ) : null}
        <p className={styles.friendHint}>Spectating is read-only — no seat needed.</p>
      </section>
    </div>
  );

  if (view === "private") {
    return (
      <main ref={mainRef} className={styles.hub} data-testid="online-hub" data-view="private">
        <div className={styles.hubInner}>
          <button
            type="button"
            className={styles.backLink}
            data-testid="back-home"
            onClick={goHome}
          >
            <ChevronLeft aria-hidden="true" size={15} />
            Back to play
          </button>
          <header className={styles.pageHead}>
            <div className={styles.pageHeadCopy}>
              <p className={styles.kicker}>Play online</p>
              <h1 className={styles.pageTitle}>Private room</h1>
              <p className={styles.lede}>
                Create a room and share the code, or join a friend&apos;s room.
              </p>
            </div>
            {accountChip}
          </header>
          {offlineBanner}
          <div className={styles.subgrid}>
            <section
              className={`${styles.card} ${styles.createCard}`}
              aria-labelledby="create-title"
            >
              <div className={styles.friendHead}>
                <span className={styles.friendIcon} aria-hidden="true">
                  <Plus size={18} strokeWidth={1.9} />
                </span>
                <div className={styles.friendCopy}>
                  <h2 id="create-title" className={styles.friendTitle}>
                    Create a room
                  </h2>
                  <p className={styles.friendText}>
                    You take Player 1 and share the invite when the lobby opens.
                  </p>
                </div>
              </div>
              <form className={styles.form} onSubmit={createRoom}>
                <label className={styles.field}>
                  <span className={styles.label}>Your name</span>
                  <input
                    className={styles.input}
                    data-testid="online-create-name"
                    name="name"
                    value={name}
                    maxLength={24}
                    placeholder="Player 1"
                    autoComplete="off"
                    onChange={(event) => setName(event.target.value)}
                  />
                </label>
                <details className={styles.details}>
                  <summary>
                    <ChevronRight aria-hidden="true" size={14} />
                    Room options
                  </summary>
                  <div className={styles.detailsBody}>
                    <label className={styles.field}>
                      <span className={styles.label}>Seed (optional)</span>
                      <input
                        className={`${styles.input} ${styles.codeInput}`}
                        data-testid="online-seed"
                        name="seed"
                        inputMode="numeric"
                        value={seedText}
                        placeholder="Random"
                        autoComplete="off"
                        aria-invalid={seedError !== null || undefined}
                        aria-describedby={seedError !== null ? "online-seed-error" : undefined}
                        onChange={(event) => setSeedText(event.target.value.replace(/[^0-9]/g, ""))}
                      />
                    </label>
                    {seedError !== null ? (
                      <p
                        className={styles.alert}
                        id="online-seed-error"
                        role="alert"
                        data-testid="online-seed-error"
                      >
                        {seedError}
                      </p>
                    ) : null}
                    <label className={styles.checkField}>
                      <input
                        type="checkbox"
                        className={styles.checkbox}
                        data-testid="online-practice"
                        name="practice"
                        checked={practice}
                        onChange={(event) => setPractice(event.target.checked)}
                      />
                      <span>
                        <span className={styles.checkLabel}>Practice room (Undo)</span>
                        <span className={styles.checkHint}>
                          Both seats can undo and redo moves. Standard rooms play without Undo.
                        </span>
                      </span>
                    </label>
                  </div>
                </details>
                {createError !== null ? (
                  <p className={styles.alert} role="alert" data-testid="online-hub-error">
                    {createError}
                  </p>
                ) : null}
                <button
                  type="submit"
                  className={styles.primary}
                  data-testid="online-create"
                  disabled={busy !== null || seedError !== null || !online}
                >
                  {busy === "create" ? "Creating room…" : "Create room"}
                </button>
              </form>
            </section>
            <section className={styles.card} aria-labelledby="join-title">
              <div className={styles.friendHead}>
                <span className={styles.friendIcon} aria-hidden="true">
                  <LogIn size={18} strokeWidth={1.8} />
                </span>
                <div className={styles.friendCopy}>
                  <h2 id="join-title" className={styles.friendTitle}>
                    Join with code
                  </h2>
                  <p className={styles.friendText}>Enter the code from the room link.</p>
                </div>
              </div>
              <form className={styles.form} onSubmit={joinRoom}>
                <label className={styles.field}>
                  <span className={styles.label}>Your name</span>
                  <input
                    className={styles.input}
                    data-testid="online-join-name"
                    name="join-name"
                    value={joinName}
                    maxLength={24}
                    placeholder="Player 2"
                    autoComplete="off"
                    onChange={(event) => setJoinName(event.target.value)}
                  />
                </label>
                <label className={styles.field}>
                  <span className={styles.label}>Room code</span>
                  <input
                    className={`${styles.input} ${styles.codeInput}`}
                    data-testid="online-join-code"
                    name="room-code"
                    value={code}
                    maxLength={16}
                    placeholder="ABCD2345"
                    autoCapitalize="characters"
                    autoComplete="off"
                    spellCheck={false}
                    aria-invalid={joinError !== null || undefined}
                    aria-describedby={joinError !== null ? "join-error" : undefined}
                    onChange={(event) => setCode(event.target.value.toUpperCase())}
                  />
                </label>
                {joinError !== null ? (
                  <p className={styles.alert} id="join-error" role="alert" data-testid="join-error">
                    {joinError}
                  </p>
                ) : null}
                <button
                  type="submit"
                  className={styles.secondary}
                  data-testid="online-join"
                  disabled={!online}
                >
                  Join room
                </button>
              </form>
            </section>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main ref={mainRef} className={styles.hub} data-testid="online-hub" data-view="home">
      <div className={styles.hubInner}>
        <header className={styles.pageHead}>
          <div className={styles.pageHeadCopy}>
            <p className={styles.kicker}>Online</p>
            <h1 className={styles.pageTitle}>Play online</h1>
            <p className={styles.lede}>
              {betaAccess
                ? "Pick a deck, then play a stranger in Casual or Ranked, or invite a friend."
                : "Pick a deck, then play a stranger in Casual, or invite a friend."}
            </p>
          </div>
          {accountChip}
        </header>
        {offlineBanner}
        {notice === ROOM_CLOSED_NOTICE || notice === OPPONENT_LEFT_NOTICE ? (
          <p className={styles.banner} role="status" data-testid="online-hub-notice">
            {notice}
          </p>
        ) : null}
        {queueNotice !== null && queue !== null ? (
          <p className={styles.banner} role="status" data-testid="online-hub-notice">
            {queueNotice}
          </p>
        ) : null}
        {queueBar}
        {queue !== null && queue.hidden ? null : (
          <section className={styles.card} aria-labelledby="find-title" data-testid="find-panel">
            <div className={styles.panelHead}>
              <h2 id="find-title" className={styles.cardTitle}>
                Find a match
              </h2>
              <span className={styles.hint}>
                {pickerOpen ? "Choose a deck." : "Choose a deck, then a mode."}
              </span>
            </div>
            {findBody}
          </section>
        )}
        {friendCards}
      </div>
    </main>
  );
}
