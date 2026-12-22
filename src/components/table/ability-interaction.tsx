"use client";

/**
 * Activated abilities from the table (#617): a card with a legal `activateAbility` intent
 * shows a small pip (it never changes the layout) and, once selected, offers one button per
 * ability in its action popover, as Equip does. The table stays read-only: the pieces here
 * only show up inside an `AbilityContext`.
 */

import { createContext, useContext, type ReactNode } from "react";
import type { CardView } from "@/lib/sim/client";
import type { CostPart } from "./ability-label";
import { CardControlContext } from "./card-control";
import styles from "./ability.module.css";

export interface AbilityOption {
  /** Stable key of the intent: ability id, plus the cost choice when there is more than one. */
  readonly key: string;
  /** What a screen reader reads: "Activate: Empower (2 Energy, Fury)". */
  readonly label: string;
  /** The button's word: "Empower" or "Activate". */
  readonly short: string;
  /** The cost, as icons. */
  readonly parts: readonly CostPart[];
}

export interface AbilityInteraction {
  /** The legal activations of the card now, in the engine's order. */
  optionsOf(id: string): readonly AbilityOption[];
  activate(id: string, key: string): void;
  /** The card whose abilities are open in the action popover. */
  readonly selected: string | null;
  toggle(id: string): void;
}

export const AbilityContext = createContext<AbilityInteraction | null>(null);

/**
 * A card with legal activated abilities. A card that is already a button (a unit that can
 * move, Equipment that can be equipped) keeps it and only gains the pip: its popover lists the
 * abilities. Any other card (the Legend, an exhausted unit) becomes the toggle that opens them.
 */
export function AbilityCard({
  card,
  interactive = false,
  children,
}: {
  card: CardView;
  /** The card is already a button of its own. */
  interactive?: boolean;
  children: ReactNode;
}) {
  const ability = useContext(AbilityContext);
  const options = ability && !card.hidden ? ability.optionsOf(card.id) : [];
  if (!ability || options.length === 0) return children;
  const open = ability.selected === card.id;
  return (
    <div
      className={styles.abilityHost}
      data-testid="ability-card"
      data-equipped={card.equipped ? "true" : undefined}
      data-ability-open={open}
    >
      {interactive ? (
        children
      ) : (
        <CardControlContext.Provider value={true}>
          <button
            type="button"
            className={styles.abilityToggle}
            aria-label={`Abilities of ${card.label}`}
            aria-pressed={open}
            data-ability-card={card.id}
            onClick={() => ability.toggle(card.id)}
          >
            {children}
          </button>
        </CardControlContext.Provider>
      )}
      <span className={styles.abilityPip} aria-hidden="true" data-testid="ability-pip" />
    </div>
  );
}

const DOMAINS = new Set(["fury", "calm", "mind", "body", "chaos", "order"]);

/** The cost of an option as icons: an energy badge, domain dots, the exhaust glyph. */
export function AbilityCost({ parts }: { parts: readonly CostPart[] }) {
  if (parts.length === 0) return null;
  return (
    <span className={styles.costRow} aria-hidden="true">
      {parts.map((part, index) =>
        part.kind === "energy" ? (
          <span key={index} className={styles.costEnergy}>
            {part.amount}
          </span>
        ) : part.kind === "power" ? (
          <span
            key={index}
            className={styles.costPower}
            title={part.name}
            style={{
              background: DOMAINS.has(part.symbol)
                ? `var(--color-domain-${part.symbol})`
                : "conic-gradient(var(--color-domain-fury), var(--color-domain-calm), var(--color-domain-mind), var(--color-domain-body), var(--color-domain-chaos), var(--color-domain-order), var(--color-domain-fury))",
            }}
          />
        ) : part.kind === "exhaust" ? (
          <svg
            key={index}
            className={styles.costExhaust}
            viewBox="0 0 24 24"
            width="14"
            height="14"
          >
            <path
              d="M20 12a8 8 0 1 1-2.6-5.9M20 4v5h-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        ) : (
          <span key={index} className={styles.costText}>
            {part.text}
          </span>
        ),
      )}
    </span>
  );
}
