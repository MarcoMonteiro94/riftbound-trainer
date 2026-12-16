/**
 * `pnpm cards:import:radiance`: secondary importer of the RADIANCE (RAD) set
 * from the public Piltover Archive API (no login), merging the cards into
 * `src/lib/sim/cards/data/catalog.json`. The Riftcodex stays the primary
 * source (`pnpm cards:import`); run this only while Riftcodex has no RAD set.
 *
 * Existing cards are never rewritten: a RAD reprint only gets its RAD
 * printings appended to the existing entry, every other card stays byte-for-
 * byte the same, and the RAD ids follow the Riftcodex `set-number-total`
 * pattern (see `tools/piltover-archive.ts`) so `pnpm cards:import` can replace
 * the RAD data cleanly once Riftcodex publishes it.
 */

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { format, resolveConfig } from "prettier";
import { catalogSchema } from "@/lib/sim/cards/catalog-schema";
import {
  buildRadianceCatalog,
  mergeRadianceCatalog,
  piltoverArchivePageSchema,
  type PiltoverArchiveItem,
} from "./piltover-archive";

const API = "https://piltoverarchive.com/api/external/v1/cards";
const PAGE_SIZE = 100;
const DATA_DIR = path.resolve(process.cwd(), "src/lib/sim/cards/data");

async function fetchPage(page: number) {
  const url = new URL(API);
  url.searchParams.set("q", "s:RAD");
  url.searchParams.set("limit", String(PAGE_SIZE));
  url.searchParams.set("page", String(page));
  const response = await fetch(url, { headers: { "Content-Type": "application/json" } });
  if (!response.ok) throw new Error(`GET /v1/cards page ${page}: HTTP ${response.status}`);
  return piltoverArchivePageSchema.parse(await response.json());
}

async function fetchAll(): Promise<PiltoverArchiveItem[]> {
  const first = await fetchPage(1);
  const items = [...first.data];
  for (let page = 2; page <= first.pagination.totalPages; page += 1) {
    items.push(...(await fetchPage(page)).data);
  }
  if (items.length !== first.pagination.total) {
    throw new Error(`expected ${first.pagination.total} RAD printings, got ${items.length}`);
  }
  return items;
}

async function main() {
  const file = path.join(DATA_DIR, "catalog.json");
  const existing = catalogSchema.parse(JSON.parse(await readFile(file, "utf8")));
  const items = await fetchAll();
  const { cards, errors, skippedPromos } = buildRadianceCatalog(items);
  if (errors.length > 0) {
    console.error(`${errors.length} problem(s); catalog.json not written:\n`);
    for (const error of errors) console.error(`- ${error}`);
    process.exitCode = 1;
    return;
  }
  const before = new Set(existing.map((card) => card.name));
  const merged = mergeRadianceCatalog(existing, cards);
  const newCards = cards.filter((card) => !before.has(card.name));
  const reprints = cards.filter((card) => before.has(card.name));
  const options = (await resolveConfig(file)) ?? {};
  await writeFile(file, await format(JSON.stringify(merged), { ...options, filepath: file }));
  console.log(
    `${items.length} RAD printings (${skippedPromos} promo skipped) → ${cards.length} cards: ${newCards.length} new, ${reprints.length} reprints merged; catalog has ${merged.length} cards`,
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
