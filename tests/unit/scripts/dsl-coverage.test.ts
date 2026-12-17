import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { getCardCatalog } from "@/lib/sim/cards/catalog";
import { KEYWORD_IDS, KEYWORDS } from "@/lib/sim/engine";
import { PRINTED_KEYWORDS } from "@/lib/sim/cards/catalog-schema";
import { writeDslCoverage } from "../../../tools/dsl-coverage";

it("registers every printed keyword in the catalog", () => {
  const missing = getCardCatalog().flatMap((card) =>
    card.printedKeywords.flatMap(({ name }) => {
      const id = PRINTED_KEYWORDS[name];
      return id && KEYWORD_IDS.includes(id) && Object.hasOwn(KEYWORDS, id)
        ? []
        : [`${card.name}: ${name}`];
    }),
  );
  expect(missing).toEqual([]);
});

it("writes card, keyword, type and step coverage to Markdown", async () => {
  const dir = await mkdtemp(join(tmpdir(), "dsl-coverage-"));
  try {
    const file = join(dir, "dsl-coverage.md");
    await writeDslCoverage(file);
    const report = (await readFile(file, "utf8")).replace(/ +/g, " ");
    expect(report).toMatch(/\| Stalwart Poro \| unit \| Shield \| — \| Yes \| Pass \|/);
    expect(report).toMatch(/\| Unsung Hero \| unit \| Deathknell \| — \| Yes \| Pass \|/);
    expect(report).toMatch(/\| Undertitan \| unit \| — \| — \| Yes \| Pass \|/);
    expect(report).toMatch(/\| Unlicensed Armory \| gear \| — \| — \| Yes \| Pass \|/);
    expect(report).toMatch(/\| Shield \| shield \| Yes \| [1-9]\d* \|/);
    expect(report).toMatch(/\| unit \| [1-9]\d* \| [1-9]\d* \| [1-9]\d* \|/);
    expect(report).toContain("- `add`");
    expect(report).toContain("## Unmodelled engine paths");
    expect(report).toContain("| add-c-multi-domain | Add [C] from a multi-domain source");
    expect(report).toContain("| Refused explicitly");
    expect(report).toContain(
      "| any-player-378.2 | Abilities other players may activate (378.2) | Modelled",
    );
    expect(report).toContain("| Black Market |");
    expect(report).toContain("| delayed-activated | Delayed Activated ability");
    expect(report).toContain("| delayed-trigger-cost | Delayed Trigger with a cost");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
