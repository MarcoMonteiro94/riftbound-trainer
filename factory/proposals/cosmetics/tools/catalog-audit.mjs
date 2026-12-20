#!/usr/bin/env node
// Catalog + rendering audit for issue #1015 (cosmetics craft study).
// Pure data audit: reads the versioned card catalog and the local art fixture
// folder, writes audit/catalog-stats.json. No production code is changed.
// Run: node factory/proposals/cosmetics/tools/catalog-audit.mjs

import { readFile, readdir, writeFile, mkdir } from "node:fs/promises";
import { format as prettierFormat } from "prettier";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const proposal = resolve(here, "..");
const repo = resolve(proposal, "..", "..", "..");
const catalogPath = join(repo, "src/lib/sim/cards/data/catalog.json");
const artDir = join(repo, "scripts/play/art");
const outDir = join(proposal, "audit");
await mkdir(outDir, { recursive: true });

const catalog = JSON.parse(await readFile(catalogPath, "utf8"));
const artFiles = await readdir(artDir);

const count = (items) => items.length;
const percent = (part, total) => `${((part / total) * 100).toFixed(1)}%`;

const printCounts = catalog.map((card) => card.prints.length);
const multiPrint = catalog.filter((card) => card.prints.length > 1);
const withAltFlag = catalog.filter((card) => card.prints.some((print) => print.alternateArt));
const multiNoAltFlag = catalog.filter(
  (card) => card.prints.length > 1 && !card.prints.some((print) => print.alternateArt),
);
const altPrintCount = catalog.reduce(
  (total, card) => total + card.prints.filter((print) => print.alternateArt).length,
  0,
);
const noImageUrl = catalog.filter((card) => card.imageUrl === null);
const leadAlt = catalog.filter((card) => card.prints[0].alternateArt === true);
const leadOvernumbered = catalog.filter((card) => card.prints[0].overnumbered === true);
const leadSignature = catalog.filter((card) => card.prints[0].signature === true);
const overnumberedCards = catalog.filter((card) => card.prints.some((print) => print.overnumbered));
const signatureCards = catalog.filter((card) => card.prints.some((print) => print.signature));
const noArtistAllPrints = catalog.filter((card) => card.prints.every((print) => !print.artist));
const sets = [...new Set(catalog.flatMap((card) => card.prints.map((print) => print.set)))].sort();
const printFields = Object.keys(catalog[0].prints[0]);

const sample = (name) => {
  const card = catalog.find((item) => item.name === name);
  if (!card) return null;
  return {
    name: card.name,
    imageUrl: card.imageUrl,
    printCount: card.prints.length,
    prints: card.prints.map((print) => ({
      riftbound_id: print.riftbound_id,
      set: print.set,
      alternateArt: print.alternateArt,
      overnumbered: print.overnumbered,
      signature: print.signature,
      rarity: print.rarity ?? null,
      artist: print.artist ?? null,
    })),
  };
};

const viBaseFile = artFiles.includes("large__front__ogn__036__vi-destructive.webp");
const viPromoFile = artFiles.includes("large__front__pr__036a__vi-destructive.webp");

const stats = {
  generatedBy: "factory/proposals/cosmetics/tools/catalog-audit.mjs",
  source: "src/lib/sim/cards/data/catalog.json",
  totalCards: count(catalog),
  cardsWithMultiplePrints: count(multiPrint),
  shareWithMultiplePrints: percent(count(multiPrint), count(catalog)),
  cardsWithAlternateArtFlag: count(withAltFlag),
  shareWithAlternateArtFlag: percent(count(withAltFlag), count(catalog)),
  cardsWithMultiplePrintsNoAltFlag: count(multiNoAltFlag),
  examplesWithMultiplePrintsNoAltFlag: multiNoAltFlag.slice(0, 6).map((card) => card.name),
  alternateArtPrintCount: altPrintCount,
  cardsWithOvernumberedPrint: count(overnumberedCards),
  cardsWithSignaturePrint: count(signatureCards),
  cardsWithoutImageUrl: count(noImageUrl),
  cardsWhereLeadPrintIsAlternateArt: count(leadAlt),
  cardsWhereLeadPrintIsOvernumbered: count(leadOvernumbered),
  cardsWhereLeadPrintIsSignature: count(leadSignature),
  cardsWithNoArtistOnAnyPrint: count(noArtistAllPrints),
  printRecordFields: printFields,
  hasPerPrintArtUrl: printFields.includes("imageUrl") || printFields.includes("artUrl"),
  maxPrintsOnOneCard: Math.max(...printCounts),
  sets,
  localArtFixtures: {
    directory: "scripts/play/art",
    files: count(artFiles),
    viDestructiveBaseFile: viBaseFile,
    viDestructivePromoFile: viPromoFile,
    note: "Mockup samples use the local official art already committed for real-play E2E; production comments/implementation must not copy these files into the app.",
  },
  samples: {
    viDestructive: sample("Vi - Destructive"),
    ahriAlluring: sample("Ahri - Alluring"),
    azirAscendant: sample("Azir - Ascendant"),
    travelingMerchant: sample("Traveling Merchant"),
  },
};

await writeFile(
  join(outDir, "catalog-stats.json"),
  await prettierFormat(JSON.stringify(stats, null, 2), { parser: "json" }),
  "utf8",
);
console.log(JSON.stringify(stats, null, 2));
