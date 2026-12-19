import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { previewDeckImport } from "@/lib/sim/cards/deck-import";

const DIR = path.join(__dirname, "fixtures", "meta-decks");
const FIXTURES = fs
  .readdirSync(DIR)
  .filter((file) => file.endsWith(".txt"))
  .sort();

describe("meta decks (#781)", () => {
  it("keeps six recent tournament lists", () => {
    expect(FIXTURES).toHaveLength(6);
  });

  it.each(FIXTURES)("%s imports complete from the Rune Pool format", (file) => {
    const text = fs.readFileSync(path.join(DIR, file), "utf8");
    const preview = previewDeckImport(text);
    expect(preview.ready).toBe(true);
    expect(preview.warnings).toEqual([]);
    expect(preview.unrecognized).toEqual([]);
    expect(preview.issues).toEqual([]);
    expect(preview.unsupported).toEqual([]);
    expect(preview.counts.main).toBe(40);
    expect(preview.counts.runes).toBe(12);
    expect(preview.counts.battlefields).toBe(3);
    expect(preview.list.legend).not.toBe("");
    expect(preview.list.champion).not.toBe("");
  });
});
