import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../../..");
const tokensCss = readFileSync(path.join(root, "src/app/tokens.css"), "utf8");
const lifecycleCss = readFileSync(
  path.join(root, "src/app/practice/match-lifecycle.module.css"),
  "utf8",
);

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

function rgb(hex: string): [number, number, number] {
  let h = hex.replace("#", "");
  if (h.length === 8) h = h.slice(0, 6);
  if (h.length === 3)
    h = h
      .split("")
      .map((c) => c + c)
      .join("");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

/** `color-mix(in srgb, a p%, b)` keeps each sRGB channel linear in the percentage. */
function mix(a: string, b: string, percent: number): [number, number, number] {
  const ca = rgb(a);
  const cb = rgb(b);
  return ca.map((v, i) => v * percent + cb[i]! * (1 - percent)) as [number, number, number];
}

function luminance(channels: [number, number, number]): number {
  const [r, g, b] = channels.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(fg: string | [number, number, number], bg: [number, number, number]): number {
  const a = luminance(typeof fg === "string" ? rgb(fg) : fg);
  const b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const dark = declarationsFor(tokensCss, /^:root,\s*\[data-theme="dark"\]$/);
const light = declarationsFor(tokensCss, /^\[data-theme="light"\]$/);

describe("setup primary CTA reaches WCAG AA in both themes (#1067)", () => {
  it.each([
    ["dark", dark],
    ["light", light],
  ] as const)("%s uses an on-success ink token in the setup primary button", (_, tokens) => {
    expect(tokens.get("--color-on-success")).toBeDefined();
    const block = lifecycleCss.match(/\.setup \.primary\s*\{([^}]*)\}/);
    expect(block?.[1]).toContain("color: var(--color-on-success)");
  });

  it.each([
    ["dark", dark],
    ["light", light],
  ] as const)("%s Keep hand / Confirm mulligan / Start game reach 4.5:1", (name, tokens) => {
    const fg = tokens.get("--color-on-success")!;
    const success = tokens.get("--color-success")!;
    const deep = tokens.get("--color-bg-deep")!;
    const states: readonly (readonly [string, [number, number, number]])[] = [
      ["rest (78% mix)", mix(success, deep, 0.78)],
      ["hover (solid success)", rgb(success)],
    ];
    for (const [state, bg] of states) {
      const ratio = contrast(fg, bg);
      expect(ratio, `${name} ${state} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
