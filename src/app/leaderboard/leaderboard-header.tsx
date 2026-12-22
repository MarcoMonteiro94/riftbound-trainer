/**
 * Topo de `/leaderboard` (#1300): título, linha da temporada, busca, filtro de
 * Legend e seletor de temporada. O mesmo topo em todos os estados.
 */
import { Search } from "lucide-react";
import { seasonLabel } from "@/lib/leaderboard";
import type { LegendOption } from "./leaderboard-text";
import styles from "./leaderboard.module.css";

export interface LeaderboardControlsProps {
  readonly season: string;
  readonly seasons: readonly string[];
  readonly legend: string;
  readonly legends: readonly LegendOption[];
  readonly search: string;
  readonly onSearch: (search: string) => void;
  readonly onLegend: (legend: string) => void;
  readonly onSeason: (season: string) => void;
}

export interface LeaderboardHeaderProps extends LeaderboardControlsProps {
  /** Temporada citada na linha abaixo do título. */
  readonly titleSeason: string;
  /** Ausente enquanto não há dados: a linha fica só com a temporada. */
  readonly summary?: { readonly players: string; readonly timing: string };
}

export function LeaderboardHeader({ titleSeason, summary, ...controls }: LeaderboardHeaderProps) {
  const { season, seasons, legend, legends, search } = controls;
  return (
    <header className={styles.lhd}>
      <div>
        <h1>Leaderboard</h1>
        <p>
          Ranked, {seasonLabel(titleSeason)}
          {summary ? (
            <>
              {" · "}
              <span className={styles.nb}>{summary.players}</span>
              {" · "}
              <span className={styles.nb}>{summary.timing}</span>
            </>
          ) : null}
        </p>
      </div>
      <div className={styles.ctrl}>
        <label className={styles.field}>
          <span className={styles.sr}>Search player</span>
          <Search aria-hidden="true" size={16} strokeWidth={1.8} />
          <input
            className="input"
            type="search"
            placeholder="Search player"
            autoComplete="off"
            value={search}
            onChange={(event) => controls.onSearch(event.target.value)}
          />
        </label>
        <select
          className="select"
          aria-label="Legend"
          value={legend}
          onChange={(event) => controls.onLegend(event.target.value)}
        >
          <option value="">All Legends</option>
          {legends.map((option) => (
            <option key={option.slug} value={option.slug}>
              {option.label}
            </option>
          ))}
        </select>
        <select
          className="select"
          aria-label="Season"
          value={season}
          onChange={(event) => controls.onSeason(event.target.value)}
        >
          {seasons.map((value) => (
            <option key={value} value={value}>
              {seasonLabel(value)}
            </option>
          ))}
        </select>
      </div>
    </header>
  );
}
