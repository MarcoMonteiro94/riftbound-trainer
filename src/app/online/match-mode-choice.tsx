"use client";

/** Escolha de modo (Casual/Ranked) com tiles acessíveis, compartilhada pelo hub. */

import { Check, Trophy, Users } from "lucide-react";
import styles from "./online.module.css";

export type MatchMode = "casual" | "ranked";

/** Conta do hub online (#1042): toda a área online exige sessão logada. */
export type OnlineAccount = {
  readonly kind: "signed-in";
  readonly name: string;
  /** Ausente até o backend ranqueado responder; nunca vem do cliente. */
  readonly rating?: number;
};

export interface MatchModeChoiceProps {
  readonly mode: MatchMode;
  readonly account: OnlineAccount;
  readonly rankedLocked?: boolean;
  readonly disabled?: boolean;
  /** Contas beta (#1209): usuários novos só veem Casual; Ranked fica oculto. */
  readonly showRanked?: boolean;
  readonly onChange: (mode: MatchMode) => void;
}

export function MatchModeChoice({
  mode,
  account,
  rankedLocked = false,
  disabled = false,
  showRanked = true,
  onChange,
}: MatchModeChoiceProps) {
  const rankedSub =
    account.rating !== undefined ? `Play for rating · ${account.rating}` : "Play for rating";
  return (
    <div
      className={showRanked ? styles.modes : `${styles.modes} ${styles.modesSingle}`}
      role="radiogroup"
      aria-label="Match mode"
    >
      <button
        type="button"
        role="radio"
        aria-checked={mode === "casual"}
        className={styles.modeTile}
        data-testid="mode-casual"
        disabled={disabled}
        onClick={() => onChange("casual")}
      >
        <span className={styles.modeIcon} aria-hidden="true">
          <Users size={18} strokeWidth={1.8} />
        </span>
        <span className={styles.modeCopy}>
          <span className={styles.modeTitle}>Casual</span>
          <span className={styles.modeSub}>Play a stranger · No rating</span>
          <span className={styles.modeNote}>No rating</span>
        </span>
        {mode === "casual" ? (
          <Check className={styles.modeCheckIcon} aria-hidden="true" size={15} strokeWidth={2.4} />
        ) : null}
      </button>
      {showRanked ? (
        <button
          type="button"
          role="radio"
          aria-checked={mode === "ranked"}
          className={styles.modeTile}
          data-testid="mode-ranked"
          disabled={disabled}
          aria-describedby={rankedLocked ? "ranked-note" : undefined}
          onClick={() => onChange("ranked")}
        >
          <span className={styles.modeIcon} aria-hidden="true">
            <Trophy size={18} strokeWidth={1.8} />
          </span>
          <span className={styles.modeCopy}>
            <span className={styles.modeTitle}>Ranked</span>
            <span className={styles.modeSub}>{rankedSub}</span>
            <span className={styles.modeNote}>Matched near your rating</span>
          </span>
          {mode === "ranked" ? (
            <Check
              className={styles.modeCheckIcon}
              aria-hidden="true"
              size={15}
              strokeWidth={2.4}
            />
          ) : null}
        </button>
      ) : null}
    </div>
  );
}
