/**
 * Cabeçalho de `/you` (#1311): título, resumo do recorte, os atalhos do celular
 * (a barra de baixo não tem Leaderboard nem Stats) e o filtro da tela inteira.
 */
import { ChartColumn, Trophy } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { YOU_MODES, type YouMode } from "./you-data";
import { seasonName } from "./you-text";
import styles from "./you.module.css";

const MODE_LABEL: Readonly<Record<YouMode, string>> = {
  all: "All",
  ranked: "Ranked",
  casual: "Casual",
};

export function YouHeader({
  summary,
  controls,
}: {
  readonly summary: ReactNode;
  readonly controls?: ReactNode;
}) {
  return (
    <header className={styles.lhd}>
      <div className={styles.lh1}>
        <h1>You</h1>
        <p data-testid="you-subtitle">{summary}</p>
      </div>
      <nav className={styles.mlk} aria-label="More about your matches">
        <Link href="/leaderboard" className="btn btn-ghost" data-testid="you-leaderboard-link">
          <Trophy aria-hidden="true" size={16} strokeWidth={1.8} />
          Leaderboard
        </Link>
        <Link href="/stats" className="btn btn-ghost" data-testid="you-stats-link">
          <ChartColumn aria-hidden="true" size={16} strokeWidth={1.8} />
          Stats
        </Link>
      </nav>
      {controls}
    </header>
  );
}

export function YouFilterControls({
  mode,
  season,
  seasons,
  onMode,
  onSeason,
}: {
  readonly mode: YouMode;
  readonly season: string;
  /** Temporadas `YYYY-MM`; "All time" entra por último. */
  readonly seasons: readonly string[];
  readonly onMode: (mode: YouMode) => void;
  readonly onSeason: (season: string) => void;
}) {
  return (
    <div className={styles.ctrl}>
      <div className={styles.seg} role="group" aria-label="Mode">
        {YOU_MODES.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={mode === value}
            onClick={() => onMode(value)}
          >
            {MODE_LABEL[value]}
          </button>
        ))}
      </div>
      <select
        className={`select ${styles.season}`}
        aria-label="Season"
        value={season}
        onChange={(event) => onSeason(event.target.value)}
      >
        {[...seasons, "all"].map((value) => (
          <option key={value} value={value}>
            {seasonName(value)}
          </option>
        ))}
      </select>
    </div>
  );
}
