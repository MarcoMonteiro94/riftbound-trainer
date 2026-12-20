import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../../..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

/** Declarations (`--name: value`) inside every block whose selector matches `selector`. */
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

const tokensCss = read("src/app/tokens.css");
const globalsCss = read("src/app/globals.css");
const primitivesCss = read("src/app/primitives.css");

const darkTokens = declarationsFor(tokensCss, /^:root,\s*\[data-theme="dark"\]$/);
const lightTokens = declarationsFor(tokensCss, /^\[data-theme="light"\]$/);
const allTokens = declarationsFor(tokensCss, /./);

// Raw colour literals: hex, rgb()/hsl()/oklch() and friends.
const RAW_COLOR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\(/i;

describe("interaction rules", () => {
  const header = tokensCss.match(/^\/\*\s*Interaction rules[\s\S]*?\*\//)?.[0] ?? "";

  it("open the tokens file", () => {
    expect(header).not.toBe("");
  });

  it("state every approved rule", () => {
    for (const rule of [
      /hover.*border.*only darkens the border/i,
      /without a border.*--color-tint-hover/i,
      /hover is subtler than selected/i,
      /2px.*--color-primary.*font weight/i,
      /at most one primary/i,
      /pressed.*one step darker/i,
      /disabled.*--color-text-disabled.*no hover/i,
      /loading keeps the exact size/i,
      /focus ring.*keyboard.*:focus-visible/i,
      /shadows.*floating pieces.*--shadow.*--shadow-strong/i,
      /motion.*short.*skippable.*never blocks the next play/i,
      /touch targets.*44px/i,
    ]) {
      expect(header).toMatch(rule);
    }
  });

  it("only name tokens that exist", () => {
    for (const token of new Set(header.match(/--[a-z][\w-]*/g))) {
      expect(allTokens.has(token), token).toBe(true);
    }
  });
});

describe("tokens.css (Proposta C)", () => {
  it("is loaded by globals.css", () => {
    expect(globalsCss).toMatch(/@import\s+["']\.\/tokens\.css["'];/);
  });

  it("makes dark the default theme on :root with the archive palette", () => {
    expect(darkTokens.get("--color-bg")).toBe("#0f171c");
    expect(darkTokens.get("--color-bg-deep")).toBe("#0b1216");
    expect(darkTokens.get("--color-surface")).toBe("#18252d");
    expect(darkTokens.get("--color-primary")).toBe("#d6a446");
    expect(tokensCss).toMatch(/:root,\s*\[data-theme="dark"\]\s*\{\s*color-scheme:\s*dark;/);
  });

  it("offers a light theme under [data-theme=light] for every themed colour", () => {
    expect(tokensCss).toMatch(/\[data-theme="light"\]\s*\{\s*color-scheme:\s*light;/);
    expect(lightTokens.get("--color-primary")).toBe("#875a13");
    const themed = [...darkTokens.keys()].filter((t) => !t.startsWith("--color-domain-"));
    for (const token of themed) expect(lightTokens.has(token), token).toBe(true);
  });

  it("keeps the game domain colours separate from the brand", () => {
    for (const domain of ["fury", "calm", "mind", "body", "chaos", "order"]) {
      const value = darkTokens.get(`--color-domain-${domain}`);
      expect(value).toBeDefined();
      expect(value).not.toBe(darkTokens.get("--color-primary"));
    }
  });

  it("defines the type, spacing, radius, layout and motion scales", () => {
    for (const token of [
      "--font-display",
      "--font-text",
      "--font-mono",
      "--text-body",
      "--text-display",
      "--space-4",
      "--radius-md",
      "--sidebar-width",
      "--topbar-height",
      "--tabbar-height",
      "--touch-min",
      "--dur-fast",
      "--ease",
    ]) {
      expect(allTokens.has(token), token).toBe(true);
    }
    expect(allTokens.get("--touch-min")).toBe("44px");
    expect(allTokens.get("--sidebar-width")).toBe("232px");
    expect(allTokens.get("--topbar-height")).toBe("54px");
  });
});

describe("app styles use tokens only", () => {
  const appFiles = [
    "src/app/globals.css",
    "src/app/primitives.css",
    "src/app/login/login.module.css",
    "src/app/landing/landing.module.css",
    "src/app/layout.tsx",
    "src/app/page.tsx",
    "src/app/home-screen.tsx",
  ];

  it.each(appFiles)("%s has no raw colour", (file) => {
    expect(stripComments(read(file))).not.toMatch(RAW_COLOR);
  });

  it("globals.css references only defined tokens", () => {
    const own = declarationsFor(globalsCss, /./);
    const nextFontVars = ["--font-archivo", "--font-barlow", "--font-jetbrains-mono"];
    for (const [, name = ""] of stripComments(globalsCss).matchAll(/var\((--[\w-]+)/g)) {
      const known = allTokens.has(name) || own.has(name) || nextFontVars.includes(name);
      expect(known, name).toBe(true);
    }
  });

  it("the body paints the page from the theme roles", () => {
    const body = stripComments(globalsCss).match(/(?:^|\n)body\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(body).toMatch(/background(?:-color)?:\s*var\(--color-bg\)/);
    expect(body).toMatch(/color:\s*var\(--color-text\)/);
    expect(body).toMatch(/font-family:\s*var\(--font-text\)/);
  });

  it("headings use the display font", () => {
    expect(stripComments(globalsCss)).toMatch(/h1[^{]*\{[^}]*font-family:\s*var\(--font-display\)/);
  });

  it("the focus ring shows only for keyboard focus", () => {
    expect(stripComments(globalsCss)).toMatch(
      /:focus-visible\s*\{[^}]*outline:[^;]*var\(--color-focus\)/,
    );
  });
});

describe("fonts", () => {
  const layout = read("src/app/layout.tsx");

  it("loads Archivo, Barlow and JetBrains Mono through next/font", () => {
    expect(layout).toMatch(
      /import\s*\{[^}]*\bArchivo\b[^}]*\bBarlow\b[^}]*\bJetBrains_Mono\b[^}]*\}\s*from\s*"next\/font\/google"/,
    );
    expect(layout).not.toMatch(/Marcellus|\bInter\b/);
  });

  it("wires the next/font families into the font roles", () => {
    const css = stripComments(globalsCss);
    expect(css).toMatch(/--font-display:\s*var\(--font-archivo\)/);
    expect(css).toMatch(/--font-text:\s*var\(--font-barlow\)/);
    expect(css).toMatch(/--font-mono:\s*var\(--font-jetbrains-mono\)/);
  });
});

describe("base primitives", () => {
  const selectors = [
    ".btn",
    ".btn-primary",
    ".btn-secondary",
    ".btn-ghost",
    ".btn-icon",
    ".chip",
    ".chip-gold",
    ".chip-ok",
    ".chip-danger",
    ".domain-badge",
    ".panel",
    ".card-tile",
    ".input",
    ".select",
    ".filter-bar",
  ];

  it.each(selectors)("%s is defined", (selector) => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    expect(stripComments(primitivesCss)).toMatch(new RegExp(`${escaped}[\\s,{:]`));
  });

  it("is imported by globals.css", () => {
    expect(globalsCss).toMatch(/@import\s+["']\.\/primitives\.css["'];/);
  });

  it("gives domain badges the six game domains", () => {
    for (const domain of ["fury", "calm", "mind", "body", "chaos", "order"]) {
      expect(primitivesCss).toContain(`[data-domain="${domain}"]`);
    }
  });
});

describe("theme contrast (WCAG AA)", () => {
  const luminance = (hex: string) => {
    const value = hex.replace("#", "");
    const channels = [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16) / 255);
    const linear = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!;
  };
  const contrast = (a: string, b: string) => {
    const [la, lb] = [luminance(a), luminance(b)];
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  };
  const grounds = [
    "--color-bg",
    "--color-bg-deep",
    "--color-bg-2",
    "--color-surface",
    "--color-surface-2",
    "--color-surface-3",
    "--color-fill-1",
    "--color-fill-2",
  ];

  it.each([
    ["dark", darkTokens],
    ["light", lightTokens],
  ] as const)(
    "%s text, muted, placeholder and primary meet AA on every ground",
    (_theme, tokens) => {
      for (const fg of [
        "--color-text",
        "--color-text-muted",
        "--color-text-placeholder",
        "--color-primary",
      ]) {
        for (const bg of grounds) {
          const ratio = contrast(tokens.get(fg)!, tokens.get(bg)!);
          expect(ratio, `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    },
  );

  it.each([
    ["dark", darkTokens],
    ["light", lightTokens],
  ] as const)(
    "%s status text and button label meet AA on the surface and primary",
    (_theme, tokens) => {
      for (const fg of ["--color-success-text", "--color-warn-text", "--color-danger-text"]) {
        expect(
          contrast(tokens.get(fg)!, tokens.get("--color-surface")!),
          fg,
        ).toBeGreaterThanOrEqual(4.5);
      }
      expect(
        contrast(tokens.get("--color-on-primary")!, tokens.get("--color-primary")!),
        "--color-on-primary on --color-primary",
      ).toBeGreaterThanOrEqual(4.5);
    },
  );
});
