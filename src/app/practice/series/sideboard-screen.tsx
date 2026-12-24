"use client";

/**
 * O sideboard entre os jogos (#1488), em duas colunas. Só props: quem busca a
 * série e envia o pronto é a tela que o monta (online hoje, contra o bot na
 * #1498). Uma cópia passa de um lado para o outro a cada toque; o rodapé diz o
 * que falta para o deck fechar.
 */

import { Check, ChevronLeft, ChevronRight, Eye, Flag, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CardImage, ViewCardButton } from "@/components/cards";
import { catalogPreview } from "@/components/cards/catalog-preview";
import { SeriesMarks } from "@/components/series/series-marks";
import type { LooseSideboard } from "@/lib/sim/client/react/sideboard";
import { draftOf, sameDraft, swapCount, type Zone } from "@/lib/sim/client/sideboard-draft";
import {
  formatTimeLeft,
  gameLabel,
  scoreText,
  sideboardRows,
  type SeriesScore,
  type SideboardRow,
} from "./model";
import styles from "./sideboard-screen.module.css";

/** The clock turns red with this many seconds left. */
const LOW_SECONDS = 30;

export interface SideboardScreenProps {
  /** The game about to be played. */
  readonly game: number;
  readonly opponentName: string;
  readonly score: SeriesScore;
  readonly opponent: "choosing" | "ready" | "away";
  readonly secondsLeft: number | null;
  readonly draft: LooseSideboard;
  readonly ready: boolean;
  /** A ready or "Change again" is on its way. */
  readonly sending: boolean;
  readonly canUnready: boolean;
  /** Why nothing can be sent now ("Reconnecting…"); null when connected. */
  readonly offline: string | null;
  readonly error: string | null;
  readonly onReady: () => void;
  readonly onUnready: () => void;
  /** Opens the concede confirmation; absent where conceding is not offered. */
  readonly onConcede?: () => void;
}

export function SideboardScreen({
  game,
  opponentName,
  score,
  opponent,
  secondsLeft,
  draft,
  ready,
  sending,
  canUnready,
  offline,
  error,
  onReady,
  onUnready,
  onConcede,
}: SideboardScreenProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [choosing, setChoosing] = useState(false);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);
  const { list, counts, problem } = draft;
  const unchanged = sameDraft(draft.draft, draftOf(list));
  const swaps = swapCount(list, draft.draft);
  // Without a sideboard there is nothing to swap with: the list is read only.
  const fixed = counts.sideboardTarget === 0;
  const column = (zone: Zone) => (
    <ul className={styles.rows}>
      {sideboardRows(list, draft.draft, zone).map((row) => (
        <Row
          key={row.name}
          row={row}
          zone={zone}
          locked={ready}
          fixed={fixed}
          onMove={() => draft.move(row.name, zone)}
        />
      ))}
    </ul>
  );

  return (
    <main
      className={styles.screen}
      data-testid="series-sideboard"
      data-ready={ready ? "true" : undefined}
      aria-labelledby="sideboard-title"
    >
      <header className={styles.head}>
        <div className={styles.title}>
          <h1 id="sideboard-title" ref={heading} tabIndex={-1}>
            Sideboard
          </h1>
          <p>{gameLabel(game)}.</p>
        </div>
        <div className={styles.score} role="group" aria-label="Series score">
          <span className={styles.who}>You</span>
          <SeriesMarks wins={score.you} side="you" />
          <b data-testid="series-score">{scoreText(score)}</b>
          <SeriesMarks wins={score.opponent} side="opponent" />
          <span className={styles.who} title={opponentName}>
            {opponentName}
          </span>
        </div>
        <div className={styles.clock}>
          <p
            className={styles.opponent}
            role="status"
            data-state={offline === null ? opponent : "offline"}
          >
            {offline ?? (
              <>
                {opponent === "ready" ? (
                  <Check aria-hidden="true" size={15} />
                ) : (
                  <span className={styles.dot} aria-hidden="true" />
                )}
                <span>
                  {opponent === "ready"
                    ? "Opponent is ready"
                    : opponent === "away"
                      ? "Opponent disconnected"
                      : "Opponent is choosing"}
                </span>
              </>
            )}
          </p>
          {secondsLeft === null ? null : (
            <b
              className={styles.time}
              role="timer"
              aria-label="Time left"
              data-low={secondsLeft <= LOW_SECONDS ? "true" : undefined}
              data-testid="series-time-left"
            >
              {formatTimeLeft(secondsLeft)}
            </b>
          )}
        </div>
        {onConcede === undefined ? null : (
          <button
            type="button"
            className={`btn-icon ${styles.concede}`}
            aria-label="Concede series"
            title="Concede series"
            aria-haspopup="dialog"
            onClick={onConcede}
          >
            <Flag aria-hidden="true" />
          </button>
        )}
      </header>

      <div className={styles.body} data-testid="sideboard-body">
        <section className={`${styles.column} ${styles.mainDeck}`} aria-labelledby="main-title">
          <h2 id="main-title">
            Main Deck{" "}
            <span
              className={styles.count}
              data-off={counts.main === counts.mainTarget ? undefined : "true"}
            >
              {counts.main}/{counts.mainTarget}
            </span>
          </h2>
          {column("main")}
        </section>
        <div className={styles.side}>
          <section className={`${styles.column} ${styles.board}`} aria-labelledby="board-title">
            <h2 id="board-title">
              Sideboard{" "}
              <span
                className={styles.count}
                data-off={counts.sideboard === counts.sideboardTarget ? undefined : "true"}
              >
                {counts.sideboard}/{counts.sideboardTarget}
              </span>
            </h2>
            {(list.sideboard ?? []).length === 0 && counts.sideboard === 0 ? (
              <p className={styles.empty}>This deck has no sideboard.</p>
            ) : (
              column("sideboard")
            )}
          </section>
          <div className={styles.champion}>
            <Thumb name={draft.draft.champion} className={styles.championArt!} />
            <p>
              <small>Chosen Champion</small>
              <b title={draft.draft.champion}>{draft.draft.champion}</b>
            </p>
            {draft.champions.length > 1 ? (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={ready}
                aria-haspopup="dialog"
                aria-label="Change Chosen Champion"
                onClick={() => setChoosing(true)}
              >
                Change
              </button>
            ) : null}
          </div>
        </div>
      </div>

      <footer className={styles.foot}>
        <button
          type="button"
          className={`btn btn-ghost ${styles.reset}`}
          disabled={ready || unchanged}
          onClick={draft.reset}
        >
          Reset
        </button>
        <p className={styles.verdict} role="status" data-testid="sideboard-status">
          {ready ? (
            <>
              <b>You’re ready.</b> <span>Waiting for {opponentName}.</span>
            </>
          ) : sending ? (
            <b>Sending…</b>
          ) : problem !== null ? (
            <>
              <b className={styles.problem}>{problem}.</b>{" "}
              <span>
                Your deck has {counts.main} of {counts.mainTarget}.
              </span>
            </>
          ) : (
            <>
              <b>{swaps === 0 ? "No swaps yet" : swaps === 1 ? "1 swap" : `${swaps} swaps`}</b>{" "}
              <span>
                Deck {counts.main}, sideboard {counts.sideboard}
              </span>
            </>
          )}
          {error === null ? null : (
            <span className={styles.error} role="alert">
              {error}
            </span>
          )}
        </p>
        {ready ? (
          canUnready ? (
            <button
              type="button"
              className={`btn btn-secondary ${styles.go}`}
              disabled={sending || offline !== null}
              onClick={onUnready}
            >
              Change again
            </button>
          ) : (
            <span />
          )
        ) : (
          <button
            type="button"
            className={`btn btn-primary ${styles.go}`}
            disabled={problem !== null || sending || offline !== null}
            onClick={onReady}
          >
            {unchanged ? "Keep my deck" : "Ready"}
          </button>
        )}
      </footer>

      {choosing && !ready ? (
        <ChampionDialog draft={draft} onClose={() => setChoosing(false)} />
      ) : null}
    </main>
  );
}

function Thumb({ name, className }: { readonly name: string; readonly className: string }) {
  const card = catalogPreview(name);
  const art = (
    <CardImage
      src={card?.imageUrl}
      sizes="56px"
      frameClassName={`${styles.art} ${className}`}
      fallback={<span className={`${styles.art} ${className}`} aria-hidden="true" />}
    />
  );
  return (
    <ViewCardButton card={card} className={styles.zoom}>
      {art}
    </ViewCardButton>
  );
}

function Row({
  row,
  zone,
  locked,
  fixed,
  onMove,
}: {
  readonly row: SideboardRow;
  readonly zone: Zone;
  readonly locked: boolean;
  /** No move to offer at all: the row keeps its place without the arrow. */
  readonly fixed: boolean;
  readonly onMove: () => void;
}) {
  const Chevron = zone === "main" ? ChevronRight : ChevronLeft;
  const change =
    row.delta === 0 ? "" : `, ${Math.abs(row.delta)} ${row.delta > 0 ? "more" : "fewer"}`;
  return (
    <li data-zero={row.count === 0 ? "true" : undefined}>
      <Thumb name={row.name} className={styles.rowArt!} />
      <button
        type="button"
        className={styles.row}
        disabled={locked || fixed || row.count === 0}
        aria-label={`Move 1 ${row.name} to the ${zone === "main" ? "sideboard" : "Main Deck"} (${row.count} here${change})`}
        onClick={onMove}
      >
        <b>{row.count}</b>
        <span className={styles.name} title={row.name}>
          {row.name}
        </span>
        {row.delta === 0 ? null : (
          <i className={styles.delta} data-sign={row.delta > 0 ? "in" : "out"}>
            {row.delta > 0 ? "+" : "−"}
            {Math.abs(row.delta)}
          </i>
        )}
        <em title="Energy">{row.energy ?? ""}</em>
        {fixed ? null : <Chevron aria-hidden="true" size={17} />}
      </button>
    </li>
  );
}

function ChampionDialog({
  draft,
  onClose,
}: {
  readonly draft: LooseSideboard;
  readonly onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const current = draft.draft.champion;
  // The large preview of the rest of the app would open under this modal dialog:
  // the card is enlarged inside it instead.
  const [looking, setLooking] = useState<string | null>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog === null || dialog.open) return;
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
  }, []);
  const legend = draft.list.legend.split(" - ")[0];
  const where = (name: string) =>
    name === current
      ? "In the deck now"
      : name === draft.list.champion
        ? "Your usual one"
        : (draft.draft.sideboard[name] ?? 0) > 0
          ? "From your sideboard"
          : "From your Main Deck";
  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-labelledby="champion-title"
      onClose={onClose}
      onCancel={(event) => {
        if (looking === null) return;
        event.preventDefault();
        setLooking(null);
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className={styles.dialogCard}>
        <header>
          <h2 id="champion-title">Chosen Champion</h2>
          <button type="button" className="btn-icon" aria-label="Close" onClick={onClose}>
            <X aria-hidden="true" />
          </button>
        </header>
        {looking === null ? (
          <>
            <p>Only champions that match your Legend, {legend}.</p>
            <div className={styles.options}>
              {draft.champions.map((name) => (
                <div key={name}>
                  <button
                    type="button"
                    className={styles.option}
                    aria-pressed={name === current}
                    onClick={() => {
                      draft.chooseChampion(name);
                      onClose();
                    }}
                  >
                    <CardImage
                      src={catalogPreview(name)?.imageUrl}
                      sizes="180px"
                      fallback={<span className={styles.optionFallback} aria-hidden="true" />}
                    />
                    <b>{name}</b>
                    <small>{where(name)}</small>
                  </button>
                  <button
                    type="button"
                    className={`btn-icon ${styles.look}`}
                    aria-label={`View ${name}`}
                    title={`View ${name}`}
                    onClick={() => setLooking(name)}
                  >
                    <Eye aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          </>
        ) : (
          <div className={styles.looking} data-testid="champion-view">
            <CardImage
              src={catalogPreview(looking)?.imageUrl}
              alt={looking}
              sizes="372px"
              fallback={<b>{looking}</b>}
            />
            <button
              type="button"
              className="btn btn-secondary"
              aria-label="Back to the champions"
              autoFocus
              onClick={() => setLooking(null)}
            >
              Back
            </button>
          </div>
        )}
      </div>
    </dialog>
  );
}
