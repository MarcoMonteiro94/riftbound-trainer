"use client";

import { spectatorSeatName, type PlayerView } from "@/lib/sim/client";
import { SeriesMarks } from "@/components/series/series-marks";
import { useSeatPlate } from "./player-names";
import styles from "./player-plate.module.css";
import { useOpponentName } from "./opponent-name";

/**
 * The plate of one seat: the player's or bot's name and, when the match has
 * one, the clock. Spotlight (#988): the active seat's plate gains a halo and a
 * short pulse, and the task line ("Your Priority", "Taking the turn",
 * "Waiting") renders through data-label so the plate's text content stays the
 * name. The clock sits in the plate flow (#1272), never over the task line.
 */
export function PlayerPlate({
  player,
  active,
  className,
  spectator = false,
  task,
}: {
  readonly player: PlayerView;
  /** This seat owns the current focus/priority/decision/turn. */
  readonly active: boolean;
  readonly className?: string;
  readonly spectator?: boolean;
  /** Short task label ("Your Priority", "Taking the turn", "Waiting"). */
  readonly task?: string;
}) {
  const plate = useSeatPlate(player.seat);
  const opponentName = useOpponentName();
  const name = plate?.name ?? (spectator ? spectatorSeatName(player.seat) : player.title);
  const side = player.isViewer ? "you" : "opponent";
  const who = spectator ? name : player.isViewer ? "You" : opponentName;
  const taskLabel = task === undefined || task === "" ? undefined : task;
  return (
    <div
      className={`${side === "you" ? styles.plate : `${styles.plate} ${styles.opponent}`} ${className ?? ""}`}
      data-testid={`player-plate-${side}`}
      data-active={active}
      data-spectator={spectator ? "true" : undefined}
      data-task={taskLabel}
      role="group"
      aria-label={
        spectator
          ? `${name}${active ? ", taking the turn" : ""}${taskLabel === undefined ? "" : `, ${taskLabel}`}`
          : `${who}: ${name}${active ? ", taking the turn" : ""}${taskLabel === undefined ? "" : `, ${taskLabel}`}`
      }
    >
      <span className={styles.name} data-testid="player-name" title={name}>
        {name}
      </span>
      {taskLabel === undefined ? null : (
        <span
          className={styles.task}
          data-testid="player-task"
          data-label={taskLabel}
          aria-hidden="true"
        />
      )}
      {plate?.clock ? (
        <span className={styles.clock} data-testid="player-clock">
          <svg viewBox="0 0 12 12" aria-hidden="true" className={styles.clockIcon}>
            <circle cx="6" cy="6" r="4.6" />
            <path d="M6 3.4V6l1.8 1.2" />
          </svg>
          <span>{plate.clock}</span>
        </span>
      ) : null}
      {plate?.wins === undefined ? null : (
        <SeriesMarks
          wins={plate.wins}
          side={side === "you" ? "you" : "opponent"}
          className={styles.marks}
        />
      )}
    </div>
  );
}
