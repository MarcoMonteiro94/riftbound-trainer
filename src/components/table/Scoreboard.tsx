import type { TableView } from "@/lib/sim/client";
import styles from "./table.module.css";

function Score({ title, points, max }: { title: string; points: number; max: number }) {
  return (
    <div className={styles.score} aria-label={`${title}: ${points} of ${max} points`} role="group">
      <span className={styles.scoreWho}>{title}</span>
      <b className={styles.scoreValue}>{points}</b>
      <span className={styles.pips} aria-hidden="true">
        {Array.from({ length: max }, (_, index) => (
          <i key={index} className={index < points ? styles.pipOn : undefined} />
        ))}
      </span>
    </div>
  );
}

/** Turn, phase and both players' points against the Victory Score. */
export function Scoreboard({ table }: { readonly table: TableView }) {
  return (
    <section className={styles.scoreboard} aria-label="Scoreboard">
      <p className={styles.turn}>{table.turnText}</p>
      <div className={styles.scores}>
        <Score title="You" points={table.you.points} max={table.victoryScore} />
        <Score title="Opponent" points={table.opponent.points} max={table.victoryScore} />
        <span className={styles.victory}>{table.victoryScore} to win</span>
      </div>
    </section>
  );
}
