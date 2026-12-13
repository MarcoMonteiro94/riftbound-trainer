"use client";

/**
 * Os controles de treino do modo prática (#123): qual assento a tela joga
 * (hot-seat), a troca automática para quem age, revelar a mão e o deck do
 * oponente, a seed com o link copiável, reiniciar (mesma seed ou nova) e o
 * deck de cada lado. Só apresenta: o estado mora em `MatchTable` e na sessão.
 */

import { useState } from "react";
import type { Seat } from "@/lib/sim/engine";
import { PRACTICE_DECKS, type PracticeDeckId, type PracticeDecks } from "@/lib/sim/client";
import { practiceHref } from "./practice-params";
import styles from "./practice-controls.module.css";

export const SEAT_NAMES: Readonly<Record<Seat, string>> = {
  p1: "Player 1",
  p2: "Player 2",
};

export interface HotSeatPrefs {
  /** Switch the screen to the seat that has Priority or a decision. */
  readonly autoSwitch: boolean;
  /** Show the opponent's hand and Main Deck. */
  readonly reveal: boolean;
}

export const DEFAULT_HOT_SEAT_PREFS: HotSeatPrefs = { autoSwitch: true, reveal: false };

export interface PracticeControlsProps {
  readonly seat: Seat;
  readonly onSeatChange: (seat: Seat) => void;
  readonly prefs: HotSeatPrefs;
  readonly onPrefsChange: (prefs: HotSeatPrefs) => void;
  /** A seeded match: its seed and decks. Absent for a scenario. */
  readonly seeded?: { readonly seed: number; readonly decks: PracticeDecks };
  readonly onDecksChange?: (decks: PracticeDecks) => void;
  /** Start this match over: same seed, same opening hands. */
  readonly onRestart?: () => void;
  /** Start over with a new seed. */
  readonly onNewSeed?: () => void;
}

type CopyState =
  | { readonly kind: "idle" }
  | { readonly kind: "copied" }
  | { readonly kind: "failed"; readonly link: string };

export function PracticeControls({
  seat,
  onSeatChange,
  prefs,
  onPrefsChange,
  seeded,
  onDecksChange,
  onRestart,
  onNewSeed,
}: PracticeControlsProps) {
  const [copy, setCopy] = useState<CopyState>({ kind: "idle" });

  const copyLink = async () => {
    if (!seeded) return;
    const link = `${window.location.origin}${practiceHref(seeded.seed, seeded.decks)}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopy({ kind: "copied" });
    } catch {
      setCopy({ kind: "failed", link });
    }
  };

  return (
    <section className={styles.controls} aria-labelledby="practice-controls-title">
      <h2 id="practice-controls-title" className={styles.title}>
        Practice
      </h2>

      <div role="group" aria-label="Playing as" className={styles.field}>
        <span className={styles.label} aria-hidden="true">
          Playing as
        </span>
        <div className={styles.segmented}>
          {(["p1", "p2"] as const).map((option) => (
            <button
              key={option}
              type="button"
              className={styles.segment}
              aria-pressed={seat === option}
              onClick={() => onSeatChange(option)}
            >
              {SEAT_NAMES[option]}
            </button>
          ))}
        </div>
      </div>

      <label className={styles.check}>
        <input
          type="checkbox"
          checked={prefs.autoSwitch}
          onChange={(event) => onPrefsChange({ ...prefs, autoSwitch: event.target.checked })}
        />
        Switch to the player who acts
      </label>
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={prefs.reveal}
          onChange={(event) => onPrefsChange({ ...prefs, reveal: event.target.checked })}
        />
        Reveal the opponent&apos;s hand and deck
      </label>

      {seeded && onDecksChange ? (
        <div className={styles.decks}>
          {(["p1", "p2"] as const).map((side) => (
            <label key={side} className={styles.field}>
              <span className={styles.label}>{SEAT_NAMES[side]} deck</span>
              <select
                className={styles.select}
                value={seeded.decks[side]}
                onChange={(event) =>
                  onDecksChange({
                    ...seeded.decks,
                    [side]: event.target.value as PracticeDeckId,
                  })
                }
              >
                {PRACTICE_DECKS.map((deck) => (
                  <option key={deck.id} value={deck.id}>
                    {deck.name}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      ) : null}

      {seeded ? (
        <div className={styles.seedRow}>
          <p className={styles.seed}>
            Seed <span className={styles.mono}>{seeded.seed}</span>
          </p>
          <button type="button" className={styles.button} onClick={copyLink}>
            Copy link
          </button>
        </div>
      ) : null}
      {copy.kind === "copied" ? (
        <p className={styles.note} role="status">
          Link copied.
        </p>
      ) : copy.kind === "failed" ? (
        <p className={styles.note} role="alert">
          Couldn&apos;t copy. Copy this link instead:{" "}
          <a href={copy.link} className={styles.link}>
            {copy.link}
          </a>
        </p>
      ) : null}

      <div className={styles.actions}>
        {onRestart ? (
          <button type="button" className={styles.button} onClick={onRestart}>
            {seeded ? "Restart (same seed)" : "Restart"}
          </button>
        ) : null}
        {onNewSeed ? (
          <button type="button" className={styles.button} onClick={onNewSeed}>
            New seed
          </button>
        ) : null}
      </div>
    </section>
  );
}
