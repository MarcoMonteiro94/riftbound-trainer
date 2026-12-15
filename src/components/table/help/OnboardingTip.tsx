"use client";

import type { Seat } from "@/lib/sim/engine";
import { tipContent, type TipContext, type TipId } from "@/lib/sim/client/onboarding-tips";
import styles from "./help.module.css";

export interface OnboardingTipProps {
  readonly tip: TipId;
  readonly context: TipContext;
  readonly seat: Seat;
  readonly onDismiss: (tip: TipId) => void;
}

/** Dismissible first-match tip for the phase on screen (#268). */
export function OnboardingTip({ tip, context, seat, onDismiss }: OnboardingTipProps) {
  const copy = tipContent(tip, context, seat);
  return (
    <aside
      className={styles.tip}
      data-testid="onboarding-tip"
      data-tip={tip}
      aria-label={`${copy.title} tip`}
    >
      <div className={styles.tipText}>
        <p className={styles.tipEyebrow}>First match tip</p>
        <h2 className={styles.tipTitle}>{copy.title}</h2>
        <p className={styles.tipBody}>{copy.body}</p>
      </div>
      <button type="button" className={styles.tipDismiss} onClick={() => onDismiss(tip)}>
        Dismiss tip
      </button>
    </aside>
  );
}
