import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../../..");
const css = readFileSync(path.join(root, "src/app/online/online.module.css"), "utf8");
const stripped = css.replace(/\/\*[\s\S]*?\*\//g, "");

/** Body of the first `@media <query>` block, including nested blocks. */
function mediaBlock(query: string): string {
  const start = stripped.indexOf(`@media ${query}`);
  if (start < 0) return "";
  const open = stripped.indexOf("{", start);
  let depth = 0;
  for (let index = open; index < stripped.length; index += 1) {
    if (stripped[index] === "{") depth += 1;
    else if (stripped[index] === "}") {
      depth -= 1;
      if (depth === 0) return stripped.slice(open + 1, index);
    }
  }
  return "";
}

describe("online entry craft CSS contract (#1032)", () => {
  const mobile = mediaBlock("(max-width: 720px)");

  it("stacks the hub friend cards, match finder, private view and lobby on phones", () => {
    expect(mobile).not.toBe("");
    for (const selector of [".friendGrid", ".findGrid", ".subgrid", ".lobbyGrid", ".pickerList"]) {
      expect(mobile, selector).toContain(selector);
    }
    expect(mobile).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  });

  it("defines a focus ring for every entry control and the copy/lobby pieces", () => {
    for (const selector of [".copyButton", ".inviteCard", ".inviteLink", ".lobbyGrid"]) {
      expect(stripped).toContain(selector);
    }
    expect(stripped).toMatch(
      /\.input:focus-visible[\s\S]*?outline:\s*2px solid var\(--color-focus\)/,
    );
  });

  it("turns off queue and entry motion under prefers-reduced-motion", () => {
    const reduced = mediaBlock("(prefers-reduced-motion: reduce)");
    expect(reduced).toContain(".queuePulse");
    expect(reduced).toMatch(/animation:\s*none/);
    expect(reduced).toMatch(/transition:\s*none/);
  });

  it("uses design tokens only, with no raw colour literals", () => {
    expect(stripped).not.toMatch(/#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\(/i);
  });
});
