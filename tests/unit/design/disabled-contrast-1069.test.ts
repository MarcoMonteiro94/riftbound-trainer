import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../../..");
const tokensCss = readFileSync(path.join(root, "src/app/tokens.css"), "utf8");

const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

function declarationsFor(css: string, selector: RegExp): Map<string, string> {
  const decls = new Map<string, string>();
  for (const [, sel = "", body = ""] of stripComments(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selector.test(sel.trim())) continue;
    for (const [, name = "", value = ""] of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
      decls.set(name, value.trim());
    }
  }
  return decls;
}

function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  const channels = [n >> 16, (n >> 8) & 255, n & 255].map((value) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
}

function contrast(a: string, b: string): number {
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const dark = declarationsFor(tokensCss, /^:root,\s*\[data-theme="dark"\]$/);
const light = declarationsFor(tokensCss, /^\[data-theme="light"\]$/);
const GROUNDS = [
  "--color-bg",
  "--color-bg-deep",
  "--color-bg-2",
  "--color-surface",
  "--color-surface-2",
  "--color-surface-3",
  "--color-fill-1",
  "--color-fill-2",
];

describe("disabled text contrast (#1069)", () => {
  it.each([
    ["dark", dark],
    ["light", light],
  ] as const)("%s disabled text reaches 3:1 on every ground", (_theme, tokens) => {
    for (const bg of GROUNDS) {
      const ratio = contrast(tokens.get("--color-text-disabled")!, tokens.get(bg)!);
      expect(ratio, `--color-text-disabled on ${bg}`).toBeGreaterThanOrEqual(3);
    }
  });

  it.each([
    ["dark", dark],
    ["light", light],
  ] as const)("%s disabled text stays distinct from enabled and muted text", (_theme, tokens) => {
    const disabled = tokens.get("--color-text-disabled")!;
    expect(disabled).not.toBe(tokens.get("--color-text"));
    expect(disabled).not.toBe(tokens.get("--color-text-muted"));
  });
});
