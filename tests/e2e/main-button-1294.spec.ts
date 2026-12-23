import { expect, test, type Page } from "@playwright/test";
import {
  answer,
  chainAction,
  endTurn,
  passChain,
  playFromHand,
  startMatch,
  turnNumber,
} from "../../scripts/play/driver";
import { closeSetup, openSetup } from "./helpers";

// #1294: the primary action in the Center band on desktop, the Classic position
// still available in Setup and remembered on the device, phones unchanged.
// Covers the button center across states/viewports, the single button, live
// Setup switch + reload persistence, layout/overlap with a full board and an
// 11-card hand, themes/reduced motion, and real bot matches played from hand
// with the Center button.

const BAND = '[data-testid="main-action-band"]';
const ACTION = '[data-testid="chain-action"]';

interface Point {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface BandMetrics extends Point {
  readonly band: Point;
  readonly state: string | null;
  readonly place: string | null;
  readonly cssWidth: number;
  readonly cssHeight: number;
  readonly bandHeight: number;
  readonly scrollWidth: number;
  readonly scrollHeight: number;
  readonly innerWidth: number;
  readonly innerHeight: number;
  readonly actionCount: number;
  readonly panelActions: number;
  readonly promptActions: number;
}

async function bandMetrics(page: Page): Promise<BandMetrics> {
  return page.evaluate(() => {
    const rect = (element: Element) => {
      const box = element.getBoundingClientRect();
      return { x: box.x, y: box.y, width: box.width, height: box.height };
    };
    const band = document.querySelector<HTMLElement>('[data-testid="main-action-band"]')!;
    const action = document.querySelector<HTMLElement>('[data-testid="chain-action"]')!;
    const actionBox = rect(action);
    const style = getComputedStyle(action);
    const bandStyle = getComputedStyle(band);
    const doc = document.scrollingElement!;
    return {
      x: actionBox.x + actionBox.width / 2,
      y: actionBox.y + actionBox.height / 2,
      width: actionBox.width,
      height: actionBox.height,
      band: rect(band),
      state: band.getAttribute("data-state"),
      place: action.getAttribute("data-place"),
      cssWidth: parseFloat(style.width),
      cssHeight: parseFloat(style.height),
      bandHeight: parseFloat(bandStyle.height),
      scrollWidth: doc.scrollWidth,
      scrollHeight: doc.scrollHeight,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      actionCount: document.querySelectorAll('[data-testid="chain-action"]').length,
      panelActions: document.querySelectorAll('[data-area="panel"] [data-testid="chain-action"]')
        .length,
      promptActions: document.querySelectorAll(
        '[data-testid="battlefield-prompt"] [data-testid="chain-action"]',
      ).length,
    };
  });
}

async function settleLayout(page: Page): Promise<void> {
  await page.waitForTimeout(180);
  await expect(page.locator(BAND)).toBeVisible();
}

const VIEWPORTS = [
  { width: 1280, height: 720 },
  { width: 1366, height: 768 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
  { width: 2560, height: 1300 },
] as const;

interface BandState {
  readonly name: string;
  readonly url: string;
  readonly state: string;
  readonly label?: string;
  readonly disabled?: boolean;
  readonly stayPlayerOne?: boolean;
}

const STATES: readonly BandState[] = [
  {
    name: "resolve",
    url: "/practice?scenario=spell-on-chain",
    state: "chain",
    label: "Resolve",
  },
  {
    name: "pass-focus",
    url: "/practice?scenario=showdown",
    state: "showdown",
    label: "Pass Focus",
  },
  {
    name: "end-turn",
    url: "/practice?scenario=main-phase",
    state: "turn",
    label: "End Turn",
  },
  {
    name: "disabled",
    url: "/practice?scenario=decision-yes-no",
    state: "decision",
    disabled: true,
  },
  {
    name: "waiting",
    url: "/practice?scenario=opponent-turn",
    state: "waiting",
    label: "Waiting",
    stayPlayerOne: true,
  },
] as const;

async function stayAsPlayerOne(page: Page): Promise<void> {
  await openSetup(page);
  const controls = page.getByRole("region", { name: "Practice" });
  const auto = controls.getByLabel("Switch to the player who acts");
  if (await auto.isChecked()) await auto.uncheck();
  await controls.getByRole("button", { name: "Player 1", exact: true }).click();
  await closeSetup(page);
}

test("desktop: Center keeps the 200x48 button at the same center across states and viewports", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop Center layout");
  test.setTimeout(240_000);
  const centers = new Map<string, Map<string, Point>>();

  for (const state of STATES) {
    await page.goto(state.url);
    await expect(page.getByTestId("match-table")).toBeVisible();
    if (state.stayPlayerOne === true) await stayAsPlayerOne(page);
    await expect(page.locator(BAND)).toBeVisible();
    if (state.label !== undefined) await expect(page.locator(ACTION)).toHaveText(state.label);
    else await expect(page.locator(ACTION)).toHaveText(/\w+/);
    if (state.disabled === true) {
      await expect(page.locator(ACTION)).toBeDisabled();
    }
    await expect(page.locator(BAND)).toHaveAttribute("data-state", state.state);

    for (const viewport of VIEWPORTS) {
      const label = `${state.name} ${viewport.width}x${viewport.height}`;
      await page.setViewportSize(viewport);
      await settleLayout(page);
      const m = await bandMetrics(page);
      expect(m.actionCount, `${label}: one primary button`).toBe(1);
      expect(m.panelActions, `${label}: panel has no duplicate`).toBe(0);
      expect(m.promptActions, `${label}: showdown prompt has no duplicate`).toBe(0);
      expect(m.place, `${label}: button sits in the band`).toBe("band");
      expect(m.cssWidth, `${label}: button width`).toBeCloseTo(200, 0);
      expect(m.cssHeight, `${label}: button height`).toBeCloseTo(48, 0);
      expect(m.bandHeight, `${label}: band height`).toBeGreaterThanOrEqual(48);
      expect(m.scrollWidth, `${label}: horizontal scroll`).toBeLessThanOrEqual(m.innerWidth);
      expect(m.scrollHeight, `${label}: vertical scroll`).toBeLessThanOrEqual(m.innerHeight);
      const bandCenter = {
        x: m.band.x + m.band.width / 2,
        y: m.band.y + m.band.height / 2,
      };
      expect(Math.abs(m.x - bandCenter.x), `${label}: centered in the column`).toBeLessThanOrEqual(
        1,
      );
      expect(Math.abs(m.y - bandCenter.y), `${label}: centered vertically`).toBeLessThanOrEqual(1);
      if (viewport.width === 1440 && viewport.height === 900) {
        expect(m.bandHeight, `${label}: reference band height`).toBeCloseTo(56, 0);
      }
      const byState = centers.get(`${viewport.width}x${viewport.height}`) ?? new Map();
      byState.set(state.name, { x: m.x, y: m.y, width: m.width, height: m.height });
      centers.set(`${viewport.width}x${viewport.height}`, byState);
    }
  }

  for (const [viewport, byState] of centers) {
    const base = byState.get("resolve")!;
    for (const [name, point] of byState) {
      expect(Math.abs(point.x - base.x), `${viewport} ${name}: center x`).toBeLessThanOrEqual(1);
      expect(Math.abs(point.y - base.y), `${viewport} ${name}: center y`).toBeLessThanOrEqual(1);
      expect(Math.abs(point.width - base.width), `${viewport} ${name}: width`).toBeLessThanOrEqual(
        1,
      );
      expect(
        Math.abs(point.height - base.height),
        `${viewport} ${name}: height`,
      ).toBeLessThanOrEqual(1);
    }
  }
});

test("Setup: Center is the desktop default, clicking Classic updates live and survives reload; phones keep Classic and hide the group", async ({
  page,
}, testInfo) => {
  if (testInfo.project.name === "mobile") {
    await page.goto("/practice?scenario=spell-on-chain");
    await expect(page.getByTestId("match-table")).toBeVisible();
    await expect(page.getByTestId("match-table")).toHaveAttribute("data-main-button", "classic");
    await expect(page.locator(BAND)).toHaveCount(0);
    await expect(page.locator(ACTION)).toHaveCount(1);
    await openSetup(page);
    const settings = page.getByTestId("main-button-settings");
    await expect(settings).toBeVisible();
    await expect(settings.getByRole("radio")).toHaveCount(5);
    await expect(settings.getByRole("radio", { name: /^Classic/ })).toBeChecked();
    await expect(settings).toContainText("Tap the table");
    await expect(settings).toContainText("Default");
    await expect(settings).toContainText(
      "Resolve and Pass Focus on the right, End Turn on the left.",
    );
    return;
  }
  test.skip(testInfo.project.name !== "desktop", "desktop preference");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/practice?scenario=spell-on-chain");
  await expect(page.getByTestId("match-table")).toHaveAttribute("data-main-button", "center");
  await expect(page.locator(BAND)).toBeVisible();

  await openSetup(page);
  const settings = page.getByTestId("main-button-settings");
  await expect(settings).toBeVisible();
  await expect(settings).toContainText("Main button");
  await expect(settings).toContainText("Where Resolve, Pass Focus and End Turn appear.");
  const center = settings.getByRole("radio", { name: /^Center/ });
  const classic = settings.getByRole("radio", { name: /^Classic/ });
  await expect(center).toBeChecked();
  await expect(classic).not.toBeChecked();
  await expect(settings).toContainText("Between the battlefields and your zone.");
  await expect(settings).toContainText("Default");

  await classic.check();
  await expect(settings).toContainText(
    "Resolve in this side panel, Pass Focus on the battlefield, End Turn in the column.",
  );
  await expect(page.getByTestId("match-table")).toHaveAttribute("data-main-button", "classic");
  await expect(page.locator(BAND)).toHaveCount(0);
  await expect(page.locator(ACTION)).toHaveAttribute("data-place", "chain");
  expect(
    await page.evaluate(() => window.localStorage.getItem("riftbound.mainButtonPosition")),
  ).toBe("classic");

  await closeSetup(page);
  await page.reload();
  await expect(page.getByTestId("match-table")).toHaveAttribute("data-main-button", "classic");
  await expect(page.locator(BAND)).toHaveCount(0);
  await openSetup(page);
  await expect(
    page.getByTestId("main-button-settings").getByRole("radio", { name: /^Classic/ }),
  ).toBeChecked();
});

test("desktop Center: same card/unit/rune/hand sizes as Classic, AA contrast, reduced motion and no overlap", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop layout");
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/practice?scenario=occupied-battlefield");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await openSetup(page);
  const settings = page.getByTestId("main-button-settings");
  const center = settings.getByRole("radio", { name: /^Center/ });
  const classic = settings.getByRole("radio", { name: /^Classic/ });
  await expect(center).toBeChecked();

  const measureProtected = () =>
    page.evaluate(() => {
      const box = (selector: string) => {
        const element = document.querySelector<HTMLElement>(selector);
        if (element === null) return null;
        const r = element.getBoundingClientRect();
        return { width: Math.round(r.width * 10) / 10, height: Math.round(r.height * 10) / 10 };
      };
      const probe = document.createElement("div");
      probe.style.cssText =
        "position:absolute;visibility:hidden;width:var(--card-width);height:var(--placed-card-height)";
      document.querySelector('[data-testid="table"]')!.append(probe);
      const card = box('[data-testid="table"]');
      const probeBox = probe.getBoundingClientRect();
      probe.remove();
      return {
        cardVar: Math.round(probeBox.width * 100) / 100,
        hand: box('[data-area="hand"] [data-card-id]'),
        rune: box('[data-area="you"] [data-area="runes"] [data-card-id]'),
        battlefieldUnit: box(
          '[data-area="battlefield"] [data-card-id]:not([data-area="battlefield"])',
        ),
        baseCard: box('[data-area="you"] [data-area="base"] [data-card-id]'),
        table: card,
      };
    });

  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(160);
    await classic.check();
    await page.waitForTimeout(100);
    const classicSizes = await measureProtected();
    await center.check();
    await page.waitForTimeout(100);
    const centerSizes = await measureProtected();
    expect(centerSizes, `${viewport.width}x${viewport.height}: derived sizes`).toEqual(
      classicSizes,
    );
    await expect(page.locator(BAND)).toBeVisible();
    const metrics = await bandMetrics(page);
    expect(
      metrics.scrollWidth,
      `${viewport.width}x${viewport.height}: no horizontal scroll`,
    ).toBeLessThanOrEqual(metrics.innerWidth);
    expect(
      metrics.scrollHeight,
      `${viewport.width}x${viewport.height}: no vertical scroll`,
    ).toBeLessThanOrEqual(metrics.innerHeight);
  }
  await closeSetup(page);

  // Protected cards/units/gear/runes/hand never intersect the band or the chain card.
  for (const scenario of [
    "occupied-battlefield",
    "crowded-field-1078",
    "large-hand",
    "spell-on-chain",
    "gear-combat",
  ] as const) {
    await page.goto(`/practice?scenario=${scenario}`);
    await expect(page.getByTestId("match-table")).toBeVisible();
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      await settleLayout(page);
      const overlaps = await page.evaluate(() => {
        const overlaps = (a: DOMRect, b: DOMRect) =>
          Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
        const band = document
          .querySelector('[data-testid="main-action-band"]')!
          .getBoundingClientRect();
        const stage = document
          .querySelector('[data-testid="band-chain-stage"]')
          ?.getBoundingClientRect();
        const violations: string[] = [];
        for (const element of document.querySelectorAll<HTMLElement>(
          '[data-testid="table"] [data-card-id]',
        )) {
          if (element.matches('[data-area="battlefield"]')) continue;
          if (element.closest('[data-testid="main-action-band"]')) continue;
          if (element.getClientRects().length === 0) continue;
          const rect = element.getBoundingClientRect();
          if (rect.width < 1 || rect.height < 1) continue;
          const label =
            element.getAttribute("aria-label") ??
            element.textContent?.trim().slice(0, 30) ??
            "card";
          if (overlaps(band, rect)) violations.push(`band over ${label}`);
          if (stage !== undefined && overlaps(stage, rect))
            violations.push(`chain card over ${label}`);
        }
        return violations;
      });
      expect(
        overlaps,
        `${scenario} ${viewport.width}x${viewport.height}: band/chain card overlap`,
      ).toEqual([]);
    }
  }

  // Themes and reduced motion keep the band readable with AA contrast on the button.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/practice?scenario=main-phase");
  await expect(page.locator(BAND)).toBeVisible();
  const contrastOf = (selector: string) =>
    page.evaluate((sel) => {
      const element = document.querySelector<HTMLElement>(sel)!;
      const style = getComputedStyle(element);
      const parse = (value: string): readonly [number, number, number, number] => {
        const rgb = value.match(/^rgba?\(([^)]+)\)$/);
        if (rgb) {
          const parts = rgb[1]!
            .split(/[\s,/]+/)
            .filter(Boolean)
            .map(Number);
          return [parts[0]!, parts[1]!, parts[2]!, parts[3] ?? 1];
        }
        const srgb = value.match(/^color\(srgb\s+([^)]+)\)$/);
        if (srgb) {
          const [channels, alpha] = srgb[1]!.split("/").map((part) => part.trim());
          const parts = channels!.split(/\s+/).filter(Boolean).map(Number);
          return [
            Math.round(parts[0]! * 255),
            Math.round(parts[1]! * 255),
            Math.round(parts[2]! * 255),
            alpha === undefined ? 1 : Number(alpha),
          ];
        }
        throw new Error(`color ${value}`);
      };
      const lum = (rgb: readonly [number, number, number, number]) => {
        const channel = (v: number) => {
          const n = v / 255;
          return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
      };
      const fg = parse(style.color);
      const bg = parse(style.backgroundColor);
      const high = Math.max(lum(fg), lum(bg));
      const low = Math.min(lum(fg), lum(bg));
      return {
        color: style.color,
        background: style.backgroundColor,
        ratio: (high + 0.05) / (low + 0.05),
      };
    }, selector);
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const theme of ["dark", "light"] as const) {
    await page.evaluate(
      (value) => document.documentElement.setAttribute("data-theme", value),
      theme,
    );
    await page.waitForTimeout(50);
    await expect(page.locator(BAND)).toBeVisible();
    const colors = await contrastOf(ACTION);
    expect(
      colors.ratio,
      `${theme} Center button contrast ${colors.color} on ${colors.background}`,
    ).toBeGreaterThanOrEqual(4.5);
    const animations = await page.evaluate(() => {
      const element = document.querySelector('[data-testid="chain-action"]')!;
      const style = getComputedStyle(element);
      return { animation: style.animationName, transition: style.transitionDuration };
    });
    expect(animations.animation, `${theme} reduced motion animation`).toBe("none");
  }
  await page.emulateMedia({ reducedMotion: "no-preference" });
});

test("desktop real match: play a spell, resolve, pass Focus in a Showdown and end the turn through the Center button", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop Center play");
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await startMatch(page, { deck: "akali", seed: 6, skipAnimation: true });
  const band = page.locator(BAND);
  const action = band.locator(ACTION);
  await expect(band).toBeVisible();

  // Turn 1: unit to Base, end the turn with the Center End Turn.
  await playFromHand(page, "Entrenched Boar");
  await answer(page, false);
  await expect(action).toHaveText("End Turn");
  await action.click();
  await expect.poll(() => turnNumber(page)).toBe(2);

  // Turn 2: move to Abandoned Hall (Showdown), pass Focus with the Center button.
  await page
    .getByRole("button", { name: /^Move Entrenched Boar/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Move here: Abandoned Hall" }).click();
  await expect(band).toHaveAttribute("data-state", "showdown");
  await expect(action).toHaveText("Pass Focus");
  await action.click();

  // Play Falling Star from hand; answer the optional prompt and resolve the chain
  // through the Center Resolve button (passChain clicks the one chain-action).
  await playFromHand(page, "Falling Star");
  const decision = page.getByTestId("decision");
  if (await decision.isVisible().catch(() => false)) await answer(page, true);
  await passChain(page);
  await expect(action).toHaveText("End Turn");

  // Finish the turn through the Center button.
  await endTurn(page);
  expect(await turnNumber(page)).toBeGreaterThanOrEqual(3);
});

test("desktop real match: switching to Classic mid-match survives a reload and continues in Classic", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop preference");
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await startMatch(page, { deck: "akali", seed: 6, skipAnimation: true });
  await expect(page.locator(BAND)).toBeVisible();
  await openSetup(page);
  await page
    .getByTestId("main-button-settings")
    .getByRole("radio", { name: /^Classic/ })
    .check();
  await expect(page.getByTestId("match-table")).toHaveAttribute("data-main-button", "classic");
  await closeSetup(page);
  await expect(page.locator(BAND)).toHaveCount(0);
  await expect(page.locator(ACTION)).toHaveAttribute("data-place", "column");

  await page.reload();
  await expect(page.getByTestId("match-table")).toHaveAttribute("data-main-button", "classic");
  await expect(page.locator(BAND)).toHaveCount(0);
  await expect(page.locator(ACTION)).toBeVisible();
  await expect(page.locator(ACTION)).toHaveText("End Turn");
  await expect(
    chainAction(page).locator("xpath=ancestor::*[@data-area='turn-actions']"),
  ).toHaveCount(1);
  await endTurn(page);
  await expect.poll(() => turnNumber(page)).toBeGreaterThan(1);
});

test("desktop: the target arrow stays on the Chain card and on the target after a resize", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === "mobile", "Center is desktop only");
  await page.setViewportSize({ width: 1440, height: 900 });
  await startMatch(page, { deck: "azir", seed: 1, skipAnimation: true });
  await endTurn(page);
  await page.getByRole("checkbox", { name: "Auto resolve" }).uncheck();
  await playFromHand(page, "Clockwork Keeper");
  await answer(page, false);
  await playFromHand(page, "Block");
  await page.locator('[data-pick="eligible"]').first().click();
  await expect(page.getByTestId("target-arrow")).toBeVisible();

  // How far the arc starts from the visible Chain card, and whether its head is on the target.
  const drift = () =>
    page.evaluate(() => {
      const group = document.querySelector('[data-testid="target-arrow"] g')!;
      const line = group.querySelectorAll("path")[1]!;
      const from = line.getPointAtLength(0);
      const to = line.getPointAtLength(line.getTotalLength());
      const rect = (selector: string) =>
        [...document.querySelectorAll(selector)]
          .map((element) => element.getBoundingClientRect())
          .find((box) => box.width > 1 && box.height > 1)!;
      const away = (point: DOMPoint, box: DOMRect) =>
        Math.round(
          Math.hypot(
            Math.max(box.left - point.x, 0, point.x - box.right),
            Math.max(box.top - point.y, 0, point.y - box.bottom),
          ),
        );
      const source = rect("[data-chain-source]");
      const target = rect(`[data-card-id="${group.getAttribute("data-target-id")}"]`);
      return { source: away(from, source), target: away(to, target) };
    });
  for (const size of [
    { width: 1440, height: 900 },
    { width: 1280, height: 720 },
    { width: 1920, height: 1080 },
    { width: 1366, height: 768 },
  ]) {
    await page.setViewportSize(size);
    await expect.poll(drift, { message: `${size.width}x${size.height}` }).toEqual({
      source: 0,
      target: 0,
    });
  }
});
