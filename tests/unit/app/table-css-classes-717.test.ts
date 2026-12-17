import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// #717: a class read from a CSS module that the module does not define is
// `undefined` at runtime and lands in the DOM as the class "undefined" (the hand
// zone did). Vitest fakes every CSS module class, so a render cannot catch it:
// every `styles.x` a table component reads must be a class its module defines.

const DIR = path.resolve(__dirname, "../../../src/components/table");

function missingClasses(): string[] {
  const missing: string[] = [];
  for (const file of readdirSync(DIR)) {
    if (!file.endsWith(".tsx")) continue;
    const source = readFileSync(path.join(DIR, file), "utf8");
    for (const [, name, cssFile] of source.matchAll(
      /import (\w+) from "\.\/([\w.-]+\.module\.css)"/g,
    )) {
      const css = readFileSync(path.join(DIR, cssFile!), "utf8");
      const defined = new Set([...css.matchAll(/\.(-?[A-Za-z_][\w-]*)/g)].map((m) => m[1]));
      for (const [, used] of source.matchAll(new RegExp(`\\b${name}\\.(\\w+)`, "g"))) {
        if (!defined.has(used)) missing.push(`${file}: ${name}.${used} (${cssFile})`);
      }
    }
  }
  return missing;
}

describe("table components read only defined CSS module classes (#717)", () => {
  it("finds the module imports it checks", () => {
    const sources = readdirSync(DIR).filter((f) => f.endsWith(".tsx"));
    const importing = sources.filter((f) =>
      /from "\.\/table\.module\.css"/.test(readFileSync(path.join(DIR, f), "utf8")),
    );
    expect(importing).toContain("PlayerArea.tsx");
  });

  it("has no class missing from its CSS module", () => {
    expect(missingClasses()).toEqual([]);
  });
});
