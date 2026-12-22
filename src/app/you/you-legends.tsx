/** "Your Legends" (#1311): clicar numa Legend filtra as partidas. */
import { legendParts } from "../leaderboard/leaderboard-text";
import type { LegendArt } from "@/lib/sim/cards/legend-art";
import { Thumb } from "./you-art";
import type { UserStats } from "./you-data";
import { legendNames, plural, winRateLabel } from "./you-text";
import styles from "./you.module.css";

export function YourLegends({
  legends,
  art,
  selected,
  onToggle,
}: {
  readonly legends: UserStats["legends"];
  readonly art: LegendArt;
  readonly selected: string | null;
  readonly onToggle: (legend: string) => void;
}) {
  const names = legendNames(legends.map((entry) => entry.legend));
  return (
    <section className={`panel ${styles.lg}`} data-testid="you-legends">
      <header className={styles.ph}>
        <h2>Your Legends</h2>
      </header>
      <ul>
        {legends.map((entry) => {
          const rate = winRateLabel(entry.wins, entry.games);
          return (
            <li key={entry.legend}>
              <button
                type="button"
                className={styles.lr}
                aria-pressed={selected === entry.legend}
                onClick={() => onToggle(entry.legend)}
                data-testid="you-legend"
              >
                <Thumb art={art} legend={entry.legend} />
                <span className={styles.mn}>
                  <b className={styles.ell}>
                    {names.get(entry.legend) ?? legendParts(entry.legend).name}
                  </b>
                  <small className={styles.ell}>{entry.lastDeckName}</small>
                </span>
                <span className={`num ${styles.lw}`}>
                  {entry.wins}–{entry.losses}
                </span>
                <span className={`num ${styles.lp}`}>
                  {rate ?? <small>{plural(entry.games, "match")}</small>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
