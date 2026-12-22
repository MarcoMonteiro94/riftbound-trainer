/**
 * O Cartão do jogador (#1311): arte da Legend mais usada no recorte, nome,
 * posição, rank e pontos, e ao lado o retrospecto do recorte.
 */
import { Bot, Play } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { RankEmblem } from "@/components/ranks/RankEmblem";
import { legendParts, monthName, rankBar } from "../leaderboard/leaderboard-text";
import type { LegendArt } from "@/lib/sim/cards/legend-art";
import { CardBack, Portrait } from "./you-art";
import type { UserRanked, UserStats, YouMode } from "./you-data";
import { formatNumber, seasonName, streakLabel, winRateLabel } from "./you-text";
import styles from "./you.module.css";

const PLAY_RANKED = "/online?mode=ranked";

const Dash = () => <span className={styles.mut}>–</span>;

/** Quem nunca jogou online: o que o cartão vai ganhar e como começar. */
export function FirstMatchCard({ playerName }: { readonly playerName: string }) {
  return (
    <section className={`panel ${styles.hero} ${styles.h0}`} data-testid="you-card">
      <CardBack />
      <div className={styles.hb} data-testid="you-profile">
        <h2 data-testid="you-profile-name">{playerName}</h2>
        <p className={styles.h0t}>
          Play your first online match and this card gets your Legend, your rank and your record.
        </p>
        <div className={styles.acts}>
          <Link href="/online" className="btn btn-primary">
            <Play aria-hidden="true" size={16} />
            Play online
          </Link>
          <Link href="/practice?vs=bot" className="btn btn-secondary">
            <Bot aria-hidden="true" size={16} />
            Play vs Bot
          </Link>
        </div>
      </div>
    </section>
  );
}

/** Os números falharam, as partidas não. */
export function UnloadedCard({
  playerName,
  onRetry,
}: {
  readonly playerName: string;
  readonly onRetry: () => void;
}) {
  return (
    <section className={`panel ${styles.hero} ${styles.h0}`} data-testid="you-card">
      <CardBack />
      <div className={styles.hb} data-testid="you-profile">
        <h2 data-testid="you-profile-name">{playerName}</h2>
        <p className={styles.h0t}>Your rank and record didn’t load. Your matches are below.</p>
        <div className={styles.acts}>
          <button type="button" className="btn btn-secondary" onClick={onRetry}>
            Try again
          </button>
        </div>
      </div>
    </section>
  );
}

function RankBlock({ ranked, season }: { readonly ranked: UserRanked; readonly season: string }) {
  const bar = rankBar(ranked.points);
  const leaderboard = ranked.final ? `/leaderboard?season=${ranked.season}` : "/leaderboard";
  return (
    <div className={styles.rank} data-testid="you-rank">
      <div className={styles.hr}>
        <RankEmblem tier={bar.tier} size={56} className={styles.emblem} />
        <p className={styles.hp}>
          <Link href={leaderboard} className={styles.lnk} data-testid="you-position-link">
            <span className="num">#{formatNumber(ranked.position)}</span> {bar.name}
          </Link>
          {ranked.final ? (
            <small className={styles.note}>Final position</small>
          ) : season === "all" ? (
            <small className={styles.note}>This season</small>
          ) : null}
        </p>
        <b className={`num ${styles.hpt}`} data-testid="you-points">
          {formatNumber(ranked.points)}
        </b>
      </div>
      <div>
        <span className={styles.bar} role="img" aria-label={bar.label} data-testid="you-rank-bar">
          <i style={{ width: `${bar.percent}%`, background: `var(--color-rank-${bar.tier})` }} />
        </span>
        <p className={`num ${styles.note} ${styles.hpb}`}>
          <span>{formatNumber(bar.floor)}</span>
          <span>
            {ranked.final ? (
              `Peak ${formatNumber(ranked.peak)}`
            ) : bar.next === null ? (
              "Top rank"
            ) : (
              <>
                <b>{formatNumber(bar.next.points)}</b> to {bar.next.name}
              </>
            )}
          </span>
        </p>
      </div>
    </div>
  );
}

function NoRank({ previous }: { readonly previous: UserStats["previous"] | false }) {
  return (
    <div className={styles.nork} data-testid="you-rank">
      <RankEmblem tier="silver" size={48} className={styles.norkEmblem} />
      <div>
        <b>{previous ? "No rank this season yet" : "No rank yet"}</b>
        <p className={styles.note}>
          {previous ? (
            <>
              {previous.position !== null && previous.points !== null
                ? `You finished ${monthName(previous.season)} at #${formatNumber(previous.position)}, ${rankBar(previous.points).name}. `
                : null}
              Everyone is back to 1,500 points.
            </>
          ) : (
            "Everyone starts at 1,500 points, in Silver."
          )}
        </p>
      </div>
      <Link href={PLAY_RANKED} className="btn btn-primary">
        <Play aria-hidden="true" size={16} />
        Play Ranked
      </Link>
    </div>
  );
}

function Stat({
  id,
  term,
  hint,
  children,
}: {
  readonly id: string;
  readonly term: string;
  readonly hint?: string;
  readonly children: ReactNode;
}) {
  return (
    <div data-testid={`you-stat-${id}`}>
      <dt>{term}</dt>
      <dd className="num">
        {children}
        {hint ? <small>{hint}</small> : null}
      </dd>
    </div>
  );
}

function WinRate({ wins, games }: { readonly wins: number; readonly games: number }) {
  const rate = winRateLabel(wins, games);
  return (
    <Stat id="winrate" term="Win rate" hint={rate === null ? "after 10 matches" : undefined}>
      {rate ?? <Dash />}
    </Stat>
  );
}

/** Os últimos resultados, do mais antigo para o mais novo. */
function LastMatches({ results }: { readonly results: readonly ("win" | "loss")[] }) {
  const list = results.slice(0, 10).reverse();
  return (
    <div className={styles.hl}>
      <span className={styles.note}>Last {list.length}</span>
      <span
        className={styles.l10}
        role="img"
        aria-label={`Last ${list.length}, oldest first: ${list.join(", ")}`}
        data-testid="you-last10"
      >
        {list.map((result, index) => (
          <span key={index} className={`${styles.wl} ${result === "win" ? styles.w : styles.l}`}>
            {result === "win" ? "W" : "L"}
          </span>
        ))}
      </span>
    </div>
  );
}

export function PlayerCard({
  playerName,
  art,
  stats,
  lastLegend,
  mode,
  season,
  currentSeason,
}: {
  readonly playerName: string;
  readonly art: LegendArt;
  readonly stats: UserStats;
  /** Legend da última partida de qualquer recorte, quando este está vazio. */
  readonly lastLegend: string | null;
  readonly mode: YouMode;
  readonly season: string;
  readonly currentSeason: string;
}) {
  const { totals, ranked, previous } = stats;
  const fresh =
    season === currentSeason && totals.games === 0 && ranked === null && previous !== null
      ? previous
      : null;
  const empty = totals.games === 0 && fresh === null;
  const top = stats.legends[0]?.legend ?? null;
  const legend = top ?? lastLegend;
  const who = legend === null ? null : legendParts(legend);
  const whoLabel =
    who === null ? null : who.epithet === "" ? who.name : `${who.name}, ${who.epithet}`;

  return (
    <section className={`panel ${styles.hero}`} data-testid="you-card">
      {legend === null ? <CardBack /> : <Portrait art={art} legend={legend} />}
      <div className={styles.hb} data-testid="you-profile">
        <div>
          <h2 data-testid="you-profile-name">{playerName}</h2>
          {whoLabel === null ? null : (
            <p className={styles.note}>
              {top === null ? `Last played ${whoLabel}` : `Plays ${whoLabel} most`}
            </p>
          )}
        </div>
        {ranked ? (
          <RankBlock ranked={ranked} season={season} />
        ) : (
          <NoRank previous={fresh ?? false} />
        )}
      </div>
      <div className={styles.hs}>
        {fresh ? <h3>{seasonName(fresh.season)}</h3> : null}
        <dl>
          <Stat id="record" term="W–L">
            {fresh ? (
              `${fresh.totals.wins}–${fresh.totals.losses}`
            ) : empty ? (
              <Dash />
            ) : (
              `${totals.wins}–${totals.losses}`
            )}
          </Stat>
          <WinRate wins={(fresh?.totals ?? totals).wins} games={(fresh?.totals ?? totals).games} />
          {fresh ? (
            <>
              <Stat id="peak" term="Peak">
                {fresh.peak === null ? <Dash /> : formatNumber(fresh.peak)}
              </Stat>
              <Stat id="matches" term="Matches">
                {formatNumber(fresh.totals.games)}
              </Stat>
            </>
          ) : (
            <>
              {mode === "casual" ? (
                <Stat id="matches" term="Matches">
                  {totals.games === 0 ? <Dash /> : formatNumber(totals.games)}
                </Stat>
              ) : (
                <Stat id="peak" term="Peak">
                  {ranked === null ? <Dash /> : formatNumber(ranked.peak)}
                </Stat>
              )}
              <Stat id="streak" term="Streak">
                {streakLabel(stats.streak) ?? <Dash />}
              </Stat>
            </>
          )}
        </dl>
        {fresh ? (
          <LastMatches results={fresh.last10} />
        ) : stats.last10.length > 0 ? (
          <LastMatches results={stats.last10} />
        ) : null}
      </div>
    </section>
  );
}
