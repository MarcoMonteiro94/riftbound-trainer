import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

// DESIGN.md é local e fica fora do git (.git/info/exclude): pode ser citado sem existir.
const LOCAL_ONLY = new Set(["DESIGN.md", ".git/info/exclude"]);

/** Caminhos citados em `código inline`: sem espaço e com "/" (nomes soltos como `types.ts` são relativos à pasta da seção). */
function citedPaths(markdown: string): string[] {
  const spans = [...markdown.matchAll(/`([^`\s]+)`/g)].map((m) => m[1]!);
  return spans.filter((s) => !s.startsWith("@/") && !s.startsWith("http") && s.includes("/"));
}

describe("docs/CODEMAP.md", () => {
  const codemap = read("docs/CODEMAP.md");

  it("stays short enough to read in one go (~200 lines)", () => {
    expect(codemap.split("\n").length).toBeLessThanOrEqual(200);
  });

  it("cites only paths that exist", () => {
    const paths = citedPaths(codemap);
    expect(paths.length).toBeGreaterThan(20);
    const missing = paths.filter((p) => !LOCAL_ONLY.has(p) && !existsSync(path.join(ROOT, p)));
    expect(missing).toEqual([]);
  });

  it("covers every layer", () => {
    const dirs = ["engine", "scripts", "cards", "client", "ai"].map((l) => `src/lib/sim/${l}/`);
    for (const dir of [...dirs, "src/app/", "src/components/"]) {
      expect(codemap).toContain(dir);
    }
  });

  it("states the decided architecture rules", () => {
    for (const rule of ["EngineRules", "projectState", "DESIGN.md"]) {
      expect(codemap).toContain(rule);
    }
  });
});

describe("agent instructions point to the CODEMAP", () => {
  it.each(["CLAUDE.md", "AGENTS.md"])("%s links docs/CODEMAP.md", (file) => {
    expect(read(file)).toContain("docs/CODEMAP.md");
  });
});

describe("path checker", () => {
  it("flags a path that does not exist", () => {
    expect(citedPaths("see `src/lib/nope/ghost.ts` and `pnpm test`")).toEqual([
      "src/lib/nope/ghost.ts",
    ]);
    expect(existsSync(path.join(ROOT, "src/lib/nope/ghost.ts"))).toBe(false);
  });
});
