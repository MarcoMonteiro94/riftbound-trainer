/**
 * Telas do leaderboard Ranked (S4, #1048): apresentação pura a partir do
 * payload público do repositório. Sem estado de servidor aqui, para os testes
 * de componente/jsdom cobrirem empty, lista, tabela e linha "Your rank".
 */
import { ArrowLeft, Trophy, User } from "lucide-react";
import Link from "next/link";
import { seasonLabel, type LeaderboardEntry, type LeaderboardPayload } from "@/lib/leaderboard";
import { rankFor } from "@/lib/sim/online/ranks";
import { RankEmblem } from "@/components/ranks/RankEmblem";
import { RankProgress } from "@/components/ranks/RankProgress";
import styles from "./leaderboard.module.css";

export interface LeaderboardViewProps {
  readonly data: LeaderboardPayload;
}

function Stat({ label, value }: { readonly label: string; readonly value: string | number }) {
  return (
    <div className={styles.stat}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function resultLabel(wins: number, losses: number): string {
  return `${wins} ${wins === 1 ? "win" : "wins"}, ${losses} ${losses === 1 ? "loss" : "losses"}`;
}

function YouChip() {
  return (
    <span className={`chip chip-gold ${styles.youChip}`} data-testid="you-chip">
      You
    </span>
  );
}

export function LeaderboardView({ data }: LeaderboardViewProps) {
  const label = seasonLabel(data.season);
  const current = data.season === data.currentSeason;
  const me = data.me;
  const meRank = me === null ? null : rankFor(me.rating);
  const isMe = (entry: LeaderboardEntry) =>
    me !== null &&
    entry.rank === me.rank &&
    entry.displayName === me.displayName &&
    entry.rating === me.rating &&
    entry.peakRating === me.peakRating &&
    entry.games === me.games &&
    entry.wins === me.wins &&
    entry.losses === me.losses &&
    entry.legend === me.legend &&
    entry.lastMatchAt === me.lastMatchAt;
  const rowKey = (entry: LeaderboardEntry) =>
    `${entry.rank}-${entry.displayName}-${entry.rating}-${entry.games}-${entry.peakRating}`;

  return (
    <div className={styles.pageInner} data-testid="leaderboard">
      <header className={styles.head}>
        <div className={styles.headCopy}>
          <p className={`overline ${styles.kicker}`}>Ranked</p>
          <h1 className={styles.title}>Leaderboard</h1>
          <p className={styles.lede}>
            Top Ranked players for {label} ({data.season}). Seasons follow the UTC calendar and
            reset on the 1st at 00:00 UTC.
          </p>
          <div className={styles.headLinks}>
            <Link href="/you" className={styles.currentLink} data-testid="leaderboard-you-link">
              <User aria-hidden="true" size={15} strokeWidth={1.8} />
              Your profile
            </Link>
            {current ? null : (
              <Link
                href="/leaderboard"
                className={styles.currentLink}
                data-testid="current-season-link"
              >
                <ArrowLeft aria-hidden="true" size={15} strokeWidth={1.8} />
                Current season
              </Link>
            )}
          </div>
        </div>
        <form
          method="get"
          action="/leaderboard"
          className={styles.seasonForm}
          data-testid="season-form"
        >
          <label htmlFor="leaderboard-season" className={styles.label}>
            Season
          </label>
          <div className={styles.seasonRow}>
            <select
              key={data.season}
              id="leaderboard-season"
              name="season"
              defaultValue={data.season}
              className={styles.select}
              data-testid="season-select"
            >
              {data.seasons.map((season) => (
                <option key={season} value={season}>
                  {seasonLabel(season)}
                  {season === data.currentSeason ? " · Current" : ""}
                </option>
              ))}
            </select>
            <button type="submit" className="btn btn-secondary" data-testid="season-submit">
              View season
            </button>
          </div>
        </form>
      </header>

      {data.entries.length === 0 ? (
        <section
          className={styles.empty}
          aria-labelledby="leaderboard-empty-title"
          data-testid="leaderboard-empty"
        >
          <span className={styles.emptyIcon} aria-hidden="true">
            <Trophy size={26} strokeWidth={1.8} />
          </span>
          <h2 id="leaderboard-empty-title" className={styles.emptyTitle}>
            No ranked games yet
          </h2>
          <p className={styles.muted}>
            Nobody has finished a Ranked match in {label}. Be the first on the board.
          </p>
          <Link href="/online?mode=ranked" className="btn btn-primary" data-testid="empty-cta">
            Play Ranked
          </Link>
        </section>
      ) : (
        <>
          <section
            className={styles.youPanel}
            aria-labelledby="your-rank-title"
            data-testid="your-rank"
          >
            <h2 id="your-rank-title" className={styles.sectionTitle}>
              Your rank
            </h2>
            {me === null ? (
              <div className={styles.youEmpty}>
                <p className={styles.youHeadline}>You haven&apos;t played Ranked in {label}.</p>
                <p className={styles.muted}>
                  Play Ranked matches to earn a rating and appear on the leaderboard.
                </p>
                <Link href="/online?mode=ranked" className="btn btn-secondary">
                  Play Ranked
                </Link>
              </div>
            ) : (
              <div className={styles.youCard}>
                <div className={styles.youTop}>
                  <p className={styles.youRankline} data-testid="your-rank-line">
                    Your rank: <b>#{me.rank}</b>
                  </p>
                  <span className={styles.youName}>{me.displayName}</span>
                </div>
                {meRank === null ? null : (
                  <div
                    className={styles.youRank}
                    data-testid="your-rank-tier"
                    data-tier={meRank.tier.id}
                  >
                    <span className={styles.youRankEmblem} data-tier={meRank.tier.id}>
                      <RankEmblem tier={meRank.tier.id} size={34} />
                    </span>
                    <div className={styles.youRankText}>
                      <p className={styles.youTier} data-testid="your-rank-name">
                        {meRank.tier.name}
                      </p>
                      <RankProgress rating={me.rating} testId="your-rank-progress" />
                    </div>
                  </div>
                )}
                <dl className={styles.statsRow}>
                  <Stat label="Rating" value={me.rating} />
                  <Stat label="Peak" value={me.peakRating} />
                  <Stat label="Games" value={me.games} />
                  <Stat label="W–L" value={`${me.wins}–${me.losses}`} />
                </dl>
              </div>
            )}
          </section>

          <section className={styles.board} aria-labelledby="leaderboard-board-title">
            <div className={styles.boardHead}>
              <h2 id="leaderboard-board-title" className={styles.sectionTitle}>
                Top {data.entries.length} · {label}
              </h2>
              <p className={styles.boardNote}>
                Ranked by rating, then games played. Ties break by account order.
              </p>
            </div>

            <div className={styles.tableWrap}>
              <table className={styles.table} data-testid="leaderboard-table">
                <caption className={styles.srOnly}>Ranked leaderboard for {label} (UTC)</caption>
                <thead>
                  <tr>
                    <th scope="col" className={styles.rankCol}>
                      Pos
                    </th>
                    <th scope="col">Player</th>
                    <th scope="col">Rank</th>
                    <th scope="col" className={styles.numCol}>
                      Rating
                    </th>
                    <th scope="col" className={styles.numCol}>
                      Games
                    </th>
                    <th scope="col" className={styles.numCol}>
                      W–L
                    </th>
                    <th scope="col" className={styles.numCol}>
                      Peak
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.entries.map((entry) => {
                    const mine = isMe(entry);
                    const rank = rankFor(entry.rating);
                    return (
                      <tr
                        key={rowKey(entry)}
                        className={mine ? `${styles.row} ${styles.meRow}` : styles.row}
                        data-testid="leaderboard-row"
                        data-rank={entry.rank}
                        data-me={mine ? "true" : undefined}
                      >
                        <td className={`${styles.rankCol} ${styles.rankCell}`}>
                          <span className={styles.rankNum}>#{entry.rank}</span>
                        </td>
                        <td className={styles.playerCell}>
                          <span className={styles.playerName} title={entry.displayName}>
                            {entry.displayName}
                          </span>
                          {mine ? <YouChip /> : null}
                        </td>
                        <td className={styles.tierCell}>
                          <span
                            className={styles.tierBadge}
                            data-testid="leaderboard-rank"
                            data-tier={rank.tier.id}
                          >
                            <RankEmblem tier={rank.tier.id} size={20} />
                            <span className={styles.tierName}>{rank.tier.name}</span>
                          </span>
                        </td>
                        <td className={`${styles.numCol} ${styles.numCell}`}>{entry.rating}</td>
                        <td className={`${styles.numCol} ${styles.numCell}`}>{entry.games}</td>
                        <td className={`${styles.numCol} ${styles.numCell}`}>
                          <span aria-label={resultLabel(entry.wins, entry.losses)}>
                            {entry.wins}–{entry.losses}
                          </span>
                        </td>
                        <td className={`${styles.numCol} ${styles.numCell}`}>{entry.peakRating}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <ul className={styles.cardList} data-testid="leaderboard-list">
              {data.entries.map((entry) => {
                const mine = isMe(entry);
                const rank = rankFor(entry.rating);
                return (
                  <li
                    key={rowKey(entry)}
                    className={mine ? `${styles.playerCard} ${styles.meCard}` : styles.playerCard}
                    data-testid="leaderboard-card"
                    data-rank={entry.rank}
                    data-me={mine ? "true" : undefined}
                  >
                    <div className={styles.cardTop}>
                      <span className={styles.rankNum}>#{entry.rank}</span>
                      <span className={styles.cardName} title={entry.displayName}>
                        {entry.displayName}
                      </span>
                      {mine ? <YouChip /> : null}
                    </div>
                    <span
                      className={styles.tierBadge}
                      data-testid="leaderboard-rank"
                      data-tier={rank.tier.id}
                    >
                      <RankEmblem tier={rank.tier.id} size={20} />
                      <span className={styles.tierName}>{rank.tier.name}</span>
                    </span>
                    <div className={styles.cardStats}>
                      <span className={styles.cardPrimary}>
                        <span className={styles.cardLabel}>Rating</span>
                        <b className={styles.cardValue}>{entry.rating}</b>
                      </span>
                      <span>
                        <span className={styles.cardLabel}>Games</span> {entry.games}
                      </span>
                      <span>
                        <span className={styles.cardLabel}>W–L</span>{" "}
                        <span aria-label={resultLabel(entry.wins, entry.losses)}>
                          {entry.wins}–{entry.losses}
                        </span>
                      </span>
                      <span>
                        <span className={styles.cardLabel}>Peak</span> {entry.peakRating}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>

            <p className={styles.footnote}>
              Rank follows your points: Silver at 1500, +100 per rank. Wins–losses include conceded
              matches.
            </p>
          </section>
        </>
      )}
    </div>
  );
}

export function LeaderboardInvalidSeason({
  message,
  currentSeason,
}: {
  readonly message: string;
  readonly currentSeason: string;
}) {
  return (
    <div className={styles.pageInner} data-testid="leaderboard-invalid">
      <header className={styles.head}>
        <div className={styles.headCopy}>
          <p className={`overline ${styles.kicker}`}>Ranked</p>
          <h1 className={styles.title}>Leaderboard</h1>
        </div>
      </header>
      <section className={styles.errorState} role="alert" data-testid="invalid-season">
        <h2 className={styles.errorTitle}>That leaderboard link isn&apos;t valid</h2>
        <p className={styles.muted}>{message}</p>
        <p className={styles.muted}>
          Pick a season from the {seasonLabel(currentSeason)} leaderboard.
        </p>
        <Link
          href="/leaderboard"
          className="btn btn-secondary"
          data-testid="invalid-season-current"
        >
          View current season
        </Link>
      </section>
    </div>
  );
}
