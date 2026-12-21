/**
 * Telas de estatísticas globais (S8, #1102): apresentação pura a partir do
 * payload público do repositório. Tabelas no desktop, cards no celular, barras
 * com rótulo e contagem visíveis (nunca só cor) e estados vazio/inválido.
 */
import { Trophy } from "lucide-react";
import Link from "next/link";
import { LOW_SAMPLE_LABEL, NOT_ENOUGH_GAMES_LABEL } from "@/lib/stats/sample";
import {
  formatPeriodLabel,
  formatWinRate,
  recentSeasonOptions,
  type GlobalStatsDecksRow,
  type GlobalStatsPayload,
  type GlobalStatsSampleRow,
  type GlobalStatsChampionsRow,
  type GlobalStatsLegendsRow,
} from "@/lib/stats";
import styles from "./stats.module.css";

export interface StatsViewProps {
  readonly data: GlobalStatsPayload;
}

const PERIOD_OPTIONS = [
  { value: "7d", label: "Last 7 days (UTC)" },
  { value: "30d", label: "Last 30 days (UTC)" },
  { value: "season", label: "Season (UTC)" },
  { value: "all", label: "All time (UTC)" },
] as const;

const MODE_OPTIONS = [
  { value: "all", label: "All modes" },
  { value: "casual", label: "Casual" },
  { value: "ranked", label: "Ranked" },
] as const;

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return count === 1 ? singular : pluralForm;
}

function matchesLabel(count: number): string {
  return `${count} ${plural(count, "match", "matches")}`;
}

function playersLabel(count: number): string {
  return `${count} ${plural(count, "active player")}`;
}

function resultLabel(wins: number, losses: number): string {
  return `${wins} ${plural(wins, "win")}, ${losses} ${plural(losses, "loss", "losses")}`;
}

function resultText(wins: number, losses: number): string {
  return `${wins}–${losses}`;
}

function WinRateValue({ row }: { readonly row: GlobalStatsSampleRow }) {
  return (
    <>
      {row.winRate === null ? (
        <span className={styles.notice}>{row.notice ?? NOT_ENOUGH_GAMES_LABEL}</span>
      ) : (
        <span className={styles.rateValue}>{formatWinRate(row.winRate)}</span>
      )}
      {row.lowSample ? (
        <span className={`chip ${styles.lowSample}`}>{LOW_SAMPLE_LABEL}</span>
      ) : null}
    </>
  );
}

interface RankingRow {
  readonly key: string;
  readonly name: string;
  readonly meta: string | null;
  readonly games: number;
  readonly wins: number;
  readonly losses: number;
  readonly winRate: number | null;
  readonly lowSample: boolean;
  readonly notice: string | null;
}

function toRankingRow(
  source: GlobalStatsSampleRow & { readonly name: string },
  key: string,
  meta: string | null = null,
): RankingRow {
  return {
    key,
    name: source.name,
    meta,
    games: source.games,
    wins: source.wins,
    losses: source.losses,
    winRate: source.winRate,
    lowSample: source.lowSample,
    notice: source.notice,
  };
}

function RankingSection({
  title,
  description,
  nameLabel,
  rows,
  testId,
  periodLabel,
}: {
  readonly title: string;
  readonly description: string;
  readonly nameLabel: string;
  readonly rows: readonly RankingRow[];
  readonly testId: string;
  readonly periodLabel: string;
}) {
  return (
    <section className={styles.section} aria-labelledby={`${testId}-title`} data-testid={testId}>
      <div className={styles.sectionHead}>
        <h2 id={`${testId}-title`} className={styles.sectionTitle}>
          {title}
        </h2>
        <p className={styles.sectionNote}>{description}</p>
      </div>

      {rows.length === 0 ? (
        <p className={styles.emptyInline} data-testid={`${testId}-empty`}>
          No matches yet in this period.
        </p>
      ) : (
        <>
          <div className={styles.tableWrap}>
            <table className={styles.table} data-testid={`${testId}-table`}>
              <caption className={styles.srOnly}>
                {title} for {periodLabel}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{nameLabel}</th>
                  <th scope="col" className={styles.numCol}>
                    Games
                  </th>
                  <th scope="col" className={styles.numCol}>
                    W–L
                  </th>
                  <th scope="col" className={`${styles.numCol} ${styles.rateCol}`}>
                    Win rate
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr
                    key={`${row.key}-${index}`}
                    data-testid={`${testId}-row`}
                    data-name={row.name}
                  >
                    <th scope="row" className={styles.nameCell}>
                      <span className={styles.rowName}>{row.name}</span>
                      {row.meta === null ? null : (
                        <span className={styles.rowMeta}>{row.meta}</span>
                      )}
                    </th>
                    <td className={`${styles.numCol} ${styles.numCell}`}>{row.games}</td>
                    <td className={`${styles.numCol} ${styles.numCell}`}>
                      <span aria-label={resultLabel(row.wins, row.losses)}>
                        {resultText(row.wins, row.losses)}
                      </span>
                    </td>
                    <td className={`${styles.numCol} ${styles.rateCell}`}>
                      <WinRateValue row={row} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className={styles.cardList} data-testid={`${testId}-list`}>
            {rows.map((row, index) => (
              <li
                key={`${row.key}-${index}`}
                className={styles.rankCard}
                data-testid={`${testId}-card`}
                data-name={row.name}
              >
                <div className={styles.rankCardTop}>
                  <span className={styles.cardName}>{row.name}</span>
                  {row.meta === null ? null : <span className={styles.rowMeta}>{row.meta}</span>}
                </div>
                <dl className={styles.cardStats}>
                  <div>
                    <dt>Games</dt>
                    <dd>{row.games}</dd>
                  </div>
                  <div>
                    <dt>W–L</dt>
                    <dd>
                      <span aria-label={resultLabel(row.wins, row.losses)}>
                        {resultText(row.wins, row.losses)}
                      </span>
                    </dd>
                  </div>
                  <div className={styles.cardRate}>
                    <dt>Win rate</dt>
                    <dd>
                      <WinRateValue row={row} />
                    </dd>
                  </div>
                </dl>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function legendRows(rows: readonly GlobalStatsLegendsRow[]): RankingRow[] {
  return rows.map((row) => toRankingRow({ ...row, name: row.legend }, row.legend));
}

function championRows(rows: readonly GlobalStatsChampionsRow[]): RankingRow[] {
  return rows.map((row) => toRankingRow({ ...row, name: row.champion }, row.champion));
}

function deckRows(rows: readonly GlobalStatsDecksRow[]): RankingRow[] {
  return rows.map((row) =>
    toRankingRow(
      { ...row, name: row.name },
      `${row.name}|${row.legend}|${row.champion}|${row.source}`,
      `${row.legend} · ${row.champion}`,
    ),
  );
}

export function StatsHeader() {
  return (
    <header className={styles.head}>
      <div className={styles.headCopy}>
        <p className={`overline ${styles.kicker}`}>Community</p>
        <h1 className={styles.title}>Global stats</h1>
        <p className={styles.lede}>
          Finished online matches across the community. Periods and seasons follow the UTC calendar;
          win rates appear once there are at least 20 games. No player names, accounts or deck lists
          are shown here.
        </p>
      </div>
      <Link
        href="/leaderboard"
        className={styles.leaderboardLink}
        data-testid="stats-leaderboard-link"
      >
        View leaderboard
      </Link>
    </header>
  );
}

function StatsFilters({
  data,
  selectedSeason,
  seasons,
}: {
  readonly data: GlobalStatsPayload;
  readonly selectedSeason: string;
  readonly seasons: readonly string[];
}) {
  const filtered = data.period !== "all" || data.mode !== "all";
  return (
    <form
      method="get"
      action="/stats"
      className={styles.filters}
      data-testid="stats-filters"
      aria-label="Stats filters"
    >
      <div className={styles.filterField}>
        <label htmlFor="stats-period" className={styles.label}>
          Period
        </label>
        <select
          key={data.period}
          id="stats-period"
          name="period"
          defaultValue={data.period}
          className={styles.select}
          data-testid="period-select"
        >
          {PERIOD_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      <div className={styles.filterField}>
        <label htmlFor="stats-mode" className={styles.label}>
          Mode
        </label>
        <select
          key={data.mode}
          id="stats-mode"
          name="mode"
          defaultValue={data.mode}
          className={styles.select}
          data-testid="mode-select"
        >
          {MODE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      <div className={styles.filterField}>
        <label htmlFor="stats-season" className={styles.label}>
          Season
        </label>
        <select
          key={selectedSeason}
          id="stats-season"
          name="season"
          defaultValue={selectedSeason}
          className={styles.select}
          aria-describedby="stats-season-hint"
          data-testid="season-select"
        >
          {seasons.map((season) => (
            <option key={season} value={season}>
              {formatPeriodLabel("season", season)}
            </option>
          ))}
        </select>
        <p id="stats-season-hint" className={styles.hint}>
          Used when Period is Season.
        </p>
      </div>

      <div className={styles.filterActions}>
        <button type="submit" className="btn btn-secondary" data-testid="stats-apply">
          Apply filters
        </button>
        {filtered ? (
          <Link href="/stats" className={styles.resetLink} data-testid="stats-reset">
            Reset
          </Link>
        ) : null}
      </div>
    </form>
  );
}

function StatCards({ data }: { readonly data: GlobalStatsPayload }) {
  const { totals } = data;
  return (
    <section
      className={styles.summary}
      aria-labelledby="stats-summary-title"
      data-testid="stats-summary"
    >
      <div className={styles.summaryHead}>
        <h2 id="stats-summary-title" className={styles.sectionTitle}>
          {data.periodLabel}
        </h2>
        <p className={styles.sectionNote}>
          {data.mode === "all"
            ? "Casual and Ranked matches"
            : data.mode === "casual"
              ? "Casual matches only"
              : "Ranked matches only"}
        </p>
      </div>

      <dl className={styles.cards}>
        <div className={styles.card} data-testid="stats-card-matches">
          <dt>Matches</dt>
          <dd>{totals.matches}</dd>
          <p className={styles.cardNote}>{data.periodLabel}</p>
        </div>
        <div className={styles.card} data-testid="stats-card-players">
          <dt>Active players</dt>
          <dd>{totals.activePlayers}</dd>
          <p className={styles.cardNote}>Distinct accounts in this period</p>
        </div>
        <div className={styles.card} data-testid="stats-card-games">
          <dt>Player games</dt>
          <dd>{resultText(totals.wins, totals.losses)}</dd>
          <p className={styles.cardRate} data-testid="stats-totals-rate">
            <WinRateValue row={totals} />
          </p>
          <p className={styles.cardNote}>One win and one loss per match</p>
        </div>
      </dl>

      <div className={styles.split} data-testid="stats-by-mode">
        <p>
          <b>Casual</b> {matchesLabel(data.byMode.casual.matches)} ·{" "}
          {playersLabel(data.byMode.casual.activePlayers)}
        </p>
        <p>
          <b>Ranked</b> {matchesLabel(data.byMode.ranked.matches)} ·{" "}
          {playersLabel(data.byMode.ranked.activePlayers)}
        </p>
        <p className={styles.splitNote}>Split for the selected period, regardless of Mode.</p>
      </div>
    </section>
  );
}

function RankedDistribution({ data }: { readonly data: GlobalStatsPayload }) {
  const distribution = data.rankedDistribution;
  if (distribution === null) return null;
  const maxCount = Math.max(1, ...distribution.buckets.map((bucket) => bucket.count));
  const seasonLabel = formatPeriodLabel("season", distribution.season);
  return (
    <section
      className={styles.section}
      aria-labelledby="stats-ranked-title"
      data-testid="stats-ranked-distribution"
    >
      <div className={styles.sectionHead}>
        <h2 id="stats-ranked-title" className={styles.sectionTitle}>
          Ranked rating distribution
        </h2>
        <p className={styles.sectionNote}>
          {seasonLabel} · {distribution.totalPlayers}{" "}
          {plural(distribution.totalPlayers, "ranked player")}. The count beside each bar is the
          number of players in that rating band.
        </p>
      </div>

      {distribution.totalPlayers === 0 ? (
        <p className={styles.emptyInline} data-testid="stats-ranked-empty">
          No ranked players this season yet.
        </p>
      ) : (
        <ul className={styles.bars} data-testid="stats-bars">
          {distribution.buckets.map((bucket) => (
            <li
              key={bucket.key}
              className={styles.barRow}
              data-testid="rating-bucket"
              data-bucket={bucket.key}
            >
              <span className={styles.barLabel}>{bucket.label}</span>
              <span className={styles.barTrack} aria-hidden="true">
                <span
                  className={styles.barFill}
                  style={{ width: `${(bucket.count / maxCount) * 100}%` }}
                />
              </span>
              <span className={styles.barCount}>
                {bucket.count} {plural(bucket.count, "player")}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function StatsView({ data }: StatsViewProps) {
  const selectedSeason = data.season ?? data.currentSeason;
  const seasons = recentSeasonOptions(data.currentSeason, data.season);

  return (
    <div className={styles.pageInner} data-testid="stats">
      <StatsHeader />
      <StatsFilters data={data} selectedSeason={selectedSeason} seasons={seasons} />

      {data.totals.matches === 0 ? (
        <section
          className={styles.empty}
          aria-labelledby="stats-empty-title"
          data-testid="stats-empty"
        >
          <span className={styles.emptyIcon} aria-hidden="true">
            <Trophy size={26} strokeWidth={1.8} />
          </span>
          <h2 id="stats-empty-title" className={styles.emptyTitle}>
            No matches yet
          </h2>
          <p className={styles.muted}>
            {data.mode === "all"
              ? `No finished online matches for ${data.periodLabel} yet. Play a match to put numbers on the board.`
              : `No finished ${data.mode} matches for ${data.periodLabel} yet. Play a match to put numbers on the board.`}
          </p>
          <Link href="/play" className="btn btn-primary" data-testid="stats-empty-cta">
            Play a match
          </Link>
        </section>
      ) : (
        <>
          <StatCards data={data} />
          <p className={styles.sampleNote} data-testid="stats-sample-note">
            Win rates appear with 20 or more games; fewer than 5 games is marked {LOW_SAMPLE_LABEL}.
          </p>
          <div className={styles.twoCol}>
            <RankingSection
              title="Most played legends"
              description="Top legends by games played across both seats."
              nameLabel="Legend"
              rows={legendRows(data.legends)}
              testId="stats-legends"
              periodLabel={data.periodLabel}
            />
            <RankingSection
              title="Most played champions"
              description="Top chosen champions by games played across both seats."
              nameLabel="Champion"
              rows={championRows(data.champions)}
              testId="stats-champions"
              periodLabel={data.periodLabel}
            />
          </div>
          <RankingSection
            title="Most played decks"
            description="Saved decks group by deck; starter and custom decks group by their saved snapshot (name, legend and champion)."
            nameLabel="Deck"
            rows={deckRows(data.topDecks)}
            testId="stats-decks"
            periodLabel={data.periodLabel}
          />
          <RankedDistribution data={data} />
        </>
      )}
    </div>
  );
}

export function StatsInvalidFilters({ message }: { readonly message: string }) {
  return (
    <div className={styles.pageInner} data-testid="stats-invalid-filters">
      <StatsHeader />
      <section className={styles.errorState} role="alert" aria-labelledby="stats-invalid-title">
        <h2 id="stats-invalid-title" className={styles.errorTitle}>
          Check your filters
        </h2>
        <p className={styles.muted}>{message}</p>
        <div className={styles.errorActions}>
          <Link href="/stats" className="btn btn-primary" data-testid="stats-invalid-reset">
            Reset filters
          </Link>
        </div>
      </section>
    </div>
  );
}
