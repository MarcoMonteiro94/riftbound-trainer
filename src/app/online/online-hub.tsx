"use client";

/**
 * Sala com amigo do `/online` (craft #996): criar, entrar por código e assistir.
 * A busca de partida vive na mesa do Play (#1302); esta tela fica até a #1303.
 * Toda a área exige sessão logada (#1042); o token vai no handshake WS.
 */

import { ChevronLeft, ChevronRight, Eye, LogIn, Plus, User, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { connectOnline, type OnlineConnection } from "@/lib/sim/online/connection";
import { PROTOCOL_VERSION, type DeckChoice } from "@/lib/sim/online";
import { DEFAULT_SEAT_COSMETICS, type SeatCosmetics } from "@/lib/cosmetics";
import { useIsOnline } from "@/components/offline/OfflineProvider";
import { deckChoiceOf, deckOptionKey, type OnlineDeckOption } from "./online-decks";
import {
  ONLINE_ROOM_CODE,
  normalizeOnlineName,
  onlineWsUrl,
  readOnlineAuthToken,
  takeRoomRequest,
  writeOnlineName,
  writeOnlineSession,
} from "./online-session";
import styles from "./online.module.css";

/** Conta logada exibida na tela (o nome vem do servidor). */
export interface OnlineAccount {
  readonly kind: "signed-in";
  readonly name: string;
}

export interface OnlineHubProps {
  /** `?seed=<n>` is only for tests/replay; absent means a random seed on the server. */
  readonly seedParam?: string;
  /** `?notice=create-room` creates the room asked for at `/play`. */
  readonly noticeParam?: string;
  /** Starters and saved decks (the room asked for at `/play` carries one). */
  readonly decks?: readonly OnlineDeckOption[];
  /** Conta logada exibida no hub (nome vem do servidor). */
  readonly account: OnlineAccount;
  /** Id da conta logada: escopa o nome escolhido no hub (#1243). */
  readonly accountId?: string;
  /** Access token da sessão Supabase (lido no servidor) para o handshake WS. */
  readonly authToken?: string;
  /** Cosméticos do assento (perfil premium); default Archive Gold. */
  readonly seatCosmetics?: SeatCosmetics;
}

type View = "home" | "private";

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

const ROOM_CODE_ERROR = "Enter a room code (4–16 uppercase letters and digits).";
const subscribeAuthToken = () => () => {};

export function OnlineHub({
  seedParam,
  noticeParam,
  decks = [],
  account,
  accountId,
  authToken: serverAuthToken,
  seatCosmetics = DEFAULT_SEAT_COSMETICS,
}: OnlineHubProps) {
  const router = useRouter();
  const online = useIsOnline();
  const mainRef = useRef<HTMLElement | null>(null);
  const connectionRef = useRef<OnlineConnection | null>(null);

  const [view, setView] = useState<View>("home");
  const authTokenSnapshot = useCallback(
    () => readOnlineAuthToken(serverAuthToken),
    [serverAuthToken],
  );
  const authToken = useSyncExternalStore(subscribeAuthToken, authTokenSnapshot, authTokenSnapshot);
  const [pendingFocus, setPendingFocus] = useState<string | null>(null);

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
  useEffect(() => {
    const root = mainRef.current;
    if (pendingFocus === null || root === null) return;
    const target = root.querySelector<HTMLElement>(`[data-testid="${pendingFocus}"]`);
    target?.focus({ preventScroll: true });
    setPendingFocus(null);
  }, [pendingFocus]);

  useEffect(
    () => () => {
      connectionRef.current?.dispose();
      connectionRef.current = null;
    },
    [],
  );

  const goHome = () => {
    setView("home");
    setJoinError(null);
    setInlineJoinError(null);
    setWatchError(null);
    setCreateError(null);
  };

  const openPrivate = () => {
    setView("private");
    setJoinError(null);
    setInlineJoinError(null);
    setWatchError(null);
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
          {account.name}
        </span>
        <span className={styles.accountSub}>Signed in</span>
      </span>
    </div>
  );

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
            <p className={styles.lede}>Create a room, join a friend or watch a match.</p>
          </div>
          {accountChip}
        </header>
        {offlineBanner}
        {friendCards}
      </div>
    </main>
  );
}
