import type { DeckFile } from "./driver";

/** Cheapest quiet helper unit per domain, to have a friendly unit on the board in meta E2E proofs. */
export const META_HELPERS: Readonly<Record<string, string>> = {
  calm: "Steel Paws",
  chaos: "Overzealous Fan",
  mind: "Forecaster",
  body: "Determined Sentry",
  fury: "Pouty Poro",
  order: "Daring Poro",
};

const TEMPLATE_BY_DOMAIN: Readonly<Record<string, string>> = {
  calm: "meta-azir",
  chaos: "meta-kennen",
  mind: "meta-nasus",
  body: "meta-sett",
  fury: "meta-reksai",
  order: "meta-azir",
};

export function metaTemplateName(domain: string): string {
  return TEMPLATE_BY_DOMAIN[domain] ?? "meta-azir";
}

/**
 * Fixed variant of an imported meta deck with 3 copies of the target card and (optionally) 3
 * copies of a quiet helper unit. The 39-card Main Deck size stays; no state is injected.
 */
export function withMetaCards(
  template: DeckFile,
  target: string,
  helper: string | undefined,
  options: {
    readonly battlefield?: boolean;
    readonly extra?: Readonly<Record<string, number>>;
  } = {},
): DeckFile {
  if (options.battlefield === true) {
    const others = template.battlefields.filter((name) => name !== target);
    return { ...template, battlefields: [target, ...others].slice(0, 3) };
  }
  const entries = template.mainDeck.map((entry) => ({ ...entry }));
  const desired = new Map<string, number>();
  desired.set(target, target === template.champion ? 2 : 3);
  if (helper !== undefined && helper !== target)
    desired.set(helper, helper === template.champion ? 2 : 3);
  for (const [name, count] of Object.entries(options.extra ?? {})) desired.set(name, count);
  const setCount = (name: string, count: number) => {
    const found = entries.find((entry) => entry.name === name);
    if (found !== undefined) found.count = count;
    else entries.push({ name, count });
  };
  for (const [name, count] of desired) setCount(name, count);
  const total = () => entries.reduce((sum, entry) => sum + entry.count, 0);
  const filler = () =>
    entries
      .filter((entry) => !desired.has(entry.name) && entry.name !== template.champion)
      .sort((a, b) => b.count - a.count);
  while (total() > 39) {
    const next = filler().find((entry) => entry.count > 0);
    if (next === undefined) throw new Error(`Cannot fit ${target} into ${template.legend}`);
    next.count -= 1;
  }
  while (total() < 39) {
    const next = filler().find((entry) => entry.count < 3);
    if (next === undefined) throw new Error(`Cannot fill ${target} in ${template.legend}`);
    next.count += 1;
  }
  return {
    ...template,
    mainDeck: entries.filter((entry) => entry.count > 0),
  };
}
