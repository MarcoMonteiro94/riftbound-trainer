"use client";

/** Escolha de modo (Casual/Ranked) com tiles acessíveis, compartilhada pelo hub. */

import { Check, Trophy, Users } from "lucide-react";
import styles from "./online.module.css";

export type MatchMode = "casual" | "ranked";

/**
 * Estado de conta que o hub conhece. Hoje o app só tem guest (auth/contas
 * dependem da #1003); o formato deixa o estado logado pronto sem inventar login
 * nem rating: `rating` fica ausente até o backend ranqueado existir.
 */
export type OnlineAccount =
  | { readonly kind: "guest" }
  | { readonly kind: "signed-in"; readonly name: string; readonly rating?: number };

export const GUEST_ACCOUNT: OnlineAccount = { kind: "guest" };

export interface MatchModeChoiceProps {
  readonly mode: MatchMode;
  readonly account: OnlineAccount;
  readonly rankedLocked?: boolean;
  readonly disabled?: boolean;
  readonly onChange: (mode: MatchMode) => void;
}

export function MatchModeChoice({
  mode,
  account,
  rankedLocked = false,
  disabled = false,
  onChange,
}: MatchModeChoiceProps) {
  const guest = account.kind === "guest";
  const rankedSub =
    !guest && account.kind === "signed-in" && account.rating !== undefined
      ? `Play for rating · ${account.rating}`
      : "Play for rating";
  return (
    <div className={styles.modes} role="radiogroup" aria-label="Match mode">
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
          <span className={styles.modeNote}>No account needed</span>
        </span>
        {mode === "casual" ? (
          <Check className={styles.modeCheckIcon} aria-hidden="true" size={15} strokeWidth={2.4} />
        ) : null}
      </button>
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
          <span className={styles.modeNote}>
            {guest ? "Needs an account" : "Matched near your rating"}
          </span>
        </span>
        {mode === "ranked" ? (
          <Check className={styles.modeCheckIcon} aria-hidden="true" size={15} strokeWidth={2.4} />
        ) : null}
      </button>
    </div>
  );
}
