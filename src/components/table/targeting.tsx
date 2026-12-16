"use client";

/**
 * Target mode (§8): while a play asks for its targets, the table shows a
 * toast with Cancel, the legal targets get a cyan outline and the rest dims.
 * Once the target is chosen the arrow stays while its item is on the chain;
 * the top chain card's corner button toggles it.
 */

import { createContext, useContext } from "react";

export interface TargetMode {
  readonly decisionId: string;
  readonly sourceName: string;
  readonly eligible: ReadonlySet<string>;
  cancel(): void;
}

const TargetContext = createContext<TargetMode | null>(null);

export function useTargeting(): TargetMode | null {
  return useContext(TargetContext);
}

export const TargetProvider = TargetContext.Provider;
