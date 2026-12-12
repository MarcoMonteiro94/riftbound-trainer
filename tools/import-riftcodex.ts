/**
 * `pnpm cards:import`: downloads every card from the Riftcodex and writes
 * `src/lib/sim/cards/data/catalog.json` (one entry per canonical name, sorted
 * by name). Exits non-zero without writing when printings disagree and
 * `data/overrides.json` does not say which one to follow.
 *
 * This is the only code that reaches the network; the app and the tests read
 * the committed snapshot.
 */

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { format, resolveConfig } from "prettier";
import { cardOverridesSchema } from "@/lib/sim/cards/catalog-schema";
import { buildCatalog, riftcodexPageSchema, type RiftcodexCard } from "./riftcodex";

const API = "https://api.riftcodex.com";
const PAGE_SIZE = 100;
const DATA_DIR = path.resolve(process.cwd(), "src/lib/sim/cards/data");

async function fetchPage(page: number) {
  const response = await fetch(`${API}/cards?size=${PAGE_SIZE}&page=${page}`);
  if (!response.ok) throw new Error(`GET /cards page ${page}: HTTP ${response.status}`);
  return riftcodexPageSchema.parse(await response.json());
}

async function fetchAll(): Promise<RiftcodexCard[]> {
  const first = await fetchPage(1);
  const items = [...first.items];
  for (let page = 2; page <= first.pages; page += 1) {
    items.push(...(await fetchPage(page)).items);
  }
  if (items.length !== first.total) {
    throw new Error(`expected ${first.total} printings, got ${items.length}`);
  }
  return items;
}

async function main() {
  const overrides = cardOverridesSchema.parse(
    JSON.parse(await readFile(path.join(DATA_DIR, "overrides.json"), "utf8")),
  );
  const items = await fetchAll();
  const { cards, errors } = buildCatalog(items, overrides);
  if (errors.length > 0) {
    console.error(`${errors.length} problem(s); catalog.json not written:\n`);
    for (const error of errors) console.error(`- ${error}`);
    process.exitCode = 1;
    return;
  }
  const file = path.join(DATA_DIR, "catalog.json");
  const options = (await resolveConfig(file)) ?? {};
  await writeFile(file, await format(JSON.stringify(cards), { ...options, filepath: file }));
  const unverified = cards.filter((card) => !card.powerCostVerified);
  const asC = unverified.filter((card) => overrides.powerCost[card.name] === undefined);
  console.log(`${items.length} printings → ${cards.length} cards written to catalog.json`);
  console.log(
    `${unverified.length} card(s) with several domains and Power; ${asC.length} read as [C] (check new ones against the card image)`,
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
