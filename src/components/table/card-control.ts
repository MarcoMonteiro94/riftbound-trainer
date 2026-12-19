"use client";

import { createContext } from "react";

/**
 * #893: true when a control of the card's own action (play, move, pick, ability,
 * Equip) already wraps the `Card`. The card then stays a plain image inside that
 * button instead of becoming its own View button.
 */
export const CardControlContext = createContext(false);
