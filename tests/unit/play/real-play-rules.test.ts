import { describe, expect, it } from "vitest";
import { scanRepo, scanSource } from "../../../scripts/play/check-no-injected-state";
import { parseArgs, runStep } from "../../../scripts/play/cli";
import { loadDeck } from "../../../scripts/play/driver";
import { validateDeck, type DeckList } from "@/lib/sim/cards";

describe("real-play guard (#778)", () => {
  it("flags /dev/table, ?scenario= and table fixtures in a spec", () => {
    const src = [
      'import { startMatch } from "../../../scripts/play/driver";',
      'await page.goto("/dev/table");',
      'await page.goto("/practice?scenario=two-units");',
      'import { x } from "@/lib/sim/client/scenarios";',
    ].join("\n");
    const rules = scanSource("tests/e2e/real-play/x.spec.ts", src).map((v) => v.rule);
    expect(rules).toEqual(["no /dev/table", "no ?scenario= fixtures", "no table fixtures"]);
  });

  it("flags a spec that does not use the driver", () => {
    const v = scanSource("tests/e2e/real-play/y.spec.ts", 'await page.goto("/practice");');
    expect(v.map((x) => x.rule)).toEqual(["real-play spec must use the scripts/play driver"]);
  });

  it("ignores comments that only mention the forbidden thing", () => {
    const src = '// never /dev/table here\nimport "../../../scripts/play/driver";';
    expect(scanSource("tests/e2e/real-play/z.spec.ts", src)).toEqual([]);
  });

  it("the repo's real-play specs and driver are clean", () => {
    expect(scanRepo(process.cwd())).toEqual([]);
  });
});

describe("scripts/play CLI", () => {
  it("rejects an unknown step with its name", async () => {
    await expect(runStep(null as never, "dance:wildly")).rejects.toThrow(/dance:wildly/);
  });

  it("parses --deck, --seed and --steps", () => {
    const a = parseArgs(["--deck", "azir", "--seed", "7", "--headed", "--steps", "a,b"]);
    expect(a).toEqual({ deck: "azir", seed: "7", headed: true, steps: "a,b" });
  });
});

describe("scripts/play/decks", () => {
  it.each(["azir", "akali", "annie", "hextech"])("%s is a legal deck", (name) => {
    expect(validateDeck(loadDeck(name) as DeckList)).toEqual([]);
  });
});
