/**
 * The official errata of a card (#1405), for the card page. The data lives in
 * `data/overrides.json` (`errata`), the one place for the corrected text; the
 * import writes that text into the catalog, so the rules shown anywhere are
 * already the current ones.
 */

import overridesJson from "./data/overrides.json";

export interface CardErrata {
  /** ISO date of the official document. */
  readonly date: string;
  /** The official page. */
  readonly source: string;
}

const ERRATA: Readonly<Record<string, CardErrata & { readonly rulesText: readonly string[] }>> =
  overridesJson.errata;

export function cardErrata(name: string): CardErrata | null {
  if (!Object.hasOwn(ERRATA, name)) return null;
  const { date, source } = ERRATA[name]!;
  return { date, source };
}
