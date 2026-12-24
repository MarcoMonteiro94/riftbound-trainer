import styles from "./series-marks.module.css";

/** Games won in a best of 3 (#1488): two diamonds, one lights up per game. */
export function SeriesMarks({
  wins,
  side,
  className = "",
}: {
  readonly wins: number;
  readonly side: "you" | "opponent";
  readonly className?: string;
}) {
  return (
    <span
      className={`${styles.marks} ${side === "you" ? styles.you : styles.opponent} ${className}`}
      role="img"
      aria-label={`${wins} of 2 wins`}
      data-wins={wins}
    >
      {[0, 1].map((game) => (
        <i key={game} data-on={game < wins ? "true" : undefined} />
      ))}
    </span>
  );
}
