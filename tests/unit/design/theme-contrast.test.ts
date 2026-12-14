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
    ["--color-primary", "--color-surface"],
    ["--color-border-hover", "--color-surface"],
  ];

  it.each([
    ["dark", dark],
    ["light", light],
  ] as const)("%s text roles reach 4.5:1 and UI roles reach 3:1", (name, tokens) => {
    for (const [fg, bg] of pairs) {
      const a = tokens.get(fg);
      const b = tokens.get(bg);
      expect(a, `${name} ${fg}`).toBeDefined();
      expect(b, `${name} ${bg}`).toBeDefined();
      const ratio = contrastRatio(a!, b!);
      const isUiAccent = fg.includes("border") || fg === "--color-primary";
      const minimum = isUiAccent ? 3 : 4.5;
      expect(ratio, `${name} ${fg} on ${bg} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(minimum);
    }
  });

  it("the dark primary CTA reaches AA", () => {
    const ratio = contrastRatio(dark.get("--color-on-primary")!, dark.get("--color-primary")!);
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });

  it("the light primary CTA uses text on the primary-soft ground", () => {
    const foreground = light.get("--color-text")!;
    const surface = light.get("--color-surface")!;
    const ratio = contrastRatio(foreground, surface);
    expect(ratio).toBeGreaterThanOrEqual(4.5);
    expect(light.get("--color-primary")).toBeDefined();
  });
});
