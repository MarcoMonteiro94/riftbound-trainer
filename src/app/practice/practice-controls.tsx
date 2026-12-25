"use client";

/**
 * Os controles de treino do modo prática (#123): qual assento a tela joga
 * (hot-seat), a troca automática para quem age, revelar a mão e o deck do
 * oponente, a seed com o link copiável, reiniciar (mesma seed ou nova; desfazer/refazer ficam em `UndoRedoControls`) e o
 * deck de cada lado. Só apresenta: o estado mora em `MatchTable` e na sessão.
 */

import { useState } from "react";
import { BOT_LEVELS, type BotLevel } from "@/lib/sim/ai";
import type { Seat } from "@/lib/sim/engine";
import {
  isPracticeDeckId,
  PRACTICE_DECKS,
  TOURNAMENT_PRACTICE_DECKS,
  type SavedPracticeDeck,
  type PracticeDecks,
} from "@/lib/sim/client";
import { isLocalDeckId } from "@/app/decks/local-deck";
import { MusicControl } from "@/components/audio/MusicControl";
import { PersistenceNotice } from "@/app/decks/persistence-notice";
import { BOT_LEVEL_LABELS, practiceHref, type PracticeOpponent } from "./practice-params";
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
  /** Against the bot: play its moves without the pause between actions. */
  readonly skipBotDelay: boolean;
}

export const DEFAULT_HOT_SEAT_PREFS: HotSeatPrefs = {
  autoSwitch: true,
  reveal: false,
  skipBotDelay: false,
};

export interface PracticeControlsProps {
  readonly seat: Seat;
  /** Who plays Player 2; the hot-seat controls only show for `hotseat`. */
  readonly vs?: PracticeOpponent;
  /** Switch the opponent: a new match with the same seed. */
  readonly onVsChange?: (vs: PracticeOpponent) => void;
  /** The bot's difficulty, chosen before the match and on the rematch. */
  readonly level?: BotLevel;
  readonly onLevelChange?: (level: BotLevel) => void;
  readonly onSeatChange: (seat: Seat) => void;
  readonly prefs: HotSeatPrefs;
  readonly onPrefsChange: (prefs: HotSeatPrefs) => void;
  /** A seeded match: its seed and decks. Absent for a scenario. */
  readonly seeded?: {
    readonly seed: number;
    readonly decks: PracticeDecks;
    /** The explicit `?setup=` of the link, kept in Copy link (#606). */
    readonly setup?: "auto" | "interactive";
    /** A best of 3 against the bot (#1498), kept in Copy link. */
    readonly bestOf?: 3;
    readonly savedDecks?: readonly SavedPracticeDeck[];
    readonly savedDecksUnavailable?: boolean;
    /** The forced First Player from the pre-match panel, kept in the shared link. */
    readonly first?: Seat;
  };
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

/** "Annie - Fiery · 40 cards": what a saved deck is, under its name in the selector. */
function savedDeckSummary(deck: SavedPracticeDeck): string {
  const { legend, champion, mainDeck } = deck.list;
  const name = (id: string) => deck.defs[id]?.name ?? id;
  return `${name(legend)} · ${name(champion)} · ${mainDeck.length + 1} cards`;
}

export function PracticeControls({
  seat,
  vs = "hotseat",
  onVsChange,
  level,
  onLevelChange,
  onSeatChange,
  prefs,
  onPrefsChange,
  seeded,
  onDecksChange,
  onRestart,
  onNewSeed,
}: PracticeControlsProps) {
  const [copy, setCopy] = useState<CopyState>({ kind: "idle" });
  const bot = vs === "bot";
  const savedDeckSelected =
    seeded !== undefined &&
    [seeded.decks.p1, seeded.decks.p2].some((id) => !isPracticeDeckId(id) && !isLocalDeckId(id));

  const copyLink = async () => {
    if (!seeded) return;
    const link = `${window.location.origin}${practiceHref(seeded.seed, seeded.decks, vs, level, seeded.first, seeded.setup, seeded.bestOf)}`;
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
      <MusicControl variant="drawer" />

      {onVsChange ? (
        <div role="group" aria-label="Opponent" className={styles.field}>
          <span className={styles.label} aria-hidden="true">
            Opponent
          </span>
          <div className={styles.segmented}>
            {(
              [
                ["bot", "Bot"],
                ["hotseat", "Hot-seat"],
              ] as const
            ).map(([option, name]) => (
              <button
                key={option}
                type="button"
                className={styles.segment}
                aria-pressed={vs === option}
                onClick={() => vs !== option && onVsChange(option)}
              >
                {name}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {bot && level && onLevelChange ? (
        <div role="group" aria-label="Bot difficulty" className={styles.field}>
          <span className={styles.label} aria-hidden="true">
            Bot difficulty
          </span>
          <div className={styles.segmented}>
            {BOT_LEVELS.map((option) => (
              <button
                key={option}
                type="button"
                className={styles.segment}
                aria-pressed={level === option}
                data-level={option}
                onClick={() => level !== option && onLevelChange(option)}
              >
                {BOT_LEVEL_LABELS[option]}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {bot ? null : (
        <>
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
        </>
      )}

      {seeded && onDecksChange ? (
        <div className={styles.decks}>
          {(["p1", "p2"] as const).map((side) => {
            const selectId = `practice-deck-${side}`;
            const selected = seeded.savedDecks?.find(({ id }) => id === seeded.decks[side]);
            const count = selected?.unscriptedCount ?? 0;
            const summary = selected ? savedDeckSummary(selected) : null;
            const summaryId = `${selectId}-summary`;
            const warningId = `${selectId}-warning`;
            return (
              <div key={side} className={styles.field}>
                <label htmlFor={selectId} className={styles.label}>
                  {SEAT_NAMES[side]} deck
                </label>
                <select
                  id={selectId}
                  className={styles.select}
                  value={seeded.decks[side]}
                  aria-describedby={
                    [summary ? summaryId : null, count > 0 ? warningId : null]
                      .filter(Boolean)
                      .join(" ") || undefined
                  }
                  onChange={(event) =>
                    onDecksChange({ ...seeded.decks, [side]: event.target.value })
                  }
                >
                  <optgroup label="Starters">
                    {PRACTICE_DECKS.map((deck) => (
                      <option key={deck.id} value={deck.id}>
                        {deck.name}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Tournament decks">
                    {TOURNAMENT_PRACTICE_DECKS.map((deck) => (
                      <option key={deck.id} value={deck.id}>
                        {deck.name}
                      </option>
                    ))}
                  </optgroup>
                  {seeded.savedDecks?.length ? (
                    <optgroup label="Saved decks">
                      {seeded.savedDecks.map((deck) => (
                        <option key={deck.id} value={deck.id}>
                          {deck.name}
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                </select>
                {summary && (
                  <p className={styles.deckSummary} id={summaryId} data-testid="deck-summary">
                    {summary}
                  </p>
                )}
                {count > 0 && (
                  <p className={styles.warning} id={warningId} data-testid="deck-support-warning">
                    {count === 1
                      ? "1 card has no rules script and will play without rules text."
                      : `${count} cards have no rules scripts and will play without rules text.`}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      ) : null}

      {seeded?.savedDecksUnavailable && savedDeckSelected && (
        <PersistenceNotice testId="practice-decks-unavailable" />
      )}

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
            {seeded ? "Replay same shuffle" : "Restart"}
          </button>
        ) : null}
        {onNewSeed ? (
          <button type="button" className={styles.button} onClick={onNewSeed}>
            New game
          </button>
        ) : null}
      </div>
    </section>
  );
}
