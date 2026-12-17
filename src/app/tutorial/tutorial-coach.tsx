"use client";

import Link from "next/link";
import { CoachMark } from "@/components/table/help/CoachMark";
import { TUTORIAL_STEPS, TUTORIAL_TOTAL } from "@/lib/sim/client";
import styles from "@/components/table/help/help.module.css";

export interface TutorialCoachProps {
  /** The current step, from 0; past the last one the completion card shows. */
  readonly step: number;
  readonly onReplay: () => void;
}

/**
 * The tutorial's coach mark (#688): the current step, pointed at its zone, with
 * a way out (progress is kept). After the last step, a completion card.
 */
export function TutorialCoach({ step, onReplay }: TutorialCoachProps) {
  const current = TUTORIAL_STEPS[step];
  if (!current) {
    return (
      <CoachMark
        key="complete"
        kind="tutorial"
        id="complete"
        anchors={['[data-testid="score-track-you"]']}
        defaultOpen
        eyebrow="Tutorial complete"
        title="You know the basics"
        body="You channeled Runes, played units, conquered and held Battlefields, used the chain in a showdown and scored. Next, play a full match from Play."
        actions={(focusable) => (
          <>
            <Link
              href="/play"
              className={styles.tipPrimary}
              tabIndex={focusable ? undefined : -1}
              data-testid="tutorial-done-play"
            >
              Back to Play
            </Link>
            <button
              type="button"
              className={styles.tipDismiss}
              tabIndex={focusable ? undefined : -1}
              onClick={onReplay}
            >
              Replay tutorial
            </button>
          </>
        )}
      />
    );
  }
  return (
    <CoachMark
      key={current.id}
      kind="tutorial"
      id={current.id}
      anchors={current.zones}
      eyebrow={`Tutorial · Step ${step + 1} of ${TUTORIAL_TOTAL}`}
      title={current.title}
      body={current.body}
      actions={(focusable) => (
        <Link
          href="/play"
          className={styles.tipDismiss}
          tabIndex={focusable ? undefined : -1}
          data-testid="tutorial-exit"
        >
          Exit tutorial
        </Link>
      )}
    />
  );
}
