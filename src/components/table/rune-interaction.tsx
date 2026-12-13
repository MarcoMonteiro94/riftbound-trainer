"use client";

import { createContext } from "react";
import type { RuneActivation } from "@/lib/sim/engine";

export type RuneAbility = RuneActivation["ability"];

/** What the viewer can do with their own runes (#115). */
export interface RuneInteraction {
  /** Whether `activateRune` with this ability is among the legal intents. */
  canActivate(runeId: string, ability: RuneAbility): boolean;
  /** Outside a play: activates the rune now (Energy by exhausting, Power by recycling). */
  activate(runeId: string, ability: RuneAbility): void;
  /** Choosing runes to pay for a play: the current picks; null otherwise. */
  picked: readonly RuneActivation[] | null;
  /** Adds or removes a pick (only while `picked` is not null). */
  toggle(runeId: string, ability: RuneAbility): void;
}

export const RuneContext = createContext<RuneInteraction | null>(null);
