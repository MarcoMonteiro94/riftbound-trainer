"use client";

/**
 * A mesa do `/play` (#1301): você de um lado, o oponente do outro e um único
 * botão entre os dois. Um só DOM; o CSS troca o desenho por largura.
 */

import { useUpdateHold } from "@/components/offline/use-update-hold";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type FormEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import {
  BookOpen,
  Bot,
  Check,
  Eye,
  KeyRound,
  LoaderCircle,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  TriangleAlert,
  UserRound,
  WifiOff,
  X,
} from "lucide-react";
import { CardImage } from "@/components/cards/CardImage";
import { DeckSnapshotSync, useOfflineDeckSnapshot } from "@/components/offline/DeckSnapshotSync";
import { useIsOnline } from "@/components/offline/OfflineProvider";
import { RankEmblem } from "@/components/ranks/RankEmblem";
import { useLocalDecks, type LocalDeckRecord } from "@/app/decks/local-deck";
import { deckChoiceOf, deckOptionKey, onlineDeckOptions } from "@/app/online/online-decks";
import {
  ONLINE_SERIES_ENABLED,
  takePendingMatch,
  takeRequeueRequest,
} from "@/app/online/online-session";
import {
  BOT_LEVEL_LABELS,
  DEFAULT_BOT_LEVEL,
  storeBotLevel,
  storedBotLevel,
} from "@/app/practice/practice-params";
import { cardbackAssetUrl, DEFAULT_SEAT_COSMETICS, type SeatCosmetics } from "@/lib/cosmetics";
import { rememberPreference } from "@/lib/offline/store";
import { BOT_LEVELS, type BotLevel } from "@/lib/sim/ai";
import type { LegendLook } from "@/lib/sim/cards/legend-art";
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
import { localPlayDecks, type PlayDeckView } from "./play-decks";
import {
  bestOfFor,
  formatCaption,
  parsePlayFormat,
  PLAY_FORMAT_STORAGE_KEY,
  type MatchFormat,
  botDeck,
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
import { SearchNoticeBar, searchView } from "./play-search";
import { PlaySkeleton } from "./play-skeleton";
import { cx, domainColor, MySide, noEffect, RecordLinks, TableHeader } from "./table-parts";
import { PlayWindow } from "./play-window";
import { useMatchSearch } from "./use-match-search";
import { useOwnRank } from "./use-own-rank";
import { ENTRY_ERROR_TEXT, useRoomEntry } from "./use-room-entry";
import { FIRST_MATCH_DONE_EVENT, hasCompletedFirstMatch } from "./tutorial";
import styles from "./play-screen.module.css";

export interface PlayScreenProps {
  readonly decks: readonly PlayDeckView[];
  readonly savedDecksUnavailable?: boolean;
  /** Conta beta (#1209): só ela vê Ranked e Leaderboard. */
  readonly betaAccess?: boolean;
  /** O que a fila online precisa da conta (#1302). */
  readonly account?: {
    readonly name: string;
    readonly authToken?: string;
    readonly seatCosmetics?: SeatCosmetics;
  };
  /** Nome da Legend → arte e Domain, para o oponente encontrado. */
  readonly legends?: Readonly<Record<string, LegendLook>>;
  /** `/online` abre no modo Online, sem trocar o modo lembrado do `/play`. */
  readonly initialMode?: "casual" | "ranked" | "friend";
  /** `?notice=` do `/online`. */
  readonly notice?: string;
  /** `?code=` do `/online`: o código que não deu para entrar. */
  readonly roomCode?: string;
  /** `?seed=` do `/online` (só testes). */
  readonly seed?: number;
  readonly route?: "play" | "online";
}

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

const FORMAT_OPTIONS: readonly (readonly [MatchFormat, string])[] = [
  ["bo3", "Best of 3"],
  ["bo1", "One game"],
];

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

type OpenWindow = "you" | "bot" | "seat" | "options" | "code";

function PlayBoard({
  decks: serverDecks,
  savedDecksUnavailable = false,
  betaAccess = true,
  localRecords,
  account,
  legends = {},
  initialMode,
  notice,
  roomCode: linkedCode,
  seed,
  route = "play",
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

  const options = useMemo(() => onlineDeckOptions(decks), [decks]);
  const { name: accountName = "Player", authToken, seatCosmetics } = account ?? {};
  const setup = useMemo(
    () => ({
      decks: options,
      accountName,
      seatCosmetics: seatCosmetics ?? DEFAULT_SEAT_COSMETICS,
      ...(authToken === undefined ? {} : { authToken }),
    }),
    [options, accountName, seatCosmetics, authToken],
  );
  const { search, now, start, cancel, enter, dismiss, announce } = useMatchSearch(setup, online);
  const view = searchView(search, now);
  const entry = useRoomEntry({
    accountName,
    ...(authToken === undefined ? {} : { authToken }),
    onNotice: announce,
  });
  const creating = entry.phase === "creating";
  const { setError: setEntryError } = entry;
  const busy = view !== null || creating;
  const found = search.phase === "found";
  const notified = search.phase === "found" ? null : search.notice;
  // #1459: na fila e criando/entrando numa sala não há aviso nem recarga.
  useUpdateHold(search.phase !== "idle" || entry.phase !== "idle" ? "live" : null);
  const goRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (found) goRef.current?.focus({ preventScroll: true });
  }, [found]);

  const [mode, setMode] = useState<PlayMode>(() =>
    parsePlayMode(initialMode ?? readStored(PLAY_MODE_STORAGE_KEY), betaAccess),
  );
  const [matchType, setMatchType] = useState<"casual" | "ranked">(
    mode === "ranked" ? "ranked" : "casual",
  );
  const chooseMode = (next: PlayMode) => {
    dismiss();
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
  const [format, setFormat] = useState<MatchFormat>(() =>
    parsePlayFormat(readStored(PLAY_FORMAT_STORAGE_KEY)),
  );
  const chooseFormat = (next: MatchFormat) => {
    setFormat(next);
    store(PLAY_FORMAT_STORAGE_KEY, next);
  };
  const bestOf = ONLINE_SERIES_ENABLED ? bestOfFor(mode, format) : undefined;
  const [undo, setUndo] = useState(true);
  const [code, setCode] = useState(linkedCode ?? "");

  const rank = useOwnRank(betaAccess && online);

  const tutorial = useSyncExternalStore<TutorialStatus>(
    subscribeTutorialStore,
    tutorialStatus,
    () => "new",
  );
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

  // Chegadas pelo `/online`: partida ainda não aberta, volta à fila e sala fechada.
  const arrived = useRef(false);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (arrived.current) return;
      arrived.current = true;
      const pending = takePendingMatch();
      if (pending !== null) {
        router.replace(`/online/room/${pending}`);
        return;
      }
      if (notice === "room-closed") {
        announce({ kind: "room-closed" });
        window.history.replaceState(null, "", window.location.pathname);
        return;
      }
      if (notice === "no-room" || notice === "room-full") {
        setEntryError(notice === "no-room" ? "nocode" : "full");
        // No celular o campo vive na janela do alto.
        if (window.matchMedia("(max-width: 979.98px)").matches) {
          setOpen({ kind: "code", trigger: null });
        }
        window.history.replaceState(null, "", window.location.pathname);
        return;
      }
      if ((notice !== "opponent-left" && notice !== "find-match") || !navigator.onLine) return;
      const request = takeRequeueRequest();
      if (request === null) {
        if (notice === "opponent-left") announce({ kind: "opponent-left" });
        return;
      }
      const wanted = decks.find((deck) => onlineDeckKey(deck) === request.deckKey) ?? you;
      const key = onlineDeckKey(wanted);
      if (key === null || !wanted.isLegal) return;
      const next = request.mode === "ranked" && betaAccess ? "ranked" : "casual";
      writeEquippedDeck(wanted.id);
      setMode(next);
      setMatchType(next);
      // A busca que recomeça pede o formato da partida que não aconteceu.
      const asked = next === "ranked" ? 3 : request.bestOf;
      setFormat(asked === 3 ? "bo3" : "bo1");
      start(
        next,
        key,
        ONLINE_SERIES_ENABLED ? asked : undefined,
        notice === "opponent-left" ? (request.opponentName ?? null) : undefined,
      );
      if (notice === "find-match") {
        window.history.replaceState(null, "", window.location.pathname);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [announce, betaAccess, decks, notice, router, setEntryError, start, you]);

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
      start(mode, deckKey, bestOf);
    } else {
      const option = options.find((candidate) => deckOptionKey(candidate) === deckKey);
      dismiss();
      entry.create({
        undo,
        ...(bestOf === undefined ? {} : { bestOf }),
        ...(seed === undefined ? {} : { seed }),
        ...(option?.isLegal === true
          ? { deck: deckChoiceOf(option, seatCosmetics ?? DEFAULT_SEAT_COSMETICS) }
          : {}),
      });
    }
  };

  // Um só botão no meio da mesa, do "Find match" ao "Enter now".
  // A sala não tem o convite: sai já no "Creating room", para a mesa não pular (#1303).
  const welcome = newbie && entry.phase === "idle";
  const goClass = cx("btn", newbie ? "btn-secondary" : "btn-primary", styles.go);
  const retry = notified?.kind === "noserver" || notified?.kind === "rate";
  const action = ((): {
    readonly label: ReactNode;
    readonly testId: string;
    readonly className: string;
    readonly disabled?: boolean;
    readonly busy?: boolean;
    readonly onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
  } => {
    if (search.phase === "found") {
      return search.connected
        ? {
            label: (
              <>
                Enter now
                <span className={cx("num", styles.count, styles.phoneOnly)} aria-hidden="true">
                  {view?.clock}
                </span>
              </>
            ),
            testId: "match-found-enter",
            className: cx("btn", "btn-primary", styles.go),
            onClick: enter,
          }
        : {
            label: "Waiting for them",
            testId: "match-found-enter",
            className: cx("btn", "btn-primary", styles.go),
            disabled: true,
          };
    }
    if (search.phase === "searching") {
      return search.joined
        ? {
            label: search.cancelling ? "Cancelling…" : "Cancel search",
            testId: "queue-cancel",
            className: cx("btn", "btn-secondary", styles.go),
            disabled: search.cancelling,
            // O segundo clique de um duplo clique em "Find match" cai aqui.
            onClick: (event) => {
              if (event.detail <= 1) cancel();
            },
          }
        : {
            label: (
              <>
                <LoaderCircle className={styles.spin} aria-hidden="true" size={18} />
                Connecting
              </>
            ),
            testId: "queue-connecting",
            className: cx("btn", "btn-primary", styles.go),
            // `aria-disabled` para o foco não se perder no botão.
            busy: true,
          };
    }
    if (creating) {
      return {
        label: (
          <>
            <LoaderCircle className={styles.spin} aria-hidden="true" size={18} />
            Creating room
          </>
        ),
        testId: "room-creating",
        className: cx("btn", "btn-primary", styles.go),
        busy: true,
      };
    }
    if (notified?.kind === "newver") {
      return {
        label: (
          <>
            <RefreshCw aria-hidden="true" size={18} />
            Reload
          </>
        ),
        testId: "play-reload",
        className: cx("btn", "btn-primary", styles.go),
        onClick: () => window.location.reload(),
      };
    }
    const { label, Icon } = ACTIONS[mode];
    return {
      label: retry ? (
        "Try again"
      ) : (
        <>
          <Icon aria-hidden="true" size={18} />
          {label}
        </>
      ),
      testId: retry ? "retry-match" : "play-go",
      className: goClass,
      disabled: blocked,
      onClick: findOnline,
    };
  })();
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
        ref={goRef}
        type="button"
        className={action.className}
        disabled={action.disabled}
        aria-disabled={action.busy || undefined}
        aria-busy={action.busy || undefined}
        onClick={action.onClick}
        data-testid={action.testId}
      >
        {action.label}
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
      <p className={cx(styles.note, styles.deskOnly)} data-testid="format-caption">
        {mode === "bot"
          ? "Undo is always available."
          : mode === "seat"
            ? "Pass the device each turn."
            : formatCaption(bestOf)}
      </p>
    );

  const otherName = surprise ? "a surprise deck" : other ? shortLegend(other.legendName) : "";
  // "with Garen" quebra junto: nunca o nome sozinho na segunda linha.
  const withDeck = <span className={styles.nowrap}>with {otherName}</span>;
  const opponentName: ReactNode = {
    online: "Another player",
    friend: "A friend",
    bot: <>Bot {withDeck}</>,
    seat: <>Player 2 {withDeck}</>,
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

  const codeReady = code.length === ROOM_CODE_LENGTH && online;
  const joining = entry.phase === "joining";
  const joinReady = codeReady && !joining && entry.error === null;
  const join = (event: FormEvent) => {
    event.preventDefault();
    if (joinReady) entry.join(code);
  };
  const watch = () => router.push(`/online/watch/${code}`);
  const watchReady = codeReady && entry.error !== "nocode";
  const codeLabel = (hint: string) =>
    entry.error === null ? (
      hint
    ) : (
      <span className={styles.down} role="alert" data-testid="join-error">
        {ENTRY_ERROR_TEXT[entry.error]}
      </span>
    );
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
      data-testid="room-code-input"
      aria-invalid={entry.error !== null || undefined}
      onChange={(event) => {
        entry.clearError();
        setCode(
          event.target.value
            .toUpperCase()
            .replace(/[^A-Z2-9]/g, "")
            .slice(0, ROOM_CODE_LENGTH),
        );
      }}
    />
  );

  const formatSwitch = (
    <Segmented
      label="Format"
      options={FORMAT_OPTIONS}
      value={format}
      onChange={chooseFormat}
      // A partida contra o bot roda no navegador: o formato vale sem rede (#1498).
      disabled={offline && !local}
    />
  );
  // Casual e Ranked ocupam o mesmo lugar, para trocar o tipo não mover nada.
  // Sem beta não há Ranked: nem o texto dele pode estar na página.
  const onlineFormat = (chosen: ReactNode, fixed: ReactNode) => {
    if (!ONLINE_SERIES_ENABLED) return null;
    if (!betaAccess) return chosen;
    return (
      <div className={styles.swap}>
        <div data-off={mode === "ranked" || undefined}>{chosen}</div>
        <div data-off={mode !== "ranked" || undefined}>{fixed}</div>
      </div>
    );
  };
  const desktopFormat = onlineFormat(
    <Field label="Format" className={styles.format}>
      {formatSwitch}
    </Field>,
    <Field label="Format" className={styles.format}>
      <p className={styles.fixed}>
        <Check aria-hidden="true" size={16} />
        <span>
          Best of 3<small>Always in Ranked</small>
        </span>
      </p>
    </Field>,
  );
  const phoneFormat = onlineFormat(
    formatSwitch,
    <p className={cx(styles.note, styles.rankedFormat)}>{formatCaption(3)}</p>,
  );
  const friendUndo = bestOf === undefined;

  const desktopControls = {
    online: betaAccess ? (
      <>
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
        {desktopFormat}
      </>
    ) : (
      <>
        <p className={styles.note}>{opponentLine}</p>
        {desktopFormat}
      </>
    ),
    friend: (
      <>
        {ONLINE_SERIES_ENABLED ? (
          <Field label="Format" className={styles.format}>
            {formatSwitch}
          </Field>
        ) : null}
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={undo && friendUndo}
            disabled={!friendUndo}
            data-testid="online-practice"
            onChange={(event) => setUndo(event.target.checked)}
          />
          <span>{friendUndo ? "Both players can undo" : "Undo needs One game"}</span>
        </label>
        <form className={styles.join} onSubmit={join}>
          <label className={styles.joinField}>
            <span className={cx(styles.note, styles.codeLabel)}>
              {codeLabel("Have a room code?")}
            </span>
            {codeInput()}
          </label>
          <div className={styles.joinActions}>
            <button
              type="submit"
              className="btn btn-secondary"
              disabled={!joinReady}
              data-testid="room-join"
            >
              {joining ? "Joining…" : "Join"}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={!watchReady}
              onClick={watch}
              data-testid="room-watch"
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
        <Field label="Format" className={styles.format}>
          {formatSwitch}
        </Field>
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
      <>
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
        {phoneFormat}
      </>
    ) : (
      phoneFormat
    ),
    friend: (
      <>
        {ONLINE_SERIES_ENABLED ? formatSwitch : null}
        <div className={styles.pair}>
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
            aria-pressed={undo && friendUndo}
            disabled={offline || !friendUndo}
            onClick={() => setUndo(!undo)}
            data-testid="online-practice-toggle"
          >
            {undo && friendUndo ? (
              <Check aria-hidden="true" size={16} />
            ) : (
              <X aria-hidden="true" size={16} />
            )}
            {undo && friendUndo ? "Undo allowed" : "No undo"}
          </button>
        </div>
      </>
    ),
    bot: (
      <>
        {formatSwitch}
        {/* Com o formato são três controles: nas telas baixas eles se arrumam como na
            aba Friend. */}
        <div className={styles.pair}>{optionsButtons}</div>
      </>
    ),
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

  const foundLegend = search.phase === "found" ? search.opponent.legend : undefined;
  const foundLook = foundLegend === undefined ? undefined : legends[foundLegend];
  const opponentColor = creating
    ? domainColor(undefined)
    : found
      ? foundLook?.domain
        ? `var(--color-domain-${foundLook.domain})`
        : "var(--color-border-hover)"
      : domainColor(busy || surprise ? undefined : other);
  const botInstead = view?.quiet ? (
    <button
      type="button"
      className="btn btn-secondary"
      data-testid="play-bot-instead"
      onClick={() => {
        cancel();
        chooseMode("bot");
      }}
    >
      <Bot aria-hidden="true" size={16} />
      Play vs Bot instead
    </button>
  ) : null;
  const cancelConnecting =
    creating || (search.phase === "searching" && !search.joined) ? (
      <div className={styles.quit}>
        <button
          type="button"
          className={cx("btn", "btn-ghost", creating && entry.entered && styles.ghost)}
          disabled={creating && entry.entered}
          data-testid={creating ? "room-cancel" : "queue-cancel"}
          onClick={creating ? entry.cancel : cancel}
        >
          Cancel
        </button>
      </div>
    ) : null;

  return (
    <main
      className={styles.page}
      data-testid={route === "online" ? "online-hub" : "play-hub"}
      data-mode={mode}
      data-offline={online ? undefined : "true"}
    >
      <DeckSnapshotSync decks={serverDecks} />
      <p
        className={styles.sr}
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-testid={search.phase === "searching" ? "queue-status" : "play-announcement"}
      >
        {view?.announcement ??
          (search.phase === "idle" && search.cancelled ? "Search cancelled." : "")}
      </p>
      <div
        className={styles.screen}
        data-notice={notified !== null || welcome || !online ? "true" : undefined}
      >
        <TableHeader tab={tab} disabled={busy} onChoose={chooseTab} />

        {notified !== null ? (
          <SearchNoticeBar notice={notified} onDismiss={dismiss} />
        ) : welcome ? (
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
              "--o": opponentColor,
            } as CSSProperties
          }
          aria-label="Match setup"
          data-testid="prematch"
          data-phase={search.phase === "idle" ? undefined : search.phase}
          data-hit={search.phase === "found" && search.connected ? "true" : undefined}
        >
          <MySide
            deck={you}
            canChange={!busy}
            onChange={(trigger) => show("you", trigger)}
            extra={
              onlineRefuses && problem === null && !offline ? (
                <p className={cx(styles.note, styles.phoneOnly)}>
                  <span className={styles.wn}>Not available online.</span>
                </p>
              ) : null
            }
          />

          <div className={styles.mid}>
            {/* Acima e abaixo do botão, alturas fixas: ele não muda de lugar. */}
            <div className={styles.above}>
              {view === null || view.clock === null ? (
                <span className={styles.vs} aria-hidden="true">
                  VS
                </span>
              ) : (
                <>
                  <p className={cx(styles.midTitle, styles.deskOnly)}>{view.title}</p>
                  {view.format === null ? null : (
                    <p className={cx(styles.note, styles.deskOnly)} data-testid="match-format">
                      {view.format}
                    </p>
                  )}
                  <p
                    className={cx("num", styles.big, styles.deskOnly, view.stopped && styles.dim)}
                    role="timer"
                    aria-label={view.clockLabel}
                    data-testid={found ? "match-found-countdown" : "queue-timer"}
                  >
                    {view.clock}
                  </p>
                </>
              )}
            </div>
            {go}
            <div className={styles.below}>{busy ? null : why}</div>
          </div>

          <div className={cx(styles.side, styles.op)} data-testid="play-opponent">
            {found && foundLook?.art !== undefined ? (
              <div
                className={cx(styles.art, search.connected ? styles.flip : styles.gone)}
                data-testid="match-found-legend-art"
              >
                <CardImage src={foundLook.art} sizes="220px" frameClassName={styles.frame} />
              </div>
            ) : !busy && other && !surprise ? (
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
              <div
                className={cx(
                  styles.art,
                  styles.cardBack,
                  (creating || (search.phase === "searching" && !search.paused)) && styles.seek,
                )}
              >
                <span
                  style={{
                    backgroundImage: `url(${cardbackAssetUrl(DEFAULT_SEAT_COSMETICS.cardback)})`,
                  }}
                />
                {!busy && surprise ? (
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
              {creating ? (
                <>
                  <p className={cx(styles.who, styles.deskOnly)}>Friend</p>
                  <h2>Connecting</h2>
                  <p className={styles.note}>One moment.</p>
                  {cancelConnecting}
                </>
              ) : view !== null ? (
                <>
                  {found ? (
                    <>
                      <p className={cx(styles.hot, styles.phoneOnly)}>Match found</p>
                      <p className={cx(styles.note, styles.phoneOnly)}>{view.format}</p>
                    </>
                  ) : view.clock !== null ? (
                    <p
                      className={cx(
                        "num",
                        styles.big,
                        styles.phoneOnly,
                        view.stopped && styles.dim,
                      )}
                      role="timer"
                      aria-label={view.clockLabel}
                      data-testid="queue-timer-phone"
                    >
                      {view.clock}
                    </p>
                  ) : null}
                  <p className={cx(styles.who, styles.deskOnly)}>{view.kicker}</p>
                  <h2 data-testid="search-name">{view.name}</h2>
                  <p
                    className={styles.note}
                    data-testid={found ? "match-found-legend-opponent" : "search-note"}
                  >
                    {view.note}
                  </p>
                  {botInstead}
                  {cancelConnecting}
                </>
              ) : (
                <>
                  <h2>{opponentName}</h2>
                  <p
                    className={cx(
                      styles.note,
                      styles.phoneOnly,
                      (tab === "online" || tab === "friend") && styles.spare,
                    )}
                  >
                    {opponentLine}
                  </p>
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
                </>
              )}
            </div>
          </div>
        </section>

        <div className={styles.links} data-testid="play-record-links">
          <RecordLinks betaAccess={betaAccess} tutorial={newbie ? null : tutorial} />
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
              {codeLabel("8 letters and numbers")}
            </label>
            {codeInput("play-room-code")}
            <button
              type="submit"
              className={cx("btn", entry.error === "full" ? "btn-secondary" : "btn-primary")}
              disabled={!joinReady}
              data-testid="room-join-sheet"
            >
              {joining ? "Joining…" : "Join"}
            </button>
            <button
              type="button"
              className={cx("btn", entry.error === "full" ? "btn-primary" : "btn-secondary")}
              disabled={!watchReady}
              onClick={watch}
              data-testid="room-watch-sheet"
            >
              <Eye aria-hidden="true" size={16} />
              Watch instead
            </button>
          </form>
        </PlayWindow>
      ) : null}
    </main>
  );
}

function Field({
  label,
  children,
  className,
}: {
  readonly label: string;
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <div className={cx(styles.field, className)}>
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
  disabled = false,
}: {
  readonly label: string;
  readonly options: readonly (readonly [Value, string])[];
  readonly value: Value;
  readonly onChange: (value: Value) => void;
  /** Quatro opções quebram em 2×2 na coluna estreita. */
  readonly two?: boolean;
  readonly disabled?: boolean;
}) {
  return (
    <div className={cx(styles.seg, two && styles.segFour)} role="group" aria-label={label}>
      {options.map(([id, text]) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          disabled={disabled}
          onClick={() => onChange(id)}
        >
          {text}
        </button>
      ))}
    </div>
  );
}
