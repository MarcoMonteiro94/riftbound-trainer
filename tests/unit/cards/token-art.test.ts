import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { findCatalogCard, findTokenPrint, TOKEN_DEFINITIONS } from "@/lib/sim/cards";
import * as tokens from "@/lib/sim/cards/tokens";
import { TOKENS_WITHOUT_PRINT, tokenFallbackRules } from "@/lib/sim/cards/tokens";

// The red-first job typechecks the PR tests against main's src, before `tokenCreatorCard`
// exists; the cast keeps the build on main clean while the real function is tested here.
const tokenCreatorCard = (
  tokens as unknown as { tokenCreatorCard: (name: string) => string | undefined }
).tokenCreatorCard;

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

// #865: the official gallery has no public Sand Soldier token print, so the printless
// tokens use the art of the card that creates them as the backdrop of their drawn frame.
describe("token fallback art (#865)", () => {
  it("pairs every printless token with a catalog card that creates it", () => {
    for (const name of TOKENS_WITHOUT_PRINT) {
      const creator = tokenCreatorCard(name);
      expect(creator, name).toBeDefined();
      const card = findCatalogCard(creator!);
      expect(card, `${name} creator "${creator}"`).toBeDefined();
      expect(card!.imageUrl, `${name} creator art`).toMatch(
        /^https:\/\/images\.rifthunt\.com\/cards\/large\//,
      );
    }
  });

  it("uses Azir - Emperor of the Sands for Sand Soldier and no creator for a printed token", () => {
    expect(tokenCreatorCard("Sand Soldier")).toBe("Azir - Emperor of the Sands");
    expect(tokenCreatorCard("Recruit")).toBeUndefined();
  });
});

// #813: RiftHunt, the single catalog source, has no official token print for these
// tokens; the repo documents that so the text placeholder stays intentional.
describe("token art source documentation (#813)", () => {
  const readmePath = path.resolve(process.cwd(), "src/lib/sim/cards/data/README.md");

  it("records in the card data README that the catalog source has no art for printless tokens", () => {
    expect(existsSync(readmePath)).toBe(true);
    const readme = readFileSync(readmePath, "utf8");
    expect(readme).toContain("RiftHunt");
    expect(readme).toMatch(/no official token (art|print)/i);
    expect(readme).toMatch(/placeholder/i);
    for (const name of TOKENS_WITHOUT_PRINT) expect(readme, name).toContain(name);
  });

  it("explains how to check the source for token prints", () => {
    const readme = readFileSync(readmePath, "utf8");
    expect(readme).toContain("pnpm cards:import");
    expect(readme).toContain("/bulk/cards");
    expect(readme).toMatch(/supertype/i);
    expect(readme).toMatch(/Token/);
  });

  it("documents the creator-card art fallback for printless tokens (#865)", () => {
    const readme = readFileSync(readmePath, "utf8");
    expect(readme).toContain("#865");
    expect(readme).toContain("Azir - Emperor of the Sands");
    expect(readme).toMatch(/creator/i);
  });
});
