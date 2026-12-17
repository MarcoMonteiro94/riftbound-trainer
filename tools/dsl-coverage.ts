/** Generates the DSL coverage report from the committed catalog and script modules. */

import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { format, resolveConfig } from "prettier";
import { getCardCatalog } from "@/lib/sim/cards/catalog";
import { PRINTED_KEYWORDS } from "@/lib/sim/cards/catalog-schema";
import {
  CARD_TYPES,
  findUnmodelledUses,
  hasAnyPlayerAbility,
  KEYWORD_IDS,
  KEYWORDS,
  STEP_HANDLERS,
  UNMODELLED_PATH_LABELS,
  type UnmodelledPath,
  type UnmodelledScriptSource,
} from "@/lib/sim/engine";
import type { CatalogCard } from "@/lib/sim/cards/catalog-schema";
import { buildScriptMap, type CardScript } from "@/lib/sim/scripts";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";

const OUTPUT = fileURLToPath(new URL("../docs/dsl-coverage.md", import.meta.url));

function registered(name: string): boolean {
  const id = PRINTED_KEYWORDS[name];
  return id !== undefined && KEYWORD_IDS.includes(id) && Object.hasOwn(KEYWORDS, id);
}

function table(headers: readonly string[], rows: readonly (readonly (string | number)[])[]) {
  const row = (cells: readonly (string | number)[]) =>
    `| ${cells.map((cell) => String(cell).replaceAll("|", "\\|")).join(" | ")} |`;
  return [row(headers), row(headers.map(() => "---")), ...rows.map(row)].join("\n");
}

export function renderDslCoverage(scripts: readonly CardScript[] = CARD_SCRIPT_MODULES): string {
  const cards = getCardCatalog();
  const byName = Map.groupBy(scripts, (script) => script.name);
  const scriptByName = new Map(scripts.map((script) => [script.name, script]));
  const sourceOf = (card: CatalogCard): UnmodelledScriptSource => {
    const script = scriptByName.get(card.name);
    return {
      domains: card.domains,
      ...(script === undefined ? {} : { abilities: script.abilities }),
      ...(script?.effect === undefined ? {} : { effect: script.effect }),
      ...(script?.effectText === undefined ? {} : { effectText: script.effectText }),
      ...(script?.keywords === undefined ? {} : { keywords: script.keywords }),
    };
  };
  const affectedBy = (path: UnmodelledPath) =>
    cards
      .filter((card) => findUnmodelledUses(sourceOf(card)).some((use) => use.path === path))
      .map((card) => card.name);
  const anyPlayerCards = cards
    .filter((card) => hasAnyPlayerAbility(sourceOf(card)))
    .map((card) => card.name);
  const validation = new Map<string, string>();
  for (const [name, candidates] of byName) {
    try {
      buildScriptMap(candidates);
      validation.set(name, "Pass");
    } catch {
      validation.set(name, "Fail");
    }
  }
  const rows = cards.map((card) => ({
    card,
    names: new Set(card.printedKeywords.map(({ name }) => name)),
    status: validation.get(card.name),
  }));
  const keywordRows = Object.entries(PRINTED_KEYWORDS).map(([name, id]) => [
    name,
    id,
    registered(name) ? "Yes" : "No",
    rows.filter((row) => row.names.has(name)).length,
  ]);
  const typeRows = CARD_TYPES.map((type) => {
    const matching = rows.filter(({ card }) => card.type === type);
    return [
      type,
      matching.length,
      matching.filter(({ status }) => status !== undefined).length,
      matching.filter(({ status }) => status === "Pass").length,
    ];
  });
  const cardRows = rows.map(({ card, status }) => {
    const keywords = (supported: boolean) =>
      card.printedKeywords
        .filter(({ name }) => registered(name) === supported)
        .map(({ name, value }) => (value === undefined ? name : `${name} ${value}`))
        .join(", ") || "—";
    return [
      card.name,
      card.type,
      keywords(true),
      keywords(false),
      status ? "Yes" : "No",
      status ?? "—",
    ];
  });
  const list = (names: readonly string[]) => (names.length === 0 ? "None" : names.join(", "));
  const pathRows: (readonly string[])[] = [
    [
      "add-c-multi-domain",
      UNMODELLED_PATH_LABELS["add-c-multi-domain"],
      "Refused explicitly: `legalIntents` omits the ability, `applyIntent` rejects it, `toCardDefinition` rejects the card and the Add step throws; never resolved wrong",
      list(affectedBy("add-c-multi-domain")),
      "tests/unit/engine/issue-655.test.ts, tests/unit/cards/issue-655.test.ts",
    ],
    [
      "any-player-378.2",
      "Abilities other players may activate (378.2)",
      "Modelled: `anyPlayer` activated abilities, including Add abilities through `activateAbility`, `activateRune` and `payWith`; `legalIntents` offers them to every seat",
      list(anyPlayerCards),
      "tests/unit/engine/issue-655.test.ts",
    ],
    [
      "delayed-activated",
      UNMODELLED_PATH_LABELS["delayed-activated"],
      "Refused explicitly: `buildScriptMap`/`delayedAbilitySchema` rejects the script with a clear message and `createDelayed` throws; never silently dropped",
      list(affectedBy("delayed-activated")),
      "tests/unit/scripts/issue-655.test.ts, tests/unit/engine/issue-655.test.ts",
    ],
    [
      "delayed-trigger-cost",
      UNMODELLED_PATH_LABELS["delayed-trigger-cost"],
      "Refused explicitly: `buildScriptMap`/`delayedAbilitySchema` rejects the script with a clear message and `createDelayed` throws; never silently ignored",
      list(affectedBy("delayed-trigger-cost")),
      "tests/unit/scripts/issue-655.test.ts, tests/unit/engine/issue-655.test.ts",
    ],
  ];
  return [
    "# DSL coverage",
    "Generated by `pnpm cards:coverage` from the committed catalog. Keyword support means registration in the DSL AST and engine registry. Script validation means the card's modules pass `buildScriptMap`.",
    "Printed keywords use the Core Rules glossary (805–832) and the catalog's parsed keyword field. Bracketed actions such as `[Add]`, `[Buff]`, and `[Stun]`, and reminder text (135.2.d.3), are excluded. Keyword totals count cards, each once per keyword.",
    "## Keywords",
    table(["Keyword", "Keyword ID", "Registered", "Cards"], keywordRows),
    "## Card types",
    table(["Type", "Cards", "Scripts present", "Scripts valid"], typeRows),
    "## Unmodelled engine paths",
    "Documented gaps that no catalog card reaches today (#655). Refused paths fail with a clear message (or are omitted from `legalIntents`); `pnpm cards:import` warns when a new card may depend on one. `pnpm cards:coverage` keeps this table in sync with the scripts.",
    table(["Path", "Rule", "Status", "Catalog cards", "Tests"], pathRows),
    "## Registered steps",
    Object.keys(STEP_HANDLERS)
      .sort()
      .map((step) => `- \`${step}\``)
      .join("\n"),
    "## Cards",
    table(
      ["Card", "Type", "Supported keywords", "Unsupported keywords", "Script", "Validation"],
      cardRows,
    ),
  ].join("\n\n");
}

export async function writeDslCoverage(file = OUTPUT): Promise<void> {
  const options = await resolveConfig(OUTPUT);
  await writeFile(file, await format(renderDslCoverage(), { ...options, filepath: OUTPUT }));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeDslCoverage().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
