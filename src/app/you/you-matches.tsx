"use client";

/**
 * As partidas de `/you` (#1311): a linha abre no lugar, uma por vez. A mesma
 * linha, sempre aberta, é a tela de `/you/matches/[id]`.
 */
import { ChevronDown, ChevronUp, LoaderCircle, X } from "lucide-react";
import { legendParts } from "../leaderboard/leaderboard-text";
import type { LegendArt } from "@/lib/sim/cards/legend-art";
import { Thumb } from "./you-art";
import type { UserMatchItem } from "./you-data";
import { MatchDetailPanel, type DetailState } from "./you-detail";
import { dayLabel, delta, matchLength, scoreLabel, timeLabel } from "./you-text";
import styles from "./you.module.css";

export const opponentName = (match: UserMatchItem) =>
  match.opponent?.displayName ?? "Deleted player";

function Points({ match }: { readonly match: UserMatchItem }) {
  if (match.mode === "casual") return <span className={styles.mut}>Casual</span>;
  if (match.ratingDelta === null) return <span className={styles.mut}>–</span>;
  const change = delta(match.ratingDelta);
  return <span className={change.tone === "up" ? styles.up : styles.down}>{change.text}</span>;
}

function RowContent({
  match,
  art,
  now,
}: {
  readonly match: UserMatchItem;
  readonly art: LegendArt;
  readonly now: number;
}) {
  const won = match.result === "win";
  const day = dayLabel(match.finishedAt, now);
  const length = matchLength(match.turns, match.durationMs);
  const name = opponentName(match);
  return (
    <>
      <span className={`${styles.wl} ${won ? styles.w : styles.l}`}>
        <span aria-hidden="true">{won ? "W" : "L"}</span>
        <span className={styles.sr}>{won ? "Win" : "Loss"}</span>
      </span>
      <span className={styles.two}>
        <Thumb art={art} legend={match.yourDeck.legend} />
        <Thumb art={art} legend={match.opponentDeck.legend} />
      </span>
      <span className={styles.mn}>
        <b className={match.opponent ? styles.ell : `${styles.ell} ${styles.mut}`} title={name}>
          {name}
        </b>
        <small className={styles.ell}>
          {legendParts(match.yourDeck.legend).name} vs {legendParts(match.opponentDeck.legend).name}
          <span className={styles.dp}> · {day}</span>
        </small>
      </span>
      <span className={`num ${styles.sc}`} data-testid="you-match-score">
        {scoreLabel(match.score) ?? <span className={styles.mut}>–</span>}
      </span>
      <span className={`num ${styles.pt}`}>
        <Points match={match} />
      </span>
      <span className={`${styles.tl} ${styles.mut}`}>{length}</span>
      <span className={`${styles.wh} ${styles.mut}`}>
        <span>{day}</span>
        <span className={styles.hm}>{timeLabel(match.finishedAt)}</span>
      </span>
    </>
  );
}

export function MatchRow({
  match,
  art,
  now,
  detail,
  onToggle,
  onRetry,
}: {
  readonly match: UserMatchItem;
  readonly art: LegendArt;
  readonly now: number;
  /** Presente quando a linha está aberta. */
  readonly detail: DetailState | null;
  /** Sem ele a linha fica sempre aberta (link direto). */
  readonly onToggle?: () => void;
  readonly onRetry: () => void;
}) {
  const content = <RowContent match={match} art={art} now={now} />;
  const Chevron = detail ? ChevronUp : ChevronDown;
  return (
    <li
      className={detail ? `${styles.mr} ${styles.on}` : styles.mr}
      data-testid="you-match"
      data-match-id={match.matchId}
      data-mode={match.mode}
      data-result={match.result}
    >
      {onToggle ? (
        <button type="button" className={styles.mb} aria-expanded={!!detail} onClick={onToggle}>
          {content}
          <Chevron aria-hidden="true" size={16} strokeWidth={1.8} />
        </button>
      ) : (
        <div className={styles.mb}>{content}</div>
      )}
      {detail ? <MatchDetailPanel state={detail} onRetry={onRetry} /> : null}
    </li>
  );
}

/** Linhas do esqueleto, com a altura das partidas. */
export function MatchRowSkeleton() {
  return (
    <li className={`${styles.mb} ${styles.skr}`}>
      <span className={`${styles.sk} ${styles.wl}`} />
      <span className={styles.two}>
        <span className={`${styles.lt} ${styles.sk}`} />
        <span className={`${styles.lt} ${styles.sk}`} />
      </span>
      <span className={styles.mn}>
        <span className={styles.sk} style={{ width: "46%", height: 14 }} />
        <span className={styles.sk} style={{ width: "30%", height: 12, marginTop: 7 }} />
      </span>
      <span className={styles.sc}>
        <span className={styles.sk} style={{ width: 44, height: 16 }} />
      </span>
      <span className={styles.pt} />
      <span className={styles.tl} />
      <span className={styles.wh} />
    </li>
  );
}

export interface MatchesProps {
  readonly art: LegendArt;
  readonly now: number;
  /** `null`: a lista não carregou. */
  readonly items: readonly UserMatchItem[] | null;
  /** "39–26" do recorte, quando os números carregaram. */
  readonly record: string | null;
  readonly legendName: string | null;
  readonly busy: boolean;
  readonly openId: string | null;
  readonly detail: DetailState | null;
  /** Quantas pedir no botão; `null` sem próxima página. */
  readonly next: number | null;
  readonly more: "idle" | "loading" | "error";
  readonly empty: { readonly title: string; readonly text: string; readonly action: string };
  readonly onEmptyAction: () => void;
  readonly onClearLegend: () => void;
  readonly onToggle: (matchId: string) => void;
  readonly onRetryDetail: () => void;
  readonly onMore: () => void;
  readonly onRetry: () => void;
}

export function Matches(props: MatchesProps) {
  const { items, legendName, more, next } = props;
  return (
    <section
      className={`panel ${styles.ml}`}
      data-testid="you-matches"
      aria-busy={props.busy || undefined}
    >
      <header className={styles.ph}>
        <h2>Matches</h2>
        {legendName ? (
          <button
            type="button"
            className={styles.fchip}
            aria-label={`Stop filtering by ${legendName}`}
            onClick={props.onClearLegend}
          >
            Playing {legendName}
            <X aria-hidden="true" size={14} />
          </button>
        ) : null}
        <span className={`num ${styles.note} ${styles.phr}`} data-testid="you-matches-record">
          {items && items.length > 0 ? props.record : null}
        </span>
      </header>
      {items === null ? (
        <div className={styles.empty} role="alert">
          <h2>Couldn’t load your matches</h2>
          <p>Your rank and record above are fine.</p>
          <button type="button" className="btn btn-secondary" onClick={props.onRetry}>
            Try again
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className={styles.empty}>
          <h2>{props.empty.title}</h2>
          <p>{props.empty.text}</p>
          <button type="button" className="btn btn-secondary" onClick={props.onEmptyAction}>
            {props.empty.action}
          </button>
        </div>
      ) : (
        <>
          <ul>
            {items.map((match) => (
              <MatchRow
                key={match.matchId}
                match={match}
                art={props.art}
                now={props.now}
                detail={props.openId === match.matchId ? props.detail : null}
                onToggle={() => props.onToggle(match.matchId)}
                onRetry={props.onRetryDetail}
              />
            ))}
          </ul>
          {next !== null ? (
            <div className={styles.more} data-testid="you-show-more">
              {more === "error" ? (
                <p className={styles.er} role="alert" data-testid="you-more-error">
                  Couldn’t load more matches.
                </p>
              ) : null}
              <button
                type="button"
                className={`btn btn-secondary ${styles.mw}`}
                disabled={more === "loading"}
                aria-busy={more === "loading" || undefined}
                onClick={props.onMore}
              >
                {more === "loading" ? (
                  <>
                    <LoaderCircle aria-hidden="true" size={17} className={styles.spn} />
                    Loading
                  </>
                ) : more === "error" ? (
                  "Try again"
                ) : (
                  `Show ${next} more`
                )}
              </button>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
