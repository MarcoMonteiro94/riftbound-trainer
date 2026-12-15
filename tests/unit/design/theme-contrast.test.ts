import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../../..");
const tokensCss = readFileSync(path.join(root, "src/app/tokens.css"), "utf8");

function declarationsFor(css: string, selector: RegExp): Map<string, string> {
  const decls = new Map<string, string>();
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const [, sel = "", body = ""] of stripped.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selector.test(sel.trim())) continue;
    for (const [, name = "", value = ""] of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
      decls.set(name, value.trim());
    }
  }
  return decls;
}

function luminance(hex: string): number {
  let h = hex.replace("#", "");
  if (h.length === 8) h = h.slice(0, 6);
  if (h.length === 3)
    h = h
      .split("")
      .map((c) => c + c)
      .join("");
  const channel = (offset: number) => {
    const value = parseInt(h.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}

export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const dark = declarationsFor(tokensCss, /^:root,\s*\[data-theme="dark"\]$/);
const light = declarationsFor(tokensCss, /^\[data-theme="light"\]$/);

describe("shell contrast is AA in both themes", () => {
  const pairs: readonly (readonly [string, string])[] = [
    ["--color-text", "--color-bg"],
    ["--color-text", "--color-surface"],
    ["--color-text", "--color-fill-1"],
    ["--color-text-muted", "--color-bg"],
    ["--color-text-muted", "--color-surface"],
    ["--color-text-muted", "--color-bg-deep"],
    ["--color-text", "--color-bg-deep"],
  ];

  it.each([
    ["dark", dark],
    ["light", light],
  ] as const)("%s text roles reach 4.5:1", (name, tokens) => {
    for (const [fg, bg] of pairs) {
      const a = tokens.get(fg);
      const b = tokens.get(bg);
      expect(a, `${name} ${fg}`).toBeDefined();
      expect(b, `${name} ${bg}`).toBeDefined();
      const ratio = contrastRatio(a!, b!);
      expect(ratio, `${name} ${fg} on ${bg} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each([
    ["dark", dark],
    ["light", light],
  ] as const)("%s primary and focus reach 3:1 against the surface", (name, tokens) => {
    for (const fg of ["--color-primary", "--color-focus"]) {
      const ratio = contrastRatio(tokens.get(fg)!, tokens.get("--color-surface")!);
      expect(ratio, `${name} ${fg} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(3);
    }
  });

  it("the primary CTA text reaches AA in both themes", () => {
    for (const [name, tokens] of [
      ["dark", dark],
      ["light", light],
    ] as const) {
      const ratio = contrastRatio(
        tokens.get("--color-on-primary")!,
        tokens.get("--color-primary")!,
      );
      expect(ratio, `${name} on-primary = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
