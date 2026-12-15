"use client";

import { useEffect, useRef } from "react";
import styles from "./help.module.css";

const GLOSSARY: readonly (readonly [string, string])[] = [
  [
    "Base",
    "Your home zone. Units enter play at your Base unless a card says otherwise, and ready units can move from the Base to a Battlefield.",
  ],
  [
    "Battlefield",
    "The shared zones between both players. Control one to score points; moving units to a Contested Battlefield can start a Showdown or Combat.",
  ],
  [
    "Chain",
    "Where spells and abilities wait while players take turns playing Reactions. Each item resolves after both players pass Priority.",
  ],
  [
    "Showdown",
    "The window when a Battlefield is Contested or a Combat starts. Players alternate Focus, and Actions and Reactions can be played.",
  ],
  [
    "Priority",
    "Your turn to act outside a Showdown. Play cards, activate abilities or move units; outside a Chain, the Turn Player ends the turn.",
  ],
  [
    "Rune Pool",
    "Temporary Energy and Power from your runes. It empties at the start of each Main Phase and at the end of the turn.",
  ],
  [
    "Exhaust/Ready",
    "Exhausting turns a card sideways and uses it for the turn. Ready cards can act or pay costs; your cards ready during the Awaken Phase.",
  ],
  [
    "Victory Score",
    "The first player to 8 points wins. You score by Conquering a Battlefield and by Holding one at the start of your turn.",
  ],
];

const TURN_FLOW: readonly (readonly [string, string])[] = [
  ["Awaken", "ready your cards."],
  ["Beginning", "resolve start-of-turn effects and the scoring step."],
  ["Channel", "add 2 runes from your Rune Deck to your Base, ready."],
  ["Draw", "draw 1 card."],
  ["Main", "play cards, activate abilities and move units; end the turn here when done."],
  ["Ending", "resolve end-of-turn effects, expire this-turn effects and clean up."],
];

const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

export interface HelpDrawerProps {
  readonly onClose: () => void;
  readonly onReplayTips: () => void;
}

/**
 * Match help drawer (#268): the official glossary and how a turn flows. Opens
 * from the header, keeps focus inside, closes with Escape or the backdrop and
 * gives focus back to the control that opened it.
 */
export function HelpDrawer({ onClose, onReplayTips }: HelpDrawerProps) {
  const panel = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab" || panel.current === null) return;
      const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (element) => !element.hasAttribute("disabled"),
      );
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !panel.current.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (previous !== null && previous.getClientRects().length > 0) {
        previous.focus();
      } else {
        const fallback = document.querySelector<HTMLElement>('[data-testid="match-menu-toggle"]');
        if (fallback !== null && fallback.getClientRects().length > 0) fallback.focus();
        else previous?.focus();
      }
    };
  }, [onClose]);

  return (
    <div
      className={styles.backdrop}
      data-testid="help-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside
        ref={panel}
        className={styles.drawer}
        data-testid="help-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="match-help-title"
        tabIndex={-1}
      >
        <div className={styles.drawerHead}>
          <div>
            <p className={styles.eyebrow}>Match help</p>
            <h2 id="match-help-title" className={styles.drawerTitle}>
              How to play Riftbound
            </h2>
          </div>
          <button ref={closeRef} type="button" className={styles.closeButton} onClick={onClose}>
            Close help
          </button>
        </div>
        <div className={styles.drawerBody}>
          <section aria-labelledby="help-glossary-title">
            <h3 id="help-glossary-title" className={styles.sectionTitle}>
              Glossary
            </h3>
            <dl className={styles.glossary}>
              {GLOSSARY.map(([term, definition]) => (
                <div key={term}>
                  <dt className={styles.term}>{term}</dt>
                  <dd className={styles.definition}>{definition}</dd>
                </div>
              ))}
            </dl>
          </section>
          <section aria-labelledby="help-turn-title">
            <h3 id="help-turn-title" className={styles.sectionTitle}>
              How a turn flows
            </h3>
            <ol className={styles.flow}>
              {TURN_FLOW.map(([phase, text]) => (
                <li key={phase}>
                  <strong>{phase}</strong> — {text}
                </li>
              ))}
            </ol>
          </section>
          <button type="button" className={styles.replayButton} onClick={onReplayTips}>
            Replay tips
          </button>
        </div>
      </aside>
    </div>
  );
}
