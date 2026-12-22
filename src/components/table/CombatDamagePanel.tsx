"use client";

/**
 * Atribuição de dano de combate (#120, 467.2.c): quando o engine pede
 * `assignCombatDamage` ao assento que a tela joga, lista as unidades do lado
 * oposto com o dano que falta para lethal e um contador por unidade. O
 * confirmar só habilita quando o validador puro do engine
 * (`isLegalAssignment`, via `assignmentProblem`) aceita, e a mensagem dele fica
 * visível ao lado. O outro assento vê só que está aguardando.
 */

import { useId, useState } from "react";
import type { CardDefinitionMap, Seat } from "@/lib/sim/engine";
import {
  assignmentProblem,
  combatAssignmentOf,
  showdownSummary,
  suggestedAssignment,
} from "@/lib/sim/client";
import { useDispatch, usePendingDecision, useView } from "@/lib/sim/client/react";
import styles from "./combat-damage-panel.module.css";
import { ShortcutKey } from "./ShortcutKey";
import { shortcutAriaKeys } from "./shortcuts";
import { useOpponentName } from "./opponent-name";

export interface CombatDamagePanelProps {
  /** O assento que a tela joga agora. */
  readonly seat: Seat;
  readonly defs: CardDefinitionMap;
}

/** The Decision section's body while a Combat Damage assignment is pending; null otherwise. */
export function CombatDamagePanel({ seat, defs }: CombatDamagePanelProps) {
  const view = useView(seat);
  const decision = usePendingDecision(seat);
  const dispatch = useDispatch();
  const [draft, setDraft] = useState<{ id: string; amounts: Record<string, number> } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const problemId = useId();
  const opponentName = useOpponentName();

  if (decision === null || decision.kind !== "assignCombatDamage") return null;
  const pending = combatAssignmentOf(decision);
  if (pending === null || pending.seat !== seat) {
    const who = decision.seat === seat ? "You" : opponentName;
    return (
      <p className={styles.muted} role="status">
        Waiting for {who} to assign combat damage.
      </p>
    );
  }

  const amounts = draft?.id === pending.decisionId ? draft.amounts : {};
  const set = (id: string, update: number | ((current: number) => number)) => {
    setError(null);
    // Functional updates keep rapid clicks from collapsing onto the same
    // rendered value (the buttons read the amount from the last render).
    setDraft((previous) => {
      const currentAmounts = previous?.id === pending.decisionId ? previous.amounts : {};
      const current = currentAmounts[id] ?? 0;
      const value = typeof update === "function" ? update(current) : update;
      return {
        id: pending.decisionId,
        amounts: { ...currentAmounts, [id]: Math.max(0, value) },
      };
    });
  };
  const assigned = pending.targets.reduce((sum, t) => sum + (amounts[t.id] ?? 0), 0);
  const problem = assignmentProblem(pending.total, pending.targets, amounts);
  const where = showdownSummary(view, defs, seat)?.battlefieldName ?? "the battlefield";
  const baseName = (id: string) => {
    const card = view.cards[id as keyof typeof view.cards];
    return (card && defs[card.defId]?.name) ?? "Unknown unit";
  };
  // Unidades com o mesmo nome ganham "#1", "#2" na ordem do battlefield.
  const names = pending.targets.map((t) => baseName(t.id));
  const nameOf = (id: string) => {
    const index = pending.targets.findIndex((t) => t.id === id);
    const name = names[index]!;
    if (names.filter((other) => other === name).length < 2) return name;
    return `${name} #${names.slice(0, index + 1).filter((other) => other === name).length}`;
  };
  // Somar menos (ou mais) que o total é progresso, não erro de regra.
  const stillCounting = problem !== null && assigned !== pending.total;

  return (
    <form
      className={styles.panel}
      aria-label="Assign combat damage"
      // #683: from three targets the phone sheet packs them in a grid, so every
      // target and Confirm damage fit without a scroll inside the sheet.
      data-compact={pending.targets.length >= 3 ? "" : undefined}
      onSubmit={(event) => {
        event.preventDefault();
        if (problem !== null) return;
        // Só as unidades com dano: as omitidas recebem 0.
        const answer = Object.fromEntries(
          pending.targets.flatMap((t) =>
            (amounts[t.id] ?? 0) > 0 ? [[t.id, amounts[t.id]!]] : [],
          ),
        );
        const result = dispatch({
          type: "decide",
          seat,
          decisionId: pending.decisionId,
          answer,
        });
        setError(result.ok ? null : `Couldn't assign damage: ${result.error.message}`);
      }}
    >
      <p className={styles.lead}>
        Assign <strong>{pending.total}</strong> damage among the enemy units at {where}.
      </p>
      <ul className={styles.targets}>
        {pending.targets.map((target) => {
          const name = nameOf(target.id);
          const amount = amounts[target.id] ?? 0;
          const inputId = `${problemId}-${target.id}`;
          return (
            <li key={target.id} className={styles.target}>
              <label htmlFor={inputId} className={styles.name}>
                <span className={styles.targetName} data-target-name="">
                  {name}
                </span>
                <span className={styles.lethal}>
                  {target.lethalRemaining === null
                    ? "Can't be dealt damage"
                    : `Lethal ${target.lethalRemaining}`}
                </span>
              </label>
              <div className={styles.stepper}>
                <button
                  type="button"
                  aria-label={`Less damage to ${name}`}
                  disabled={amount === 0}
                  onClick={() => set(target.id, (current) => current - 1)}
                >
                  −
                </button>
                <input
                  id={inputId}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={pending.total}
                  value={amount}
                  aria-label={`Damage to ${name}`}
                  onChange={(event) => {
                    const value = Number.parseInt(event.target.value, 10);
                    set(target.id, Number.isNaN(value) ? 0 : value);
                  }}
                />
                <button
                  type="button"
                  aria-label={`More damage to ${name}`}
                  onClick={() => set(target.id, (current) => current + 1)}
                >
                  +
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      <div
        className={styles.footer}
        data-damage-footer=""
        data-decision-footer=""
        data-testid="decision-footer"
      >
        <div className={styles.status}>
          <p className={styles.total} data-testid="damage-assigned">
            Assigned {assigned} of {pending.total}
          </p>
          <p
            id={problemId}
            className={problem === null || stillCounting ? styles.ok : styles.problem}
            role="status"
            data-testid="damage-problem"
          >
            {problem ?? "Ready to confirm."}
          </p>
        </div>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.auto}
            data-testid="auto-assign"
            onClick={() => {
              setError(null);
              setDraft({
                id: pending.decisionId,
                amounts: suggestedAssignment(pending.total, pending.targets),
              });
            }}
          >
            Auto-assign
          </button>
          <button
            type="submit"
            className={styles.confirm}
            data-cued="true"
            data-shortcut="confirm"
            aria-keyshortcuts={shortcutAriaKeys("confirm")}
            disabled={problem !== null}
            aria-describedby={problemId}
          >
            Confirm damage
            <ShortcutKey shortcut="confirm" />
          </button>
        </div>
      </div>
      {error ? (
        <p role="alert" className={styles.problem}>
          {error}
        </p>
      ) : null}
    </form>
  );
}
