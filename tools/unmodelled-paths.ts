/**
 * Importer guard for the unmodelled engine paths of #655. `pnpm cards:import`
 * runs it on the new catalog cards (names not in the previous catalog): a
 * warning names the card and the engine path it may depend on, so the script
 * and engine coverage are checked before the card reaches a match.
 *
 * The script check is exact (`findUnmodelledUses`). For a card with no script
 * yet, the printed rules text is scanned conservatively: a warning asks for a
 * review, it is not a verdict.
 */

import { findUnmodelledUses, type Domain, type UnmodelledPath } from "@/lib/sim/engine";
import type { CatalogCard } from "@/lib/sim/cards/catalog-schema";
import type { ScriptMap } from "@/lib/sim/scripts";

export interface UnmodelledWarning {
  readonly card: string;
  readonly path: UnmodelledPath | "any-player-378.2";
  readonly message: string;
}

const ANY_PLAYER_MESSAGE =
  "text may use an ability other players can activate (378.2); check anyPlayer and its tests";

function textWarnings(card: CatalogCard): UnmodelledWarning[] {
  const text = card.rulesText.join(" ");
  const warnings: UnmodelledWarning[] = [];
  if (card.domains.length > 1 && /\[Add\][^.]*:rb_rune_/i.test(text)) {
    warnings.push({
      card: card.name,
      path: "add-c-multi-domain",
      message:
        "multi-domain card adds Power; verify it is [A], not [C] from a multi-domain source (not modelled, 163.2.a.1)",
    });
  }
  if (/any player may|each player may use|even if they don't control/i.test(text)) {
    warnings.push({ card: card.name, path: "any-player-378.2", message: ANY_PLAYER_MESSAGE });
  }
  if (/(?:the next time|\bwhen\b[^.]*\bthis turn\b)[^.]*\b(?:may pay|pay)\b/i.test(text)) {
    warnings.push({
      card: card.name,
      path: "delayed-trigger-cost",
      message: "text may be a Delayed Trigger with a cost (not modelled, 391.2); review the script",
    });
  }
  if (/(?:until your next|the next time)[^.]*:\s/i.test(text)) {
    warnings.push({
      card: card.name,
      path: "delayed-activated",
      message: "text may be a Delayed Activated ability (not modelled, 391.1); review the script",
    });
  }
  return warnings;
}

/** Warnings for cards whose name is not in `knownNames` and may need an unmodelled path. */
export function unmodelledPathWarnings(
  cards: readonly CatalogCard[],
  knownNames: ReadonlySet<string>,
  scripts: ScriptMap,
): UnmodelledWarning[] {
  const warnings: UnmodelledWarning[] = [];
  for (const card of cards) {
    if (knownNames.has(card.name)) continue;
    const script = Object.hasOwn(scripts, card.name) ? scripts[card.name] : undefined;
    const seen = new Set<string>();
    if (script !== undefined) {
      const source = {
        domains: card.domains as readonly Domain[],
        abilities: script.abilities,
        ...(script.effect === undefined ? {} : { effect: script.effect }),
        ...(script.effectText === undefined ? {} : { effectText: script.effectText }),
        ...(script.keywords === undefined ? {} : { keywords: script.keywords }),
      };
      for (const use of findUnmodelledUses(source)) {
        seen.add(use.path);
        warnings.push({ card: card.name, path: use.path, message: use.message });
      }
    }
    for (const warning of textWarnings(card)) {
      if (seen.has(warning.path)) continue;
      seen.add(warning.path);
      warnings.push(warning);
    }
  }
  return warnings;
}

/** One line per warning for the importer output. */
export function formatUnmodelledWarning(warning: UnmodelledWarning): string {
  return `${warning.card}: ${warning.message} [${warning.path}]`;
}
