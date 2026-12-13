"use client";

/**
 * O host de decisões (#118): lê `usePendingDecision()` e, para o assento que
 * decide, mostra o painel do kind (`decisionPanels[kind]`); um kind sem
 * painel cai no `FallbackPanel`, que lista os `decide` legais, então qualquer
 * kind novo continua respondível. O outro assento vê só que está aguardando.
 * Os painéis montam a resposta, mas quem diz se ela vale é o engine
 * (`MatchController.check`): o confirmar só habilita quando ele aceita.
 */

import { useState, type ComponentType } from "react";
import {
  ASSIGN_COMBAT_DAMAGE,
  type CardDefinitionMap,
  type DecisionValue,
  type PendingDecision,
  type Seat,
} from "@/lib/sim/engine";
import {
  decideIntentFor,
  decisionOffers,
  describeAnswer,
  modeBounds,
  modeInstruction,
  modeProblem,
  numberBounds,
  numberProblem,
  yesNoQuestion,
} from "@/lib/sim/client";
import {
  useDispatch,
  useLegalIntents,
  useMatchController,
  usePendingDecision,
  useView,
} from "@/lib/sim/client/react";
import { CombatDamagePanel } from "./CombatDamagePanel";
import styles from "./decision.module.css";

export interface DecisionPanelProps {
  /** The seat that decides: the one the screen plays. */
  readonly seat: Seat;
  /** The pending decision as `seat` sees it (options included). */
  readonly decision: PendingDecision;
  readonly defs: CardDefinitionMap;
}

export type DecisionPanel = ComponentType<DecisionPanelProps>;

export interface DecisionHostProps {
  /** The seat the screen plays now ("you" in the texts, as in the hot-seat). */
  readonly seat: Seat;
  readonly defs: CardDefinitionMap;
  /** The panel of each kind; defaults to `decisionPanels`. */
  readonly panels?: Readonly<Record<string, DecisionPanel>>;
}

/** What the other seat waits for, per kind; "decide" otherwise. */
const WAITING_FOR: Readonly<Record<string, string>> = {
  [ASSIGN_COMBAT_DAMAGE]: "assign combat damage",
};

export function DecisionHost({ seat, defs, panels = decisionPanels }: DecisionHostProps) {
  const decision = usePendingDecision(seat);
  if (decision === null) {
    return <p className={styles.muted}>No decision pending.</p>;
  }
  if (decision.seat !== seat) {
    return (
      <p className={styles.muted} role="status" data-testid="decision-waiting">
        Waiting for the Opponent to {WAITING_FOR[decision.kind] ?? "decide"}.
      </p>
    );
  }
  const Panel = Object.hasOwn(panels, decision.kind) ? panels[decision.kind]! : FallbackPanel;
  // A key per decision: a new one never inherits the draft of the last.
  return <Panel key={decision.id} seat={seat} decision={decision} defs={defs} />;
}

/** Sends the `decide` for an answer; keeps the engine's rejection to show it. */
function useDecide(seat: Seat, decision: PendingDecision) {
  const controller = useMatchController();
  const intents = useLegalIntents(seat);
  const dispatch = useDispatch();
  const [error, setError] = useState<string | null>(null);
  const intentFor = (answer: DecisionValue) => decideIntentFor(intents, seat, decision.id, answer);
  return {
    error,
    /** Would the engine take this answer now? */
    accepts: (answer: DecisionValue) => controller.check(intentFor(answer)).ok,
    send: (answer: DecisionValue) => {
      const result = dispatch(intentFor(answer));
      setError(result.ok ? null : `Couldn't decide: ${result.error.message}`);
    },
  };
}

function ErrorLine({ error }: { error: string | null }) {
  return error ? (
    <p role="alert" className={styles.problem}>
      {error}
    </p>
  ) : null;
}

/** "You may …": Yes (it may pay a cost) or No. */
export function YesNoPanel({ seat, decision }: DecisionPanelProps) {
  const { accepts, send, error } = useDecide(seat, decision);
  const canYes = accepts(true);
  return (
    <div className={styles.panel} role="group" aria-label="Yes or no">
      <p className={styles.lead}>{yesNoQuestion(decision)}</p>
      {canYes ? null : <p className={styles.muted}>You can&apos;t do it now.</p>}
      <div className={styles.actions}>
        <button
          type="button"
          className={styles.primary}
          disabled={!canYes}
          onClick={() => send(true)}
        >
          Yes
        </button>
        <button type="button" className={styles.secondary} onClick={() => send(false)}>
          No
        </button>
      </div>
      <ErrorLine error={error} />
    </div>
  );
}

/** "Choose one —" (or n, or up to n): the modes as toggles, or counters when a mode may repeat. */
export function ChooseModePanel({ seat, decision }: DecisionPanelProps) {
  const { accepts, send, error } = useDecide(seat, decision);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const bounds = modeBounds(decision);
  const modes = decision.options.filter((option): option is string => typeof option === "string");
  const answer = modes.flatMap((mode) => Array<string>(counts[mode] ?? 0).fill(mode));
  const problem = modeProblem(answer.length, bounds);
  const ready = problem === null && accepts(answer);
  const label = (index: number) => `Mode ${index + 1}`;
  const set = (mode: string, value: number) => setCounts({ ...counts, [mode]: Math.max(0, value) });
  return (
    <form
      className={styles.panel}
      aria-label="Choose modes"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) send(answer);
      }}
    >
      <p className={styles.lead}>{modeInstruction(bounds)}</p>
      <ul className={styles.options}>
        {modes.map((mode, index) =>
          bounds.repeat ? (
            <li key={mode} className={styles.row}>
              <span className={styles.name}>{label(index)}</span>
              <Stepper
                name={label(index)}
                value={counts[mode] ?? 0}
                min={0}
                max={bounds.max}
                onChange={(value) => set(mode, value ?? 0)}
              />
            </li>
          ) : (
            <li key={mode}>
              <button
                type="button"
                className={styles.toggle}
                aria-pressed={(counts[mode] ?? 0) > 0}
                onClick={() => set(mode, (counts[mode] ?? 0) > 0 ? 0 : 1)}
              >
                {label(index)}
              </button>
            </li>
          ),
        )}
      </ul>
      <p className={styles.muted} role="status">
        {problem === null ? "Ready to confirm." : `${answer.length} chosen.`}
      </p>
      <button type="submit" className={styles.primary} disabled={!ready}>
        Confirm
      </button>
      <ErrorLine error={error} />
    </form>
  );
}

/** A whole number in a range ("pay any amount"). */
export function ChooseNumberPanel({ seat, decision }: DecisionPanelProps) {
  const { accepts, send, error } = useDecide(seat, decision);
  const bounds = numberBounds(decision);
  const [value, setValue] = useState<number | null>(bounds.min);
  const problem = numberProblem(value, bounds);
  const ready = problem === null && value !== null && accepts(value);
  return (
    <form
      className={styles.panel}
      aria-label="Choose a number"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) send(value);
      }}
    >
      <p className={styles.lead}>
        Choose a number from {bounds.min} to {bounds.max}.
      </p>
      <div className={styles.row}>
        <span className={styles.name}>Amount</span>
        <Stepper
          name="Amount"
          value={value}
          min={bounds.min}
          max={bounds.max}
          onChange={setValue}
        />
      </div>
      <p
        className={problem === null ? styles.muted : styles.problem}
        role="status"
        data-testid="number-problem"
      >
        {problem ?? "Ready to confirm."}
      </p>
      <button type="submit" className={styles.primary} disabled={!ready}>
        Confirm
      </button>
      <ErrorLine error={error} />
    </form>
  );
}

/** − / number / + at 44px; typing may leave the range (the panel says so). */
function Stepper({
  name,
  value,
  min,
  max,
  onChange,
}: {
  name: string;
  value: number | null;
  min: number;
  max: number;
  onChange: (value: number | null) => void;
}) {
  const current = value ?? min;
  return (
    <div className={styles.stepper}>
      <button
        type="button"
        aria-label={`Less: ${name}`}
        disabled={current <= min}
        onClick={() => onChange(Math.max(min, Math.min(max, current - 1)))}
      >
        −
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={value ?? ""}
        aria-label={name}
        onChange={(event) => {
          const parsed = Number(event.target.value);
          onChange(event.target.value === "" || Number.isNaN(parsed) ? null : parsed);
        }}
      />
      <button
        type="button"
        aria-label={`More: ${name}`}
        disabled={current >= max}
        onClick={() => onChange(Math.min(max, Math.max(min, current + 1)))}
      >
        +
      </button>
    </div>
  );
}

/** Any kind without its own panel: one button per legal answer the engine offers. */
export function FallbackPanel({ seat, decision, defs }: DecisionPanelProps) {
  const { send, error } = useDecide(seat, decision);
  const view = useView(seat);
  const offers = decisionOffers(useLegalIntents(seat), decision.id);
  const nameOf = (id: string) => {
    const card = view.cards[id as keyof typeof view.cards];
    return card ? (defs[card.defId]?.name ?? null) : null;
  };
  return (
    <div className={styles.panel} role="group" aria-label="Choose an option">
      <p className={styles.lead}>Choose an option.</p>
      {offers.length === 0 ? (
        <p className={styles.muted}>No option can be chosen now.</p>
      ) : (
        <ul className={styles.options}>
          {offers.map((offer) => {
            const text = describeAnswer(offer.answer as DecisionValue, nameOf);
            return (
              <li key={JSON.stringify(offer.answer)}>
                <button
                  type="button"
                  className={styles.secondary}
                  onClick={() => send(offer.answer as DecisionValue)}
                >
                  {text}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <ErrorLine error={error} />
    </div>
  );
}

function CombatDamageDecision({ seat, defs }: DecisionPanelProps) {
  return <CombatDamagePanel seat={seat} defs={defs} />;
}

/** The panel of each decision kind; the rest fall back to the list of legal answers. */
export const decisionPanels: Readonly<Record<string, DecisionPanel>> = Object.freeze({
  yesNo: YesNoPanel,
  chooseMode: ChooseModePanel,
  chooseNumber: ChooseNumberPanel,
  [ASSIGN_COMBAT_DAMAGE]: CombatDamageDecision,
});
