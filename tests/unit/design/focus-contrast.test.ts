import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Spotlight (#988) contrast AA: os tokens do chip, hero e placas atingem 4.5:1
 * nos dois temas, inclusive compostos (primary-soft sobre surface/bg e o fundo
 * escuro das placas). Mesma matemática de `theme-contrast.test.ts`.
 */

const root = path.resolve(__dirname, "../../..");
const tokensCss = readFileSync(path.join(root, "src/app/tokens.css"), "utf8");

function declarationsFor(selector: RegExp): Map<string, string> {
  const decls = new Map<string, string>();
  const stripped = tokensCss.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const [, sel = "", body = ""] of stripped.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selector.test(sel.trim())) continue;
    for (const [, name = "", value = ""] of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
      decls.set(name, value.trim());
    }
  }
  return decls;
}

type Rgba = readonly [number, number, number, number];

function parseHex(hex: string): Rgba {
  let value = hex.replace("#", "");
  if (value.length === 3)
    value = value
      .split("")
      .map((char) => char + char)
      .join("");
  if (value.length === 6) value += "ff";
  return [
    parseInt(value.slice(0, 2), 16),
    parseInt(value.slice(2, 4), 16),
    parseInt(value.slice(4, 6), 16),
    parseInt(value.slice(6, 8), 16) / 255,
  ];
}

function composite(foreground: Rgba, background: Rgba): Rgba {
  return [0, 1, 2].map((index) =>
    Math.round(foreground[index]! * foreground[3] + background[index]! * (1 - foreground[3])),
  ) as unknown as Rgba;
}

function luminance([r, g, b]: Rgba): number {
  const channel = (value: number): number => {
    const normalized = value / 255;
    return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(a: Rgba, b: Rgba): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const dark = declarationsFor(/^:root,\s*\[data-theme="dark"\]$/);
const light = declarationsFor(/^\[data-theme="light"\]$/);

describe("Spotlight contrast reaches AA in both themes (#988)", () => {
  it.each([
    ["dark", dark],
    ["light", light],
  ] as const)("%s chip, hero and plate surfaces", (_name, tokens) => {
    const color = (token: string): Rgba => parseHex(tokens.get(token)!);
    const bg = color("--color-bg");
    const surface = color("--color-surface");
    const fill1 = color("--color-fill-1");
    const bgDeep = color("--color-bg-deep");
    const primary = color("--color-primary");
    const soft = color("--color-primary-soft");
    const text = color("--color-text");
    const muted = color("--color-text-muted");
    const softOnSurface = composite(soft, surface);
    const softOnBg = composite(soft, bg);
    const pairs: ReadonlyArray<readonly [string, Rgba, Rgba]> = [
      ["your chip/hero title", primary, softOnSurface],
      ["your chip/hero title (mobile header)", primary, softOnBg],
      ["your chip sub", muted, softOnSurface],
      ["your chip sub (mobile header)", muted, softOnBg],
      ["your hero detail", muted, softOnSurface],
      ["waiting chip title", text, fill1],
      ["waiting chip sub", muted, fill1],
      ["waiting hero detail", muted, surface],
      ["plate active task", text, bgDeep],
      ["plate inactive task", muted, bgDeep],
    ];
    for (const [label, foreground, background] of pairs) {
      const ratio = contrast(foreground, background);
      expect(ratio, `${label} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
