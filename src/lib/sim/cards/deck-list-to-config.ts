import type { CardDefinition, CardDefinitionMap, DeckConfig } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import type { CatalogCard } from "./catalog-schema";
import { deckListSchema, validateDeck, type DeckIssue, type DeckList } from "./deck-list";
import { TOKEN_DEFINITIONS } from "./tokens";
import { toCardDefinition } from "./to-card-definition";

export class DeckLegalityError extends Error {
  constructor(readonly issues: readonly DeckIssue[]) {
    super(issues.map(({ message }) => message).join(" "));
    this.name = "DeckLegalityError";
  }
}

export interface ConvertedDeck {
  readonly config: DeckConfig;
  readonly defs: CardDefinitionMap;
  /** Copies in the match setup, including all three Battlefield candidates. */
  readonly unscriptedCount: number;
}

export function deckListToConfig(list: DeckList, catalog: readonly CatalogCard[]): ConvertedDeck {
  const issues = validateDeck(deckListSchema.parse(list), catalog);
  if (issues.length > 0) throw new DeckLegalityError(issues);

  const byName = new Map(catalog.map((card) => [card.name, card]));
  const ids = new Map<string, string>();
  const defs: Record<string, CardDefinition> = { ...TOKEN_DEFINITIONS };
  let unscriptedCount = 0;
  const add = (name: string, copies = 1): string => {
    const scripted = Object.hasOwn(CARD_SCRIPTS, name);
    if (!scripted) unscriptedCount += copies;
    const existing = ids.get(name);
    if (existing !== undefined) return existing;

    const def = toCardDefinition(byName.get(name)!);
    defs[def.id] = scripted ? def : { ...def, keywords: undefined };
    ids.set(name, def.id);
    return def.id;
  };
  const config: DeckConfig = {
    legend: add(list.legend),
    champion: add(list.champion),
    mainDeck: list.mainDeck.flatMap(({ name, count }) =>
      Array<string>(count).fill(add(name, count)),
    ),
    runeDeck: list.runes.flatMap(({ name, count }) => Array<string>(count).fill(add(name, count))),
    battlefields: list.battlefields.map((name) => add(name)),
  };
  return { config, defs, unscriptedCount };
}
