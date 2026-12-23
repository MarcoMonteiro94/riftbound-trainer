/**
 * `pnpm cards:import`: downloads the whole card catalog from RiftHunt and
 * writes `src/lib/sim/cards/data/catalog.json`.
 *
 * RiftHunt is the single source for every card and every set (core sets,
 * promos and tokens), with full-resolution images on images.rifthunt.com.
 * The script fetches `/bulk/cards` (supertype, original-case tags) and the
 * printings search (`/cards/search?q=lang:en&unique=prints`, sized images),
 * both from https://api.rifthunt.com. See `tools/rifthunt.ts` for the pure
 * mapping, legacy id/name compatibility and tests.
 *
 * This is the only code that reaches the network; the app and the tests read
 * the committed snapshot.
 */

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { format, resolveConfig } from "prettier";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { cardOverridesSchema, catalogSchema } from "@/lib/sim/cards/catalog-schema";
import {
  buildRiftHuntCatalog,
  rifthuntBulkSchema,
  rifthuntSearchPageSchema,
  type RiftHuntCard,
} from "./rifthunt";
import { formatUnmodelledWarning, unmodelledPathWarnings } from "./unmodelled-paths";

const API = "https://api.rifthunt.com";
const PAGE_LIMIT = 175;
const DATA_DIR = path.resolve(process.cwd(), "src/lib/sim/cards/data");
const USER_AGENT = "riftbound-trainer/1.0 (https://github.com/MarcoMonteiro94/riftbound-trainer)";

async function fetchJson(url: string) {
  const response = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (!response.ok) throw new Error(`GET ${url}: HTTP ${response.status}`);
  return response.json();
}

async function fetchAll() {
  const bulk = rifthuntBulkSchema.parse(await fetchJson(`${API}/bulk/cards`));
  const search: RiftHuntCard[] = [];
  let url: string | null =
    `${API}/cards/search?q=${encodeURIComponent("lang:en")}&unique=prints&limit=${PAGE_LIMIT}`;
  while (url !== null) {
    const page = rifthuntSearchPageSchema.parse(await fetchJson(url));
    search.push(...page.data);
    url = page.next_page === null ? null : `${API}${page.next_page}`;
  }
  if (search.length !== bulk.cards.length) {
    throw new Error(`expected ${bulk.cards.length} printings, got ${search.length}`);
  }
  return { bulk: bulk.cards, search };
}

async function main() {
  const file = path.join(DATA_DIR, "catalog.json");
  const knownNames = new Set<string>();
  try {
    const previous = catalogSchema.parse(JSON.parse(await readFile(file, "utf8")));
    for (const card of previous) knownNames.add(card.name);
  } catch {
    // First import: no previous catalog to compare against.
  }
  const overrides = cardOverridesSchema.parse(
    JSON.parse(await readFile(path.join(DATA_DIR, "overrides.json"), "utf8")),
  );
  const { bulk, search } = await fetchAll();
  const { cards, errors } = buildRiftHuntCatalog(bulk, search, overrides);
  for (const name of Object.keys(overrides.errata ?? {})) {
    if (!cards.some((card) => card.name === name)) errors.push(`errata: no card named ${name}`);
  }
  if (errors.length > 0) {
    console.error(`${errors.length} problem(s); catalog.json not written:\n`);
    for (const error of errors) console.error(`- ${error}`);
    process.exitCode = 1;
    return;
  }
  const options = (await resolveConfig(file)) ?? {};
  await writeFile(file, await format(JSON.stringify(cards), { ...options, filepath: file }));
  const sets = new Set<string>();
  const printIds = new Set<string>();
  for (const card of cards) {
    for (const print of card.prints) {
      sets.add(print.set);
      printIds.add(print.riftbound_id);
    }
  }
  const unverified = cards.filter((card) => !card.powerCostVerified);
  const asC = unverified.filter((card) => overrides.powerCost[card.name] === undefined);
  console.log(
    `${bulk.length} printings → ${cards.length} cards, ${printIds.size} print ids, ${sets.size} sets written to catalog.json`,
  );
  console.log(
    `${unverified.length} card(s) with several/no domains and Power; ${asC.length} read as [C] (check new ones against the card image)`,
  );
  const warnings = unmodelledPathWarnings(cards, knownNames, CARD_SCRIPTS);
  if (warnings.length > 0) {
    console.warn(
      `${warnings.length} warning(s) for new cards that may depend on unmodelled engine paths:\n`,
    );
    for (const warning of warnings) console.warn(`- ${formatUnmodelledWarning(warning)}`);
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
