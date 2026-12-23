// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { obstacleElements, placeBy } from "@/components/table/card-action";

type Rect = { left: number; top: number; width: number; height: number };
const rect = (left: number, top: number, right: number, bottom: number): Rect => ({
  left,
  top,
  width: right - left,
  height: bottom - top,
});
const overlaps = (a: Rect, b: Rect) =>
  Math.min(a.left + a.width, b.left + b.width) > Math.max(a.left, b.left) &&
  Math.min(a.top + a.height, b.top + b.height) > Math.max(a.top, b.top);

describe("play bar obstacles (#1308)", () => {
  it("counts the footer labels and inputs and the main button as obstacles", () => {
    document.body.innerHTML = `
      <div id="table">
        <div data-area="hand">
          <div data-card-id="hand-1"><button>Select hand-1</button></div>
          <div data-card-id="hand-2"><button>Select hand-2</button></div>
        </div>
        <label><input data-testid="auto-resolve-toggle" type="checkbox" />Auto resolve</label>
        <label><input data-testid="bot-speed-toggle" type="checkbox" />Skip animation</label>
        <button data-testid="chain-action">End Turn</button>
        <div data-testid="main-action-band"><button data-testid="chain-action">End Turn</button></div>
      </div>`;
    const scope = document.getElementById("table")!;
    const anchor = scope.querySelector<HTMLElement>('[data-card-id="hand-1"]')!;
    const found = obstacleElements(scope, anchor);
    for (const el of scope.querySelectorAll<HTMLElement>(
      'label, input, [data-testid="chain-action"]',
    )) {
      expect(found, el.outerHTML).toContain(el);
    }
    // The card and its button are one obstacle, not two copies of the same box.
    expect(found.filter((el) => el.closest("[data-card-id]"))).toHaveLength(1);
  });

  it("never covers the selected card or the main button, even with no free spot", () => {
    const viewport = { width: 390, height: 844 };
    const size = { width: 313, height: 44 };
    const anchor = rect(108, 701, 166, 782);
    const main = rect(5, 515, 89, 565);
    const footer = [...document.querySelectorAll<HTMLElement>("label, input")];
    void footer;
    const cards = [
      rect(88, 808, 196, 830),
      rect(88, 808, 104, 824),
      rect(49, 713, 107, 794),
      rect(108, 701, 166, 782),
      rect(166, 713, 224, 794),
      rect(224, 713, 282, 794),
      rect(282, 713, 340, 794),
    ];
    const at = placeBy(anchor, size, viewport, [], cards, { hard: [main] });
    const box = { left: at.left, top: at.top, ...size };
    expect(at.left).toBeGreaterThanOrEqual(0);
    expect(at.top).toBeGreaterThanOrEqual(0);
    expect(at.left + size.width).toBeLessThanOrEqual(viewport.width);
    expect(at.top + size.height).toBeLessThanOrEqual(viewport.height);
    expect(overlaps(box, anchor), "covers the selected card").toBe(false);
    expect(overlaps(box, main), "covers the main button").toBe(false);
  });

  it("moves away from the footer when a free spot exists", () => {
    const viewport = { width: 390, height: 844 };
    const size = { width: 313, height: 44 };
    const anchor = rect(108, 701, 166, 782);
    const main = rect(5, 515, 89, 565);
    const label = rect(88, 808, 196, 830);
    const input = rect(88, 808, 104, 824);
    const at = placeBy(anchor, size, viewport, [], [label, input], { hard: [main] });
    const box = { left: at.left, top: at.top, ...size };
    expect(overlaps(box, label)).toBe(false);
    expect(overlaps(box, input)).toBe(false);
    expect(overlaps(box, anchor)).toBe(false);
    expect(overlaps(box, main)).toBe(false);
  });

  it("when no place fits, picks the one that covers least and still clears the main button", () => {
    const viewport = { width: 300, height: 220 };
    const size = { width: 200, height: 44 };
    const anchor = rect(100, 100, 160, 160);
    const main = rect(40, 40, 260, 84);
    // Above the anchor is the main button; below is a small obstacle and then clear space.
    const small = rect(0, 170, 20, 220);
    const at = placeBy(anchor, size, viewport, [], [small], { hard: [main] });
    const box = { left: at.left, top: at.top, ...size };
    expect(overlaps(box, main)).toBe(false);
    expect(overlaps(box, anchor)).toBe(false);
    expect(overlaps(box, small)).toBe(false);
  });

  it("clamps edge anchors inside the viewport on every side", () => {
    const viewport = { width: 390, height: 844 };
    const size = { width: 313, height: 44 };
    for (const anchor of [
      rect(0, 0, 40, 60),
      rect(350, 0, 390, 60),
      rect(0, 784, 40, 844),
      rect(350, 784, 390, 844),
    ]) {
      const at = placeBy(anchor, size, viewport);
      expect(at.left).toBeGreaterThanOrEqual(0);
      expect(at.top).toBeGreaterThanOrEqual(0);
      expect(at.left + size.width).toBeLessThanOrEqual(viewport.width);
      expect(at.top + size.height).toBeLessThanOrEqual(viewport.height);
      expect(overlaps({ left: at.left, top: at.top, ...size }, anchor)).toBe(false);
    }
  });
});

describe("bot status live region CSS (#1343/#1358)", () => {
  it("keeps only the visually hidden live region on landscape phones", () => {
    const css = readFileSync(
      path.join(process.cwd(), "src/app/practice/log-toast.module.css"),
      "utf8",
    );
    expect(css).toMatch(/@media \(max-width: 899\.98px\) and \(max-height: 500px\)/);
    expect(css).toMatch(/\.srStatus\s*\{[^}]*clip-path:\s*inset\(50%\)/s);
    expect(css).not.toMatch(/\.toast\b/);
    expect(css).not.toMatch(/\.label\b/);
  });

  it("no practice CSS targets the removed log-toast button", () => {
    const css = readFileSync(
      path.join(process.cwd(), "src/app/practice/match-table.module.css"),
      "utf8",
    );
    expect(css).not.toMatch(/log-toast/);
  });
});
