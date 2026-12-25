"use client";

/**
 * O começo e o fim de uma partida de prática (#117): o mulligan de cada assento
 * (na prática local o jogador controla os dois, cada um com a sua projeção), o
 * botão de começar pelo First Player, a tela de fim de jogo e o Concede com
 * confirmação. Durante o jogo `MatchLifecycle` não renderiza nada.
 */

import { ResultUpdateNotice } from "@/components/offline/OfflineProvider";
import Link from "next/link";
import { Play } from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";
import { MAX_MULLIGAN, type GameState, type Seat } from "@/lib/sim/engine";
import type { ConnectionStatus } from "@/lib/sim/online/connection";
import type { RematchView } from "@/lib/sim/online";
import { buildTableView, type LogEntry } from "@/lib/sim/client";
import {
  useDispatch,
  useIntentRejection,
  useLog,
  useMatchController,
  useOnlineConnection,
  useView,
} from "@/lib/sim/client/react";
import { Card, previewOf } from "@/components/table";
import { CardControlContext } from "@/components/table/card-control";
import { CardImage, useCardPreview, ViewCardButton } from "@/components/cards";
import { catalogPreview } from "@/components/cards/catalog-preview";
import { markFirstMatchCompleted } from "@/app/play/tutorial";
import { anchorVars, useAnchorRect } from "@/components/table/use-anchor-rect";
import { playerTurnNumber } from "@/lib/sim/client/turn-number";
import { possessive, useOpponentName } from "@/components/table/opponent-name";
import { OnlineResultConcede } from "@/app/online/slots/result-concede";
import { OnlineResultRematch } from "@/app/online/slots/result-rematch";
import { OnlineResultReplay } from "@/app/online/slots/result-replay";
import { InlineConfirmDialog } from "@/components/InlineConfirmDialog";
import styles from "./match-lifecycle.module.css";

/**
 * Leva o foco (e a rolagem, no telefone) para um painel que acabou de
 * aparecer, para teclado e leitor de tela não ficarem no `<body>`.
 */
export function useFocusOnMount<T extends HTMLElement>(): RefObject<T | null> {
  const ref = useRef<T>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    ref.current?.scrollIntoView?.({ block: "nearest" });
  }, []);
  return ref;
}

const opponentOf = (seat: Seat): Seat => (seat === "p1" ? "p2" : "p1");

const FOCUSABLE =
  'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Result over the finished board is a modal dialog: focus stays inside and goes back on close. */
export function useResultDialog() {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const section = ref.current;
    if (section === null) return;
    const main = section.closest<HTMLElement>('[data-testid="match-table"]') ?? document.body;
    const active = document.activeElement;
    const previous =
      active instanceof HTMLElement &&
      active !== document.body &&
      active !== document.documentElement &&
      !section.contains(active)
        ? active
        : null;
    const inerted: HTMLElement[] = [];
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const items = [...section.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (element) => !element.closest("[inert]"),
      );
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const current = document.activeElement;
      const index = items.indexOf(current as HTMLElement);
      if (index === -1) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && current === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && current === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    let node: HTMLElement | null = section;
    while (node !== null && node !== main) {
      const parent: HTMLElement | null = node.parentElement;
      if (parent === null) break;
      for (const child of Array.from(parent.children)) {
        if (child === node || !(child instanceof HTMLElement)) continue;
        // Setup stays usable in hot-seat so the seat can change even with the result open.
        if (
          child.getAttribute("data-testid") === "setup-section" ||
          child.querySelector('[data-testid="setup-section"]') !== null
        )
          continue;
        if (child.hasAttribute("inert")) continue;
        child.inert = true;
        child.setAttribute("inert", "");
        inerted.push(child);
      }
      node = parent;
    }
    return () => {
      document.removeEventListener("keydown", onKey);
      for (const element of inerted) {
        element.inert = false;
        element.removeAttribute("inert");
      }
      if (previous !== null && previous.isConnected && !previous.hasAttribute("disabled")) {
        previous.focus({ preventScroll: true });
      } else if (main instanceof HTMLElement) {
        main.focus({ preventScroll: true });
      }
    };
  }, []);
  return ref;
}

export interface OnlineLifecycle {
  readonly rematch: RematchView;
  readonly onRematch: () => void;
  readonly onLeaveRoom: () => void;
  /** "closed" is a socket that will not come back (the seat moved to another tab). */
  readonly connection?: ConnectionStatus;
  /** Link para o detalhe da partida online no histórico (/you/matches/[id]). */
  readonly historyHref?: string;
  /** Link para o replay da partida online (/you/matches/[id]/replay, #1425). */
  readonly replayHref?: string;
  /** Melhor de 3 (#1488): a janela entre jogos e o fim da série no lugar do resultado. */
  readonly series?: SeriesLifecycle;
  readonly slots?: {
    readonly waiting?: ReactNode;
    readonly result?: ReactNode;
    readonly rankedResult?: ReactNode;
  };
}

/** What the result of a single game offers, for the series card to reuse. */
export interface SeriesResultParts {
  readonly onMinimize?: () => void;
  readonly onLeaveRoom: () => void;
  /** Rematch, View in history and Leave room. */
  readonly actions: ReactNode;
  readonly ranked?: ReactNode;
}

export interface SeriesLifecycle {
  readonly render: (parts: SeriesResultParts) => ReactNode;
  /** What the folded result shows once the series is over; before that, the game. */
  readonly chip?: { readonly won: boolean; readonly you: number; readonly opponent: number };
}

export interface TrainingReplayLink {
  readonly href: string;
  readonly ready: boolean;
}

export interface MatchLifecycleProps {
  /**
   * O assento que a tela joga agora (hot-seat, #123): "You" nos textos. Por
   * padrão o viewer do controller.
   */
  readonly seat?: Seat;
  /** O assento que o bot joga (#132), ou nada no hot-seat: a mão dele nunca aparece. */
  readonly botSeat?: Seat;
  /** The other human seat online: wait without projecting their view. */
  readonly remoteSeat?: Seat;
  /** Online result actions (Rematch/Leave room) instead of practice rematch links. */
  readonly online?: OnlineLifecycle;
  /** "Replay same shuffle" (#666): same seed, same opening hands. */
  readonly onRematch?: () => void;
  /** "New game": a fresh seed (#677). */
  readonly onNewGame?: () => void;
  /**
   * Replay do treino contra o bot (#1425): `null` reserva o slot enquanto a
   * gravação em fila não termina; ausente no hot-seat e no online.
   */
  readonly trainingReplay?: TrainingReplayLink | null;
  /** Melhor de 3 contra o bot (#1498); online ela vem em `online.series`. */
  readonly series?: SeriesLifecycle;
  /**
   * #502: the result sits over the frozen final board and can fold into a chip
   * so the whole board shows. The table owns the flag (it also makes the board
   * inert while the result is open).
   */
  readonly resultMinimized?: boolean;
  readonly onResultMinimizedChange?: (minimized: boolean) => void;
}

/** O assento da tela: o pedido ou o viewer do controller. */
function useActiveSeat(seat: Seat | undefined): Seat {
  const { viewer } = useMatchController();
  return seat ?? viewer;
}

export function MatchLifecycle({
  seat,
  botSeat,
  remoteSeat,
  online,
  onRematch,
  onNewGame,
  trainingReplay,
  series,
  resultMinimized,
  onResultMinimizedChange,
}: MatchLifecycleProps) {
  const viewer = useActiveSeat(seat);
  const view = useView(viewer);
  if (view.status.kind === "finished") {
    return (
      <GameResult
        seat={viewer}
        botSeat={botSeat}
        online={online}
        onRematch={onRematch}
        onNewGame={onNewGame}
        trainingReplay={trainingReplay}
        series={series}
        resultMinimized={resultMinimized}
        onResultMinimizedChange={onResultMinimizedChange}
      />
    );
  }
  if (view.turn.phase === "battlefield") {
    // #725: keyed on the viewer's own pick, not on seq: the opponent's secret pick
    // must not remount the step (it would close a card opened large and move focus).
    const picked = view.setup?.picked[viewer] ?? false;
    return (
      <BattlefieldStep
        key={`${viewer}:${picked}`}
        viewer={viewer}
        waiting={botSeat !== undefined || remoteSeat !== undefined}
        notice={online?.slots?.waiting}
      />
    );
  }
  if (view.turn.phase === "turnOrder") {
    return (
      <TurnOrderStep
        key={`${view.seq}:${viewer}`}
        viewer={viewer}
        botSeat={botSeat}
        remoteSeat={remoteSeat}
        notice={online?.slots?.waiting}
      />
    );
  }
  if (view.turn.phase === "mulligan") {
    const other = opponentOf(viewer);
    const pending = view.turn.mulliganPending;
    if (pending[viewer]) {
      return <Mulligan key={`${viewer}:${viewer}`} seat={viewer} viewer={viewer} />;
    }
    if (pending[other]) {
      if (other === botSeat) return <BotMulligan />;
      if (other === remoteSeat) return <RemoteMulligan notice={online?.slots?.waiting} />;
      // Hot-seat: the other seat is still pending and this screen chooses for it.
      return <Mulligan key={`${viewer}:${other}`} seat={other} viewer={viewer} />;
    }
  }
  if (view.turn.phase === "ready") {
    return (
      <ReadyToStart
        viewer={viewer}
        botStarts={view.turn.firstPlayer === botSeat}
        remoteStarts={view.turn.firstPlayer === remoteSeat}
        notice={online?.slots?.waiting}
      />
    );
  }
  return null;
}

/**
 * Setup steps before the mulligan (#606, 487): pick a battlefield in secret,
 * then the coin toss winner picks the turn order. Same popover as the result
 * card, so it never scrolls: 1440x900, 390x844 and 844x390.
 */
function BattlefieldStep({
  viewer,
  waiting,
  notice,
}: {
  viewer: Seat;
  waiting: boolean;
  notice?: ReactNode;
}) {
  const heading = useFocusOnMount<HTMLHeadingElement>();
  const view = useView(viewer);
  const dispatch = useDispatch();
  const { defs } = useMatchController();
  const opponentName = useOpponentName();
  const [error, setError] = useState<string | null>(null);
  const options = view.setup?.options[viewer] ?? [];
  const picked = view.setup?.picked[viewer] ?? false;
  const pick = (index: number) => {
    const result = dispatch({ type: "chooseBattlefield", seat: viewer, index });
    if (!result.ok) setError(`Couldn't pick the battlefield: ${result.error.message}`);
  };
  if (picked) {
    return (
      <section
        className={`${styles.lifecycle} ${styles.prompt}`}
        aria-labelledby="setup-wait-title"
        data-testid="setup-waiting"
      >
        <p className={styles.promptKicker}>Setup · 1 of 3</p>
        <h2 id="setup-wait-title" className={styles.title} ref={heading} tabIndex={-1}>
          Battlefield chosen
        </h2>
        <p className={styles.muted} role="status">
          {waiting ? `Waiting for ${opponentName} to choose a battlefield…` : "Waiting…"}
        </p>
        {notice}
      </section>
    );
  }
  return (
    <section
      className={`${styles.lifecycle} ${styles.prompt} ${styles.promptWide}`}
      aria-labelledby="battlefield-title"
      data-testid="battlefield-pick"
      data-seat={viewer}
    >
      <p className={styles.promptKicker}>Setup · 1 of 3</p>
      <h2 id="battlefield-title" className={styles.title} ref={heading} tabIndex={-1}>
        Choose your battlefield
      </h2>
      <p className={styles.muted}>
        {opponentName === "Bot"
          ? "Bot picks in secret too. Both are revealed together."
          : "Your opponent picks in secret too. Both are revealed together."}
      </p>
      <ul className={styles.battlefieldChoices} aria-label="Battlefields">
        {options.map((defId, index) => (
          <BattlefieldChoice
            key={`${defId}:${index}`}
            name={defs[defId]?.name ?? defId}
            index={index}
            onPick={pick}
          />
        ))}
      </ul>
      <Identities viewer={viewer} />
      {notice}
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
    </section>
  );
}

/**
 * One battlefield to pick (#725): the art picks it; hover shows it large on a
 * mouse, a long press opens it on touch, and the eye opens it everywhere.
 */
function BattlefieldChoice({
  name,
  index,
  onPick,
}: {
  name: string;
  index: number;
  onPick: (index: number) => void;
}) {
  const card = catalogPreview(name);
  const { bind, portal } = useCardPreview(card, { peek: false });
  return (
    <li className={styles.battlefieldChoice}>
      <button
        type="button"
        className={styles.battlefieldOption}
        data-battlefield-index={index}
        {...bind}
        onClick={() => onPick(index)}
      >
        <CardImage
          src={card?.imageUrl}
          sizes="(min-width: 560px) 190px, 100px"
          landscape
          frameClassName={styles.battlefieldArt}
        />
        <span className={styles.battlefieldName}>{name}</span>
      </button>
      <ViewCardButton card={card} className={styles.choiceView} />
      {portal}
    </li>
  );
}

/**
 * #725: the Legend and the Chosen Champion of each side, already face up on the
 * table behind the setup, as small cards that open large.
 */
function Identities({ viewer }: { viewer: Seat }) {
  const view = useView(viewer);
  const { defs } = useMatchController();
  const opponentName = useOpponentName();
  const table = buildTableView(view, defs, viewer);
  const sides = [
    { who: "You", player: table.you },
    { who: opponentName, player: table.opponent },
  ];
  return (
    <div className={styles.identities} aria-label="Legends and Champions" role="group">
      {sides.map(({ who, player }) => {
        const cards = [player.legend, ...player.champion].filter(
          (card): card is NonNullable<typeof card> => card !== null,
        );
        return (
          <div key={who} className={styles.identitySide}>
            <span className={styles.identityWho}>{who}</span>
            {cards.map((card) => (
              <ViewCardButton key={card.id} card={previewOf(card)} className={styles.identity}>
                <span className={styles.identityArt}>
                  <CardImage
                    src={card.imageUrl}
                    sizes="40px"
                    fallback={<span className={styles.identityFallback} />}
                  />
                </span>
                <span className={styles.identityName}>{card.name}</span>
              </ViewCardButton>
            ))}
          </div>
        );
      })}
    </div>
  );
}

/**
 * Who chooses the turn order and, for that seat, the first-or-second choice: the
 * coin toss winner, or from game 2 of a series the loser of the last game.
 */
function TurnOrderStep({
  viewer,
  botSeat,
  remoteSeat,
  notice,
}: {
  viewer: Seat;
  botSeat?: Seat;
  remoteSeat?: Seat;
  notice?: ReactNode;
}) {
  const heading = useFocusOnMount<HTMLHeadingElement>();
  const view = useView(viewer);
  const dispatch = useDispatch();
  const opponentName = useOpponentName();
  const [error, setError] = useState<string | null>(null);
  const winner = view.setup?.coinWinner ?? null;
  const tossed = view.setup?.turnOrderChooser === undefined;
  const choose = (order: "first" | "second") => {
    const result = dispatch({ type: "chooseTurnOrder", seat: viewer, order });
    if (!result.ok) setError(`Couldn't choose the turn order: ${result.error.message}`);
  };
  if (winner !== viewer) {
    return (
      <section
        className={`${styles.lifecycle} ${styles.prompt}`}
        aria-labelledby="toss-title"
        data-testid="turn-order-waiting"
      >
        <p className={styles.promptKicker}>Setup · 2 of 3</p>
        <h2 id="toss-title" className={styles.title} ref={heading} tabIndex={-1}>
          {tossed ? `${opponentName} won the coin toss` : `${opponentName} chooses who goes first`}
        </h2>
        <p className={styles.muted} role="status">
          {botSeat
            ? `${opponentName} is choosing who goes first…`
            : remoteSeat
              ? `Waiting for ${opponentName} to choose who goes first…`
              : "Waiting…"}
        </p>
        {notice}
      </section>
    );
  }
  return (
    <section
      className={`${styles.lifecycle} ${styles.prompt}`}
      aria-labelledby="toss-title"
      data-testid="turn-order-pick"
    >
      <p className={styles.promptKicker}>Setup · 2 of 3</p>
      <h2 id="toss-title" className={styles.title} ref={heading} tabIndex={-1}>
        {tossed ? "You won the coin toss" : "You choose who goes first"}
      </h2>
      <p className={styles.muted}>
        {tossed ? "" : "You lost the last game. "}Choose who takes the first turn.
      </p>
      <div className={styles.promptChoices}>
        <button type="button" className={styles.primary} onClick={() => choose("first")}>
          Go first
        </button>
        <button type="button" className={styles.secondary} onClick={() => choose("second")}>
          Go second
        </button>
      </div>
      {notice}
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
    </section>
  );
}

/** The bot decides its own mulligan; its hand stays hidden. */
function BotMulligan() {
  const opponentName = useOpponentName();
  return (
    <section
      className={`${styles.lifecycle} ${styles.prompt}`}
      aria-labelledby="bot-mulligan-title"
      data-testid="bot-mulligan"
    >
      <h2 id="bot-mulligan-title" className={styles.title}>
        {possessive(opponentName)} mulligan
      </h2>
      <p className={styles.muted} role="status">
        Your mulligan is locked in. The bot is choosing its mulligan…
      </p>
    </section>
  );
}

/** Online: the other human decides its mulligan; never project their hand. */
function RemoteMulligan({ notice }: { readonly notice?: ReactNode }) {
  const opponentName = useOpponentName();
  return (
    <section
      className={`${styles.lifecycle} ${styles.prompt}`}
      aria-labelledby="remote-mulligan-title"
      data-testid="remote-mulligan"
    >
      <h2 id="remote-mulligan-title" className={styles.title}>
        {possessive(opponentName)} mulligan
      </h2>
      <p className={styles.muted} role="status">
        Your mulligan is locked in. Waiting for {opponentName} to choose their mulligan…
      </p>
      {notice}
    </section>
  );
}

function FirstPlayer({ view, viewer }: { view: GameState; viewer: Seat }) {
  const opponentName = useOpponentName();
  return (
    <p className={styles.firstPlayer}>
      First Player: <strong>{view.turn.firstPlayer === viewer ? "You" : opponentName}</strong>
    </p>
  );
}

function Mulligan({ seat, viewer }: { seat: Seat; viewer: Seat }) {
  const opponentName = useOpponentName();
  const view = useView(seat);
  const dispatch = useDispatch();
  const online = useOnlineConnection();
  const rejection = useIntentRejection();
  const [selected, setSelected] = useState<string[]>([]);
  const [sendingNonce, setSendingNonce] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rejectionNonce = rejection?.nonce ?? 0;
  const { defs } = useMatchController();
  const hand = buildTableView(view, defs, seat).you.hand;
  const full = selected.length >= MAX_MULLIGAN;
  // A rejection advances the nonce, so the pending guard clears without an effect.
  const busy =
    (sendingNonce !== null && sendingNonce === rejectionNonce) || online.pendingIntentId !== null;

  const toggle = (id: string) =>
    setSelected((ids) =>
      ids.includes(id)
        ? ids.filter((other) => other !== id)
        : ids.length < MAX_MULLIGAN
          ? [...ids, id]
          : ids,
    );
  const confirm = () => {
    const result = dispatch({ type: "mulligan", seat, cardIds: selected });
    if (!result.ok) {
      setSendingNonce(null);
      setError(`Couldn't confirm the mulligan: ${result.error.message}`);
    } else if (result.queued) {
      setSendingNonce(rejectionNonce);
    }
  };

  const opponent = opponentOf(seat);
  const first = view.turn.firstPlayer;
  return (
    <section
      className={`${styles.lifecycle} ${styles.setup}`}
      aria-labelledby="mulligan-title"
      data-mulligan-seat={seat}
      data-testid="mulligan"
    >
      <div className={styles.setupRow} data-side="opponent">
        <CardBacks count={view.players[opponent].hand.length} />
        <TurnBadge first={first === opponent} />
      </div>
      <div className={styles.setupCenter}>
        <div className={styles.titleBox}>
          <h2 id="mulligan-title" className={styles.title}>
            {seat === viewer ? "Your mulligan" : `${possessive(opponentName)} mulligan`}
          </h2>
          <FirstPlayer view={view} viewer={viewer} />
        </div>
        <p className={styles.muted}>
          Choose up to {MAX_MULLIGAN} cards to set aside and draw replacements, or keep the hand.
        </p>
      </div>
      <div className={styles.setupRow} data-side="you">
        <ul className={styles.hand} aria-label="Opening hand">
          {hand.map((card) => {
            const isSelected = selected.includes(card.id);
            return (
              <li key={card.id}>
                <button
                  type="button"
                  className={styles.card}
                  data-card-id={card.id}
                  aria-label={card.label}
                  aria-pressed={isSelected}
                  disabled={busy || (full && !isSelected)}
                  onClick={() => toggle(card.id)}
                >
                  <CardControlContext.Provider value={true}>
                    <Card card={card} size="hand" />
                  </CardControlContext.Provider>
                </button>
                <ViewCardButton card={previewOf(card)} className={styles.cardView} />
              </li>
            );
          })}
        </ul>
        <TurnBadge first={first === seat} />
      </div>
      <div className={styles.setupActions}>
        <button type="button" className={styles.primary} onClick={confirm} disabled={busy}>
          {selected.length === 0 ? "Keep hand" : "Confirm mulligan"}
        </button>
        <p className={styles.muted} aria-live="polite">
          {selected.length} of {MAX_MULLIGAN} selected
        </p>
      </div>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
    </section>
  );
}

/** The other seat's opening hand: backs only, it never shows. */
function CardBacks({ count }: { count: number }) {
  const opponentName = useOpponentName();
  return (
    <ul className={styles.backs} aria-label={`${possessive(opponentName)} hand: ${count} cards`}>
      {Array.from({ length: count }, (_, index) => (
        <li key={index} className={styles.back} aria-hidden="true" />
      ))}
    </ul>
  );
}

/** "1st" or "2nd" next to a row: who takes the first turn. */
function TurnBadge({ first }: { first: boolean }) {
  return (
    <span className={styles.badge} data-first={first ? "true" : undefined}>
      {first ? "1st" : "2nd"}
    </span>
  );
}

function ReadyToStart({
  viewer,
  botStarts,
  remoteStarts,
  notice,
}: {
  viewer: Seat;
  botStarts: boolean;
  remoteStarts: boolean;
  notice?: ReactNode;
}) {
  const heading = useFocusOnMount<HTMLHeadingElement>();
  const view = useView(viewer);
  const dispatch = useDispatch();
  const [error, setError] = useState<string | null>(null);
  const { defs } = useMatchController();
  const opponentName = useOpponentName();
  const start = () => {
    const result = dispatch({ type: "startGame", seat: view.turn.firstPlayer });
    if (!result.ok) setError(`Couldn't start the game: ${result.error.message}`);
  };
  const opponentStarts = view.turn.firstPlayer !== viewer;
  return (
    <section
      className={`${styles.lifecycle} ${styles.setup} ${styles.ready}`}
      aria-labelledby="ready-title"
      data-testid="ready-to-start"
    >
      <div
        className={styles.starter}
        data-side="opponent"
        data-starts={opponentStarts ? "true" : undefined}
      >
        <span className={styles.starterLabel} data-testid="starter-label">
          {opponentStarts ? `${opponentName} starts` : `${opponentName} goes second`}
        </span>
      </div>
      <div className={styles.setupCenter}>
        <div className={styles.titleBox}>
          <h2 id="ready-title" className={styles.title} ref={heading} tabIndex={-1}>
            Ready to start
          </h2>
          <FirstPlayer view={view} viewer={viewer} />
        </div>
        <p className={styles.muted}>Both mulligans are done. Your hand:</p>
        <ul className={styles.miniHand} aria-label="Your hand">
          {buildTableView(view, defs, viewer).you.hand.map((card) => (
            <li key={card.id}>
              <Card card={card} size="hand" />
            </li>
          ))}
        </ul>
      </div>
      <div
        className={styles.starter}
        data-side="you"
        data-starts={opponentStarts ? undefined : "true"}
      >
        <span className={styles.starterLabel} data-testid="starter-label">
          {opponentStarts ? "You go second" : "You start"}
        </span>
        <div className={styles.setupActions}>
          {botStarts ? (
            <p className={styles.muted} role="status">
              The bot goes first and is starting the game…
            </p>
          ) : remoteStarts ? (
            <p className={styles.muted} role="status">
              Waiting for {opponentName} to start…
            </p>
          ) : (
            <button type="button" className={styles.primary} onClick={start}>
              Start game
            </button>
          )}
        </div>
      </div>
      {notice}
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
    </section>
  );
}

/** Why the game ended, in the game's words. */
export function endReason(view: GameState, log: readonly LogEntry[]): string {
  if (view.status.kind !== "finished") return "";
  if (view.status.reason === "concede") {
    return view.status.winner === "p1" ? "Player 2 conceded" : "Player 1 conceded";
  }
  // Burn Out dá o ponto ao oponente (432) e a vitória pode só sair num Cleanup
  // posterior: o motivo vem do último ponto ganho pelo vencedor. Foi Burn Out
  // se, no mesmo intent, um Burn Out com o ponto para ele veio antes.
  const { winner } = view.status;
  for (let i = log.length - 1; i >= 0; i--) {
    const events = log[i]!.events;
    const gained = events.findLastIndex(
      (event) => event.kind === "pointsGained" && event.seat === winner,
    );
    if (gained === -1) continue;
    const burnedOut = events
      .slice(0, gained)
      .some((event) => event.kind === "burnOut" && event.pointTo === winner);
    return burnedOut ? "Burn Out" : "Victory Score reached";
  }
  return "Victory Score reached";
}

function GameResult({
  seat: viewer,
  botSeat,
  online,
  onRematch,
  onNewGame,
  trainingReplay,
  series: localSeries,
  resultMinimized = false,
  onResultMinimizedChange,
}: MatchLifecycleProps & { readonly seat: Seat }) {
  const view = useView(viewer);
  const log = useLog();
  const opponentName = useOpponentName();
  const series = online?.series ?? localSeries;
  useEffect(() => {
    markFirstMatchCompleted();
  }, []);
  if (view.status.kind !== "finished") return null;
  const won = view.status.winner === viewer;
  const opponent = opponentOf(viewer);
  const you = view.players[viewer].points;
  const them = view.players[opponent].points;
  if (resultMinimized && onResultMinimizedChange) {
    return (
      <ResultChip
        won={won}
        you={you}
        opponent={them}
        {...series?.chip}
        onOpen={() => onResultMinimizedChange(false)}
      />
    );
  }
  const onMinimize = onResultMinimizedChange ? () => onResultMinimizedChange(true) : undefined;
  if (series) {
    // Against the bot the series card brings its own actions: there is no room.
    return series.render({
      onMinimize,
      onLeaveRoom: online?.onLeaveRoom ?? (() => {}),
      actions:
        online === undefined ? null : (
          <OnlineResultActions viewer={viewer} online={online} notice={online.slots?.result} />
        ),
      ranked: online?.slots?.rankedResult,
    });
  }
  const reason =
    view.status.reason === "concede"
      ? view.status.winner === viewer
        ? opponentName === "Bot"
          ? "Bot conceded."
          : "Your opponent conceded."
        : "You conceded."
      : `${endReason(view, log)}.`;
  return (
    <ResultCard
      won={won}
      reason={reason}
      you={you}
      opponent={them}
      opponentName={opponentName}
      victoryScore={view.victoryScore}
      turns={playerTurnNumber(view.turn)}
      onRematch={onRematch}
      onNewGame={onNewGame}
      trainingReplay={
        online === undefined && botSeat !== undefined ? (trainingReplay ?? null) : undefined
      }
      online={
        online === undefined
          ? undefined
          : {
              actions: (
                <OnlineResultActions
                  viewer={viewer}
                  online={online}
                  notice={online.slots?.result}
                  replayHref={online.replayHref}
                />
              ),
              rankedResult: online.slots?.rankedResult,
            }
      }
      onMinimize={onMinimize}
    />
  );
}

interface ResultCardProps {
  readonly won: boolean;
  readonly reason: string;
  readonly you: number;
  readonly opponent: number;
  readonly opponentName: string;
  readonly victoryScore: number;
  readonly turns: number;
  readonly onRematch?: () => void;
  readonly onNewGame?: () => void;
  readonly trainingReplay?: TrainingReplayLink | null;
  readonly online?: {
    /** Rematch, replay, history and leave. */
    readonly actions: ReactNode;
    readonly rankedResult?: ReactNode;
  };
  readonly onMinimize?: () => void;
}

/**
 * The result over the final board (#502): outcome, final score and turns, one
 * primary action (New game, a new shuffle; #666) and the others in an even row
 * under it, "Replay same shuffle" first. Escape or
 * "View board" folds it into a chip.
 */
function ResultCard({
  won,
  reason,
  you,
  opponent,
  opponentName,
  victoryScore,
  turns,
  onRematch,
  onNewGame,
  trainingReplay,
  online,
  onMinimize,
}: ResultCardProps) {
  const heading = useFocusOnMount<HTMLHeadingElement>();
  const dialog = useResultDialog();
  return (
    <section
      ref={dialog}
      className={`${styles.lifecycle} ${styles.result} ${won ? styles.resultWin : styles.resultLoss}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="result-title"
      data-testid="game-result"
      data-outcome={won ? "win" : "loss"}
      data-online={online ? "true" : undefined}
      data-replay={trainingReplay === undefined ? undefined : "true"}
      onKeyDown={(event) => {
        if (event.key === "Escape" && onMinimize) {
          event.stopPropagation();
          onMinimize();
        }
      }}
    >
      <div className={styles.resultHead}>
        <span className={styles.resultMark} aria-hidden="true" />
        <div className={styles.resultHeading}>
          <p className={styles.resultOverline}>
            {won ? "Match complete · Victory" : "Match complete · Defeat"}
          </p>
          <h2 id="result-title" className={styles.title} ref={heading} tabIndex={-1}>
            {won ? "You win" : `${opponentName} wins`}
          </h2>
        </div>
        {onMinimize && (
          <button
            type="button"
            className={styles.resultMinimize}
            onClick={onMinimize}
            aria-label="View board"
            title="View board (Esc)"
          >
            <span aria-hidden="true">View board</span>
          </button>
        )}
      </div>
      <p className={styles.resultReason}>{reason}</p>
      <div className={styles.resultBody}>
        <dl className={styles.score} aria-label="Final score">
          <div>
            <dt>You</dt>
            <dd>{you}</dd>
          </div>
          <div>
            <dt>{opponentName}</dt>
            <dd>{opponent}</dd>
          </div>
        </dl>
        <dl className={styles.summary} aria-label="Match summary">
          <div>
            <dt>First to</dt>
            <dd>{victoryScore}</dd>
          </div>
          <div>
            <dt>Turns</dt>
            <dd>{turns}</dd>
          </div>
        </dl>
      </div>
      {online?.rankedResult}
      <ResultUpdateNotice />
      {online ? (
        <div className={styles.resultActions}>{online.actions}</div>
      ) : (
        <div className={styles.resultActions}>
          {onNewGame ? (
            <button
              type="button"
              className={`${styles.primary} ${styles.resultPrimary}`}
              data-primary="true"
              title="Same decks, new shuffle"
              onClick={onNewGame}
            >
              New game
            </button>
          ) : onRematch ? (
            <button
              type="button"
              className={`${styles.primary} ${styles.resultPrimary}`}
              data-primary="true"
              title="Same decks and the same shuffle"
              onClick={onRematch}
            >
              Replay same shuffle
            </button>
          ) : null}
          <div className={styles.resultSecondary} data-testid="result-secondary">
            {trainingReplay === undefined ? null : trainingReplay !== null &&
              trainingReplay.ready ? (
              <Link
                href={trainingReplay.href}
                className={`${styles.secondary} ${styles.watchReplay}`}
                data-testid="training-watch-replay"
              >
                <Play aria-hidden="true" size={16} />
                Watch replay
              </Link>
            ) : (
              <span
                className={`${styles.secondary} ${styles.replaySlot}`}
                aria-hidden="true"
                data-testid="training-replay-placeholder"
              >
                <Play aria-hidden="true" size={16} />
                Watch replay
              </span>
            )}
            {onNewGame && onRematch && (
              <button
                type="button"
                className={`${styles.secondary} ${styles.resultReplay}`}
                title="Same decks and the same shuffle"
                onClick={onRematch}
              >
                Replay same shuffle
              </button>
            )}
            <Link href="/play#saved-decks" className={styles.secondary}>
              Change deck
            </Link>
            <Link href="/play" className={styles.secondary}>
              Back to Play
            </Link>
          </div>
        </div>
      )}
    </section>
  );
}

/** The actions of an online result: Rematch, then replay, history and leave. */
function OnlineResultActions({
  viewer,
  online,
  notice,
  replayHref,
}: {
  readonly viewer: Seat;
  readonly online: OnlineLifecycle;
  readonly notice?: ReactNode;
  /** A series lists a replay per game instead. */
  readonly replayHref?: string;
}) {
  return (
    <>
      {notice}
      <OnlineResultRematch
        youVoted={online.rematch.votes.includes(viewer)}
        opponentVoted={online.rematch.votes.includes(opponentOf(viewer))}
        status={online.rematch.status}
        onRematch={online.onRematch}
        closed={online.connection === "closed"}
      />
      <div className={styles.resultSecondary} data-testid="result-secondary">
        <OnlineResultReplay href={replayHref} />
        {online.historyHref ? (
          <Link
            href={online.historyHref}
            className={styles.secondary}
            data-testid="online-view-history"
          >
            View in history
          </Link>
        ) : null}
        <OnlineResultConcede onLeaveRoom={online.onLeaveRoom} />
      </div>
    </>
  );
}

/** The folded result: the board shows whole; one tap brings the result back. */
function ResultChip({
  won,
  you,
  opponent,
  onOpen,
}: {
  readonly won: boolean;
  readonly you: number;
  readonly opponent: number;
  readonly onOpen: () => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    button.current?.focus({ preventScroll: true });
  }, []);
  // #683: on a portrait phone the chip sits in the action row, empty once the game is
  // over, instead of over the opponent's hand and the top notices ("Opponent wins").
  const slot = useAnchorRect("[data-chain-slot]");
  const anchored = slot !== null && slot.height >= 40 && slot.width >= 200;
  return (
    <button
      type="button"
      ref={button}
      className={styles.resultChip}
      style={anchored ? anchorVars("chip-slot", slot) : undefined}
      data-anchored={anchored ? "" : undefined}
      data-testid="game-result-chip"
      data-outcome={won ? "win" : "loss"}
      onClick={onOpen}
    >
      <span className={styles.resultMark} aria-hidden="true" />
      <span className={styles.resultChipLabel}>{won ? "Victory" : "Defeat"}</span>
      <span className={styles.resultChipScore}>
        {you} – {opponent}
      </span>
      <span className={styles.resultChipAction}>Show result</span>
    </button>
  );
}

const PHONE_TABLE = "(max-width: 899.98px), (max-height: 500px)";

/** The table's phone layout, where the header actions live in the Menu. */
function usePhoneTable(): boolean {
  return useSyncExternalStore(
    (notify) => {
      const query = window.matchMedia?.(PHONE_TABLE);
      query?.addEventListener?.("change", notify);
      return () => query?.removeEventListener?.("change", notify);
    },
    () => window.matchMedia?.(PHONE_TABLE).matches === true,
    () => false,
  );
}

/**
 * Concede, com confirmação inline (DESIGN.md: nada de modais no caminho).
 * Some quando a partida acaba. Numa melhor de 3 (#1488) dá para desistir do
 * jogo ou da série: no computador a confirmação pergunta qual, no celular o
 * Menu tem os dois.
 */
export function ConcedeControl({
  seat,
  disabled = false,
  onConcedeSeries,
  onSeriesConceded,
}: {
  readonly seat?: Seat;
  readonly disabled?: boolean;
  /** Opens "Concede the series?"; only in a best of 3. */
  readonly onConcedeSeries?: () => void;
  /** The series was conceded in the desktop dialog, which already asked. */
  readonly onSeriesConceded?: () => void;
} = {}) {
  const viewer = useActiveSeat(seat);
  const opponentName = useOpponentName();
  const view = useView(viewer);
  const dispatch = useDispatch();
  const phone = usePhoneTable();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const concedeButton = useRef<HTMLButtonElement>(null);
  if (view.status.kind === "finished") return null;
  const inSeries = onConcedeSeries !== undefined;
  const label = inSeries && phone ? "Concede game" : "Concede";
  const trigger = (
    <button
      type="button"
      ref={concedeButton}
      className={styles.quiet}
      aria-label={label}
      aria-haspopup="dialog"
      aria-expanded={confirming}
      disabled={disabled}
      onClick={() => {
        setError(null);
        setConfirming(true);
      }}
    >
      <FlagIcon />
      <span data-label>{label}</span>
    </button>
  );
  const seriesTrigger =
    inSeries && phone ? (
      <button
        type="button"
        className={styles.quiet}
        aria-label="Concede series"
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={onConcedeSeries}
      >
        <FlagIcon />
        <span data-label>Concede series</span>
      </button>
    ) : null;
  if (!confirming)
    return (
      <>
        {trigger}
        {seriesTrigger}
      </>
    );
  const concede = () => {
    const result = dispatch({ type: "concede", seat: viewer });
    if (result.ok) {
      setError(null);
      setConfirming(false);
    } else setError(`Couldn't concede: ${result.error.message}`);
  };
  const both = inSeries && !phone;
  return (
    <>
      {trigger}
      {seriesTrigger}
      <InlineConfirmDialog
        label="Confirm concede"
        testId="concede-confirm"
        message={
          both
            ? "Concede this game, or the whole series? This can’t be undone."
            : inSeries
              ? `Concede this game? ${opponentName} wins it and the series goes on.`
              : opponentName === "Bot"
                ? "Concede this game? Bot wins."
                : "Concede this game? Your opponent wins."
        }
        confirmLabel={both ? "Concede series" : "Concede game"}
        alternative={both ? { label: "Concede game", onSelect: concede } : undefined}
        confirmDisabled={disabled}
        error={error}
        onKeep={() => setConfirming(false)}
        onConfirm={
          both
            ? () => {
                setConfirming(false);
                (onSeriesConceded ?? onConcedeSeries)();
              }
            : concede
        }
        returnFocusRef={concedeButton}
      />
    </>
  );
}

function FlagIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18">
      <path
        d="M6 21V4m0 1h11l-2 4 2 4H6"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}
