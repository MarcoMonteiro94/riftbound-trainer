"use client";

/**
 * A mesa do `/play` (#1301): você de um lado, o oponente do outro e um único
 * botão entre os dois. Um só DOM; o CSS troca o desenho por largura.
 */

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  BookOpen,
  Bot,
  Check,
  Eye,
  Globe,
  History,
  KeyRound,
  Monitor,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  TriangleAlert,
  Trophy,
  UserRound,
  Users,
  WifiOff,
  X,
} from "lucide-react";
import { CardImage } from "@/components/cards/CardImage";
import { DeckSnapshotSync, useOfflineDeckSnapshot } from "@/components/offline/DeckSnapshotSync";
import { useIsOnline } from "@/components/offline/OfflineProvider";
import { RankEmblem } from "@/components/ranks/RankEmblem";
import { DomainGlyphs } from "@/app/decks/deck-art";
import { useLocalDecks, type LocalDeckRecord } from "@/app/decks/local-deck";
import { writeRequeueRequest, writeRoomRequest } from "@/app/online/online-session";
import {
  BOT_LEVEL_LABELS,
  DEFAULT_BOT_LEVEL,
  storeBotLevel,
  storedBotLevel,
} from "@/app/practice/practice-params";
import { cardbackAssetUrl, DEFAULT_SEAT_COSMETICS } from "@/lib/cosmetics";
import { rememberPreference } from "@/lib/offline/store";
import { BOT_LEVELS, type BotLevel } from "@/lib/sim/ai";
import {
  readActiveMatch,
  readMatchResults,
  MATCH_STORE_CHANGE_EVENT,
} from "@/lib/sim/client/match-store";
import {
  subscribeTutorialStore,
  tutorialDone,
  tutorialProgressRaw,
} from "@/lib/sim/client/tutorial-store";
import { DeckWindow } from "./deck-window";
import {
  EQUIPPED_DECK_CHANGE_EVENT,
  normalizeEquippedDeck,
  readEquippedDeck,
  writeEquippedDeck,
} from "./equipped-deck";
import { MatchHistory } from "./match-history";
import { localPlayDecks, type PlayDeckView } from "./play-decks";
import {
  botDeck,
  deckOrigin,
  playDeckName,
  deckProblem,
  matchHref,
  onlineDeckKey,
  parsePlayMode,
  PLAY_BOT_DECK_STORAGE_KEY,
  PLAY_MODE_STORAGE_KEY,
  PLAY_SEAT_DECK_STORAGE_KEY,
  PLAY_TUTORIAL_DISMISSED_KEY,
  SURPRISE_DECK,
  tabOf,
  type FirstChoice,
  type PlayMode,
  type PlayTab,
  type RankLines,
} from "./play-model";
import { PlaySkeleton } from "./play-skeleton";
import { PlayWindow } from "./play-window";
import { useOwnRank } from "./use-own-rank";
import { FIRST_MATCH_DONE_EVENT, hasCompletedFirstMatch } from "./tutorial";
import styles from "./play-screen.module.css";

export interface PlayScreenProps {
  readonly decks: readonly PlayDeckView[];
  readonly savedDecksUnavailable?: boolean;
  /** Conta beta (#1209): só ela vê Ranked e Leaderboard. */
  readonly betaAccess?: boolean;
}

const TABS = [
  { tab: "online", label: "Online", Icon: Globe },
  { tab: "friend", label: "Friend", Icon: Users },
  { tab: "bot", label: "Bot", Icon: Bot },
  { tab: "seat", label: "Same device", Icon: Monitor },
] as const;

const ACTIONS = {
  casual: { label: "Find Casual match", Icon: Search },
  ranked: { label: "Find Ranked match", Icon: Search },
  friend: { label: "Create a room", Icon: Plus },
  bot: { label: "Play vs Bot", Icon: Play },
  seat: { label: "Start game", Icon: Play },
} as const;

const FIRST_OPTIONS: Readonly<Record<"bot" | "seat", readonly [FirstChoice, string][]>> = {
  bot: [
    ["random", "Random"],
    ["you", "Me"],
    ["them", "Bot"],
  ],
  seat: [
    ["random", "Random"],
    ["you", "You"],
    ["them", "Player 2"],
  ],
};

const ROOM_CODE_LENGTH = 8;

const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");

const noEffect = (count: number) =>
  `${count === 1 ? "1 card has" : `${count} cards have`} no effect in the game yet.`;

/** "Garen - Might of Demacia" → "Garen". */
const shortLegend = (name: string) => name.split(" - ")[0]!;

function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function store(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Sem armazenamento a escolha vale só para esta visita.
  }
  rememberPreference(key, value);
}

function subscribeEquipped(onChange: () => void): () => void {
  window.addEventListener(EQUIPPED_DECK_CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EQUIPPED_DECK_CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function subscribePlayed(onChange: () => void): () => void {
  const events = [FIRST_MATCH_DONE_EVENT, MATCH_STORE_CHANGE_EVENT, "storage"];
  for (const name of events) window.addEventListener(name, onChange);
  return () => {
    for (const name of events) window.removeEventListener(name, onChange);
  };
}

const hasPlayed = () =>
  hasCompletedFirstMatch() || readActiveMatch() !== null || readMatchResults().length > 0;

type TutorialStatus = "new" | "inProgress" | "done";

const tutorialStatus = (): TutorialStatus =>
  tutorialDone() ? "done" : tutorialProgressRaw() === "" ? "new" : "inProgress";

/** A sessão pode vencer com a mesa aberta: confere ao voltar para a aba. */
function useSessionExpired(): boolean {
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const probe = () => {
      if (document.visibilityState !== "visible" || navigator.onLine === false) return;
      void fetch("/api/session", { cache: "no-store" })
        .then((response) => {
          if (!cancelled && response.status === 401) setExpired(true);
        })
        .catch(() => {});
    };
    const events = ["pageshow", "online"];
    document.addEventListener("visibilitychange", probe);
    for (const name of events) window.addEventListener(name, probe);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", probe);
      for (const name of events) window.removeEventListener(name, probe);
    };
  }, []);
  return expired;
}

export function PlayScreen(props: PlayScreenProps) {
  // Os rascunhos e as escolhas vivem neste navegador: até lê-los, o esqueleto.
  const localRecords = useLocalDecks();
  if (localRecords === null) return <PlaySkeleton leaderboard={props.betaAccess} />;
  return <PlayBoard {...props} localRecords={localRecords} />;
}

type OpenWindow = "you" | "bot" | "seat" | "options" | "code" | "history" | "unscripted";

function PlayBoard({
  decks: serverDecks,
  savedDecksUnavailable = false,
  betaAccess = true,
  localRecords,
}: PlayScreenProps & { readonly localRecords: readonly LocalDeckRecord[] }) {
  const router = useRouter();
  const online = useIsOnline();
  const expired = useSessionExpired();

  // Offline, o HTML em cache pode não ter todos os decks: completa com a cópia local.
  const snapshot = useOfflineDeckSnapshot(!online);
  const decks = useMemo(() => {
    const known = new Set(serverDecks.map((deck) => deck.id));
    const extra = online ? [] : (snapshot ?? []).filter((deck) => !known.has(deck.id));
    return [...serverDecks, ...extra, ...localPlayDecks(localRecords)].map((deck) => ({
      ...deck,
      name: playDeckName(deck),
    }));
  }, [online, serverDecks, snapshot, localRecords]);
  const deckIds = useMemo(() => decks.map((deck) => deck.id), [decks]);
  const equippedId = useSyncExternalStore(
    subscribeEquipped,
    () => readEquippedDeck(deckIds),
    () => normalizeEquippedDeck(null, deckIds),
  );
  const you = decks.find((deck) => deck.id === equippedId) ?? decks[0]!;

  const [mode, setMode] = useState<PlayMode>(() =>
    parsePlayMode(readStored(PLAY_MODE_STORAGE_KEY), betaAccess),
  );
  const [matchType, setMatchType] = useState<"casual" | "ranked">(
    mode === "ranked" ? "ranked" : "casual",
  );
  const chooseMode = (next: PlayMode) => {
    setMode(next);
    if (next === "casual" || next === "ranked") setMatchType(next);
    store(PLAY_MODE_STORAGE_KEY, next);
  };
  const chooseTab = (tab: PlayTab) => chooseMode(tab === "online" ? matchType : tab);
  const tab = tabOf(mode);

  const [botChoice, setBotChoice] = useState(() => readStored(PLAY_BOT_DECK_STORAGE_KEY));
  const [seatChoice, setSeatChoice] = useState(() => readStored(PLAY_SEAT_DECK_STORAGE_KEY));
  // O sorteio do "Surprise me" vale para a visita e muda a cada vez que é escolhido.
  const [roll, setRoll] = useState(() => Math.random());
  const local = mode === "bot" || mode === "seat";
  const otherChoice = mode === "seat" ? seatChoice : botChoice;
  const other = local ? botDeck(otherChoice, decks, you.id, roll) : undefined;
  const surprise = mode === "bot" && botChoice === SURPRISE_DECK;

  const [level, setLevel] = useState<BotLevel>(() => storedBotLevel() ?? DEFAULT_BOT_LEVEL);
  const chooseLevel = (next: BotLevel) => {
    setLevel(next);
    storeBotLevel(next);
  };
  const [first, setFirst] = useState<FirstChoice>("random");
  const [undo, setUndo] = useState(true);
  const [code, setCode] = useState("");

  const rank = useOwnRank(betaAccess && online);

  const tutorial = useSyncExternalStore(subscribeTutorialStore, tutorialStatus, () => "new");
  const played = useSyncExternalStore(subscribePlayed, hasPlayed, () => true);
  const [dismissed, setDismissed] = useState(() => readStored(PLAY_TUTORIAL_DISMISSED_KEY) === "1");
  const newbie = !dismissed && !played && tutorial === "new";

  const [open, setOpen] = useState<{ kind: OpenWindow; trigger: HTMLElement | null } | null>(
    // O link antigo "Change deck" do fim da partida aponta para a lista de decks.
    () => (window.location.hash === "#saved-decks" ? { kind: "you", trigger: null } : null),
  );
  const show = (kind: OpenWindow, trigger: HTMLElement) => setOpen({ kind, trigger });
  const close = () => {
    setOpen(null);
    if (window.location.hash === "#saved-decks") {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  };

  const problem = deckProblem(you);
  const editHref = you.editHref ?? "/decks";
  const onlineMode = !local;
  const offline = onlineMode && !online;
  const deckKey = onlineDeckKey(you);
  const onlineRefuses = onlineMode && deckKey === null;
  const blocked = problem !== null || offline || onlineRefuses || (local && other === undefined);

  const findOnline = () => {
    if (deckKey === null) return;
    if (mode === "casual" || mode === "ranked") {
      writeRequeueRequest({ mode, deckKey });
      router.push("/online?notice=find-match");
    } else {
      writeRoomRequest({ deckKey, undo });
      router.push("/online?notice=create-room");
    }
  };

  const goClass = cx("btn", newbie ? "btn-secondary" : "btn-primary", styles.go);
  const { label: goLabel, Icon: GoIcon } = ACTIONS[mode];
  const go =
    local && !blocked ? (
      <Link
        href={matchHref({ mode, you: you.id, them: other!.id, level, first })}
        className={goClass}
        data-testid="play-go"
      >
        <GoIcon aria-hidden="true" size={18} />
        {goLabel}
      </Link>
    ) : (
      <button
        type="button"
        className={goClass}
        disabled={blocked}
        onClick={findOnline}
        data-testid="play-go"
      >
        <GoIcon aria-hidden="true" size={18} />
        {goLabel}
      </button>
    );

  const why =
    problem !== null ? (
      <p className={cx(styles.why, styles.deskOnly)} role="status" data-testid="play-why">
        {problem.kind === "short" ? (
          <>
            Your deck has {problem.count} of 40 cards.{" "}
            <Link href={editHref} className={styles.lnk}>
              Add {problem.missing} to play
            </Link>
          </>
        ) : (
          <>
            Your deck isn’t legal yet.{" "}
            <Link href={editHref} className={styles.lnk}>
              Fix deck
            </Link>
          </>
        )}
      </p>
    ) : onlineRefuses && !offline ? (
      <p className={cx(styles.why, styles.deskOnly)} role="status" data-testid="play-why">
        Online play takes Starter and saved decks. Change deck to play online.
      </p>
    ) : (
      <p className={cx(styles.note, styles.deskOnly)}>
        {
          {
            casual: "You can cancel at any time.",
            ranked: rank?.next ? `A win moves you toward ${rank.next}.` : "A win adds rank points.",
            friend: "You get a code to share.",
            bot: "Undo is always available.",
            seat: "Pass the device each turn.",
          }[mode]
        }
      </p>
    );

  const yourLine =
    problem !== null ? (
      <>
        <span className={styles.down}>
          {problem.kind === "short" ? `${problem.count} of 40 cards.` : "Not legal yet."}
        </span>{" "}
        <Link href={editHref} className={styles.lnk}>
          {problem.kind === "short" ? `Add ${problem.missing}` : "Fix deck"}
        </Link>
      </>
    ) : you.unscriptedCount > 0 ? (
      <>
        <span className={styles.wn}>
          <TriangleAlert aria-hidden="true" size={15} />
          {noEffect(you.unscriptedCount)}
        </span>{" "}
        <button
          type="button"
          className={styles.lnk}
          onClick={(event) => show("unscripted", event.currentTarget)}
        >
          See which
        </button>
      </>
    ) : (
      <>
        {deckOrigin(you)}
        <span className={styles.domains}>
          <DomainGlyphs domains={you.domains} />
        </span>
      </>
    );

  const otherName = surprise ? "a surprise deck" : other ? shortLegend(other.legendName) : "";
  const opponentName = {
    online: "Another player",
    friend: "A friend",
    bot: `Bot with ${otherName}`,
    seat: `Player 2 with ${otherName}`,
  }[tab];

  const rankEmblem = (size: number, lines: RankLines) => (
    <RankEmblem tier={lines.tier} size={size} />
  );
  const opponentLine: ReactNode = offline ? (
    <span className={styles.wn}>
      <WifiOff aria-hidden="true" size={15} />
      Needs a connection
    </span>
  ) : (
    {
      casual: "No points at stake.",
      ranked: rank ? (
        <>
          {rankEmblem(15, rank)}
          {rank.progress}
        </>
      ) : (
        "Rank points at stake."
      ),
      friend: "You get a code to share.",
      bot: `${BOT_LEVEL_LABELS[level]}, ${{ random: "random first", you: "you first", them: "bot first" }[first]}`,
      seat: { random: "Random first", you: "You first", them: "Player 2 first" }[first],
    }[mode]
  );

  const levelChoice = (
    <Field label="Level">
      <Segmented
        label="Bot level"
        options={BOT_LEVELS.map((value) => [value, BOT_LEVEL_LABELS[value]] as const)}
        value={level}
        onChange={chooseLevel}
        two
      />
    </Field>
  );
  const firstChoice = (kind: "bot" | "seat") => (
    <Field label="Who goes first">
      <Segmented
        label="Who goes first"
        options={FIRST_OPTIONS[kind]}
        value={first}
        onChange={setFirst}
      />
    </Field>
  );
  const changeOther = (label: string) => (
    <button
      type="button"
      className="btn btn-secondary"
      onClick={(event) => show(mode === "seat" ? "seat" : "bot", event.currentTarget)}
    >
      <RefreshCw aria-hidden="true" size={16} />
      {label}
    </button>
  );

  const join = (event: FormEvent) => {
    event.preventDefault();
    if (code.length === ROOM_CODE_LENGTH && online) router.push(`/online/room/${code}`);
  };
  const watch = () => router.push(`/online/watch/${code}`);
  const codeReady = code.length === ROOM_CODE_LENGTH && online;
  const codeInput = (id?: string) => (
    <input
      id={id}
      className={cx("input", "mono", styles.code)}
      placeholder="ABCD2345"
      maxLength={ROOM_CODE_LENGTH}
      autoComplete="off"
      autoCapitalize="characters"
      spellCheck={false}
      // Na janela do celular o campo já abre focado, com o teclado.
      data-autofocus
      value={code}
      onChange={(event) =>
        setCode(
          event.target.value
            .toUpperCase()
            .replace(/[^A-Z2-9]/g, "")
            .slice(0, ROOM_CODE_LENGTH),
        )
      }
    />
  );

  const desktopControls = {
    online: betaAccess ? (
      <div className={styles.types} role="group" aria-label="Match type">
        {(["casual", "ranked"] as const).map((type) => (
          <button
            key={type}
            type="button"
            className={styles.type}
            aria-pressed={mode === type}
            disabled={offline}
            data-testid={`play-type-${type}`}
            onClick={() => chooseMode(type)}
          >
            <b>{type === "casual" ? "Casual" : "Ranked"}</b>
            <small>
              {type === "casual" ? (
                "No points at stake"
              ) : rank ? (
                <>
                  {rankEmblem(14, rank)}
                  {rank.points}
                </>
              ) : (
                "Rank points at stake"
              )}
            </small>
          </button>
        ))}
      </div>
    ) : (
      <p className={styles.note}>{opponentLine}</p>
    ),
    friend: (
      <>
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={undo}
            onChange={(event) => setUndo(event.target.checked)}
          />
          <span>Both players can undo</span>
        </label>
        <form className={styles.join} onSubmit={join}>
          <label className={styles.joinField}>
            <span className={styles.note}>Have a room code?</span>
            {codeInput()}
          </label>
          <div className={styles.joinActions}>
            <button type="submit" className="btn btn-secondary" disabled={!codeReady}>
              Join
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={!codeReady}
              onClick={watch}
            >
              <Eye aria-hidden="true" size={16} />
              Watch
            </button>
          </div>
        </form>
      </>
    ),
    bot: (
      <>
        {levelChoice}
        {firstChoice("bot")}
        {changeOther("Change bot’s deck")}
      </>
    ),
    seat: (
      <>
        {firstChoice("seat")}
        {changeOther("Change deck")}
      </>
    ),
  }[tab];

  const optionsButtons = (
    <>
      <button
        type="button"
        className="btn btn-secondary"
        onClick={(event) => show("options", event.currentTarget)}
      >
        <Settings2 aria-hidden="true" size={16} />
        Options
      </button>
      {changeOther("Change deck")}
    </>
  );
  const phoneControls = {
    online: betaAccess ? (
      <div className={styles.seg} role="group" aria-label="Match type">
        {(["casual", "ranked"] as const).map((type) => (
          <button
            key={type}
            type="button"
            aria-pressed={mode === type}
            disabled={offline}
            onClick={() => chooseMode(type)}
          >
            {type === "casual" ? "Casual" : "Ranked"}
          </button>
        ))}
      </div>
    ) : null,
    friend: (
      <>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={offline}
          onClick={(event) => show("code", event.currentTarget)}
        >
          <KeyRound aria-hidden="true" size={16} />I have a code
        </button>
        <button
          type="button"
          className={cx("btn", "btn-secondary", styles.toggle)}
          aria-pressed={undo}
          disabled={offline}
          onClick={() => setUndo(!undo)}
        >
          {undo ? <Check aria-hidden="true" size={16} /> : <X aria-hidden="true" size={16} />}
          {undo ? "Undo allowed" : "No undo"}
        </button>
      </>
    ),
    bot: optionsButtons,
    seat: optionsButtons,
  }[tab];

  if (expired) {
    return (
      <main className={styles.page} data-testid="play-expired">
        <div className={`panel ${styles.expired}`}>
          <UserRound aria-hidden="true" size={34} />
          <h1>Your session expired</h1>
          <p>Sign in again and you’ll come back to Play with the same deck.</p>
          {/* Navegação completa: a sessão precisa ser relida pelo servidor. */}
          <a href="/login?next=%2Fplay" className="btn btn-primary">
            Sign in
          </a>
        </div>
      </main>
    );
  }

  const domainColor = (deck: PlayDeckView | undefined) =>
    deck?.domains[0] ? `var(--color-domain-${deck.domains[0]})` : "var(--color-border-hover)";

  return (
    <main
      className={styles.page}
      data-testid="play-hub"
      data-mode={mode}
      data-offline={online ? undefined : "true"}
    >
      <DeckSnapshotSync decks={serverDecks} />
      <div className={styles.screen} data-notice={newbie || !online ? "true" : undefined}>
        <header className={styles.head}>
          <h1>Play</h1>
          <div className={cx(styles.seg, styles.tabs)} role="group" aria-label="Play against">
            {TABS.map(({ tab: id, label, Icon }) => (
              <button
                key={id}
                type="button"
                aria-pressed={tab === id}
                onClick={() => chooseTab(id)}
              >
                <Icon aria-hidden="true" size={16} />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </header>

        {newbie ? (
          <div className={styles.notice} data-testid="guided-tutorial">
            <BookOpen aria-hidden="true" size={20} />
            <b>
              <span className={styles.deskOnly}>First time playing Riftbound?</span>
              <span className={styles.phoneOnly}>First time?</span>
            </b>
            <span className={cx(styles.noticeText, styles.deskOnly)}>
              The guided tutorial takes you through one turn, step by step.
            </span>
            <Link href="/tutorial" className="btn btn-primary" data-testid="guided-tutorial-cta">
              Start tutorial
            </Link>
            <button
              type="button"
              className="btn-icon"
              aria-label="Not now"
              onClick={() => {
                setDismissed(true);
                store(PLAY_TUTORIAL_DISMISSED_KEY, "1");
              }}
            >
              <X aria-hidden="true" size={18} />
            </button>
          </div>
        ) : !online ? (
          // No /play este aviso é o do app: a faixa do shell não se repete aqui.
          <div
            className={cx(styles.notice, styles.warn)}
            role="status"
            data-testid="offline-banner"
          >
            <WifiOff aria-hidden="true" size={18} />
            <p>You’re offline. Bot and Same device still work.</p>
          </div>
        ) : null}

        <section
          className={cx("panel", styles.table)}
          style={
            {
              "--y": domainColor(you),
              "--o": domainColor(surprise ? undefined : other),
            } as CSSProperties
          }
          aria-label="Match setup"
          data-testid="prematch"
        >
          <div className={cx(styles.side, styles.me)} data-testid="play-you">
            <div className={styles.text}>
              <p className={styles.who}>You</p>
              <h2>{you.name}</h2>
              <p className={styles.note}>{yourLine}</p>
              {onlineRefuses && problem === null && !offline ? (
                <p className={cx(styles.note, styles.phoneOnly)}>
                  <span className={styles.wn}>Not available online.</span>
                </p>
              ) : null}
              <button
                type="button"
                className="btn btn-secondary"
                onClick={(event) => show("you", event.currentTarget)}
              >
                <RefreshCw aria-hidden="true" size={16} />
                Change deck
              </button>
            </div>
            <div className={styles.art}>
              <CardImage
                src={you.artUrls[0]}
                sizes="220px"
                priority
                frameClassName={styles.frame}
              />
              <button
                type="button"
                className={styles.artButton}
                aria-label={`Change your deck: ${you.name}`}
                onClick={(event) => show("you", event.currentTarget)}
              />
            </div>
          </div>

          <div className={styles.mid}>
            <span className={styles.vs} aria-hidden="true">
              VS
            </span>
            {go}
            {why}
          </div>

          <div className={cx(styles.side, styles.op)} data-testid="play-opponent">
            {other && !surprise ? (
              <div className={styles.art}>
                <CardImage src={other.artUrls[0]} sizes="220px" frameClassName={styles.frame} />
                <button
                  type="button"
                  className={styles.artButton}
                  aria-label={`Change deck: ${other.name}`}
                  onClick={(event) => show(mode === "seat" ? "seat" : "bot", event.currentTarget)}
                />
              </div>
            ) : (
              <div className={cx(styles.art, styles.cardBack)}>
                <span
                  style={{
                    backgroundImage: `url(${cardbackAssetUrl(DEFAULT_SEAT_COSMETICS.cardback)})`,
                  }}
                />
                {surprise ? (
                  <button
                    type="button"
                    className={styles.artButton}
                    aria-label="Change deck: Surprise me"
                    onClick={(event) => show("bot", event.currentTarget)}
                  />
                ) : null}
              </div>
            )}
            <div className={styles.text}>
              <h2>{opponentName}</h2>
              <p className={cx(styles.note, styles.phoneOnly)}>{opponentLine}</p>
              {other && !surprise && other.unscriptedCount > 0 ? (
                <p className={styles.note}>
                  <span className={styles.wn}>
                    <TriangleAlert aria-hidden="true" size={15} />
                    {noEffect(other.unscriptedCount)}
                  </span>
                </p>
              ) : null}
              <div className={cx(styles.controls, styles.deskOnly)}>{desktopControls}</div>
              <div className={cx(styles.controls, styles.phoneOnly)}>{phoneControls}</div>
            </div>
          </div>
        </section>

        <div className={styles.links} data-testid="play-record-links">
          {newbie ? null : (
            <Link
              href="/tutorial"
              className={styles.lnk2}
              data-testid="guided-tutorial-cta"
              data-status={tutorial}
            >
              <BookOpen aria-hidden="true" size={16} />
              {tutorial === "inProgress" ? "Resume tutorial" : "Tutorial"}
            </Link>
          )}
          <button
            type="button"
            className={styles.lnk2}
            data-testid="play-history"
            onClick={(event) => show("history", event.currentTarget)}
          >
            <History aria-hidden="true" size={16} />
            History
          </button>
          {betaAccess ? (
            <Link href="/leaderboard" className={styles.lnk2} data-testid="play-leaderboard-link">
              <Trophy aria-hidden="true" size={16} />
              Leaderboard
            </Link>
          ) : null}
        </div>
      </div>

      {open?.kind === "you" || open?.kind === "bot" || open?.kind === "seat" ? (
        <DeckWindow
          title={{ you: "Choose your deck", bot: "Bot’s deck", seat: "Player 2’s deck" }[open.kind]}
          decks={decks}
          selected={
            open.kind === "you"
              ? you.id
              : open.kind === "bot" && surprise
                ? SURPRISE_DECK
                : (other?.id ?? null)
          }
          opponent={open.kind !== "you"}
          surprise={open.kind === "bot"}
          savedDecksUnavailable={savedDecksUnavailable}
          returnFocus={open.trigger}
          onClose={close}
          onPick={(id) => {
            if (open.kind === "you") {
              writeEquippedDeck(id);
            } else if (open.kind === "bot") {
              setBotChoice(id);
              store(PLAY_BOT_DECK_STORAGE_KEY, id);
              if (id === SURPRISE_DECK) setRoll(Math.random());
            } else {
              setSeatChoice(id);
              store(PLAY_SEAT_DECK_STORAGE_KEY, id);
            }
            close();
          }}
        />
      ) : null}

      {open?.kind === "options" && local ? (
        <PlayWindow
          title={mode === "bot" ? "Bot options" : "Match options"}
          placement="sheet"
          returnFocus={open.trigger}
          onClose={close}
        >
          <div className={styles.sheetBody}>
            {mode === "bot" ? levelChoice : null}
            {firstChoice(mode)}
          </div>
        </PlayWindow>
      ) : null}

      {open?.kind === "code" ? (
        <PlayWindow
          title="Enter the room code"
          placement="top"
          returnFocus={open.trigger}
          onClose={close}
        >
          <form className={cx(styles.join, styles.joinSheet)} onSubmit={join}>
            <label className={cx(styles.note, styles.joinLabel)} htmlFor="play-room-code">
              8 letters and numbers
            </label>
            {codeInput("play-room-code")}
            <button type="submit" className="btn btn-primary" disabled={!codeReady}>
              Join
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={!codeReady}
              onClick={watch}
            >
              <Eye aria-hidden="true" size={16} />
              Watch instead
            </button>
          </form>
        </PlayWindow>
      ) : null}

      {open?.kind === "history" ? (
        <PlayWindow title="Match history" returnFocus={open.trigger} onClose={close}>
          <MatchHistory
            showFullHistory={betaAccess}
            empty={<p className={styles.note}>No matches yet. Finished matches show up here.</p>}
          />
        </PlayWindow>
      ) : null}

      {open?.kind === "unscripted" ? (
        <PlayWindow title="Cards with no effect yet" returnFocus={open.trigger} onClose={close}>
          <ul className={styles.unscripted}>
            {(you.unscriptedCards ?? []).map((card) => (
              <li key={card.name}>
                <span>{card.name}</span>
                <span className="mono">×{card.count}</span>
              </li>
            ))}
          </ul>
        </PlayWindow>
      ) : null}
    </main>
  );
}

function Field({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className={styles.field}>
      <span className={styles.note} aria-hidden="true">
        {label}
      </span>
      {children}
    </div>
  );
}

function Segmented<Value extends string>({
  label,
  options,
  value,
  onChange,
  two = false,
}: {
  readonly label: string;
  readonly options: readonly (readonly [Value, string])[];
  readonly value: Value;
  readonly onChange: (value: Value) => void;
  /** Quatro opções quebram em 2×2 na coluna estreita. */
  readonly two?: boolean;
}) {
  return (
    <div className={cx(styles.seg, two && styles.segFour)} role="group" aria-label={label}>
      {options.map(([id, text]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}>
          {text}
        </button>
      ))}
    </div>
  );
}
