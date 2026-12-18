import { describe, expect, it } from "vitest";
import { findCatalogCard, findTokenPrint, TOKEN_DEFINITIONS } from "@/lib/sim/cards";
import { TOKENS_WITHOUT_PRINT, tokenFallbackRules } from "@/lib/sim/cards/tokens";

// #754: tokens on the board showed no art. Every token the engine can create either has a
// catalog print (same source as the cards, large image) or is listed as printless and gets
// the text placeholder.
const hasPrint = (name: string) => (findCatalogCard(name) ?? findTokenPrint(name)) !== undefined;

describe("token art coverage (#754)", () => {
  const names = Object.values(TOKEN_DEFINITIONS).map((def) => def.name);

  it("has a catalog print for every token that is not listed as printless", () => {
    const missing = names.filter((name) => !hasPrint(name) && !TOKENS_WITHOUT_PRINT.includes(name));
    expect(missing).toEqual([]);
  });

  it("lists as printless only tokens that really have no print (no stale entries)", () => {
    expect(TOKENS_WITHOUT_PRINT.filter(hasPrint)).toEqual([]);
    expect([...TOKENS_WITHOUT_PRINT].sort()).toEqual(
      names.filter((name) => !hasPrint(name)).sort(),
    );
  });

  it("serves every printed token with a high-resolution catalog image", () => {
    for (const name of names.filter(hasPrint)) {
      const print = findCatalogCard(name) ?? findTokenPrint(name);
      expect(print!.imageUrl, name).toMatch(/^https:\/\/images\.rifthunt\.com\/cards\/large\//);
    }
  });

  it("gives the placeholder the rules text of a printless token that has one", () => {
    expect(tokenFallbackRules("Shadow Clone").join(" ")).toContain("[Assault 4]");
    expect(tokenFallbackRules("Sand Soldier")).toEqual([]);
  });
});
