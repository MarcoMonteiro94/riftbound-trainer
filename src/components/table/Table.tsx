import type { TableView } from "@/lib/sim/client";
import { Battlefield } from "./Battlefield";
import { PlayerArea } from "./PlayerArea";
import styles from "./table.module.css";

function ScoreTrack({
  side,
  points,
  max,
}: {
  readonly side: "you" | "opponent";
  readonly points: number;
  readonly max: number;
}) {
  const order =
    side === "you"
      ? Array.from({ length: max + 1 }, (_, index) => max - index)
      : Array.from({ length: max + 1 }, (_, index) => index);
  return (
    <aside
      className={`${styles.scoreTrack} ${side === "you" ? styles.scoreTrackYou : styles.scoreTrackOpponent}`}
      role="img"
      aria-label={`${side === "you" ? "Your" : "Opponent"} score track: ${points} of ${max}`}
      data-testid={`score-track-${side}`}
    >
      <span className={styles.trackLabel}>{side === "you" ? "You" : "Opp"}</span>
      <ol className={styles.trackNodes} aria-hidden="true">
        {order.map((node) => (
          <li
            key={node}
            className={`${styles.trackNode} ${node === points ? styles.trackNodeNow : ""} ${
              node < points ? styles.trackNodePast : ""
            }`}
          >
            {node}
          </li>
        ))}
      </ol>
    </aside>
  );
}

/** The whole table as one seat sees it, read-only. */
export function Table({ table }: { readonly table: TableView }) {
  return (
    <div className={styles.board}>
      <ScoreTrack side="you" points={table.you.points} max={table.victoryScore} />
      <div className={styles.table} data-testid="table" data-viewer={table.viewer} lang="en">
        <PlayerArea player={table.opponent} />
        <section data-area="battlefields" aria-label="Battlefields" className={styles.battlefields}>
          {table.battlefields.map((battlefield) => (
            <Battlefield key={battlefield.id} battlefield={battlefield} />
          ))}
        </section>
        <PlayerArea player={table.you} />
      </div>
      <ScoreTrack side="opponent" points={table.opponent.points} max={table.victoryScore} />
    </div>
  );
}
