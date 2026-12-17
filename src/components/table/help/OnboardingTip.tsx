"use client";

import type { Seat } from "@/lib/sim/engine";
import { tipContent, type TipContext, type TipId } from "@/lib/sim/client/onboarding-tips";
import { CoachMark } from "./CoachMark";
import styles from "./help.module.css";

export { KEEP_CLEAR } from "./CoachMark";

export interface OnboardingTipProps {
  readonly tip: TipId;
  readonly context: TipContext;
  readonly seat: Seat;
  readonly onDismiss: (tip: TipId) => void;
}

/** The zone each tip talks about, most specific first; the first one on screen wins. */
const ANCHORS: Record<TipId, readonly string[]> = {
  mulligan: ['[data-testid="mulligan"] [aria-label="Opening hand"]', '[data-testid="mulligan"]'],
  ready: ['[data-testid="ready-to-start"] h2', '[data-testid="ready-to-start"]'],
  firstMain: ['[data-area="you"] section[aria-label$=": Runes"]', '[data-area="you"]'],
  firstChain: ['section[aria-label="Chain"]', '[data-testid="chain-dock"]'],
  firstScoring: ['[data-testid="score-track-you"]'],
};

/**
 * Dismissible first-match tip for the phase on screen (#268), drawn as a coach
 * mark (#535). Mount it with `key={tip}` so a new tip starts in its own spot, closed.
 */
export function OnboardingTip({ tip, context, seat, onDismiss }: OnboardingTipProps) {
  const copy = tipContent(tip, context, seat);
  return (
    <CoachMark
      kind="tip"
      id={tip}
      anchors={ANCHORS[tip]}
      eyebrow="First match tip"
      title={copy.title}
      body={copy.body}
      actions={(focusable) => (
        <button
          type="button"
          className={styles.tipDismiss}
          tabIndex={focusable ? undefined : -1}
          onClick={() => onDismiss(tip)}
        >
          Dismiss tip
        </button>
      )}
    />
  );
}
