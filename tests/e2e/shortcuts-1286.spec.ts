import { expect, test, type Page } from "@playwright/test";
import { turnNumber } from "../../scripts/play/driver";
import { closeSetup, openSetup, useClassicMainButton, waitForBoard } from "./helpers";

// #1286: keyboard shortcuts and their hints. Scenarios keep the rules deterministic;
// the real-match proof is in tests/e2e/real-play/shortcuts-1286.spec.ts.

const action = (page: Page) => page.getByTestId("chain-action");
const decision = (page: Page) => page.getByTestId("decision");
const table = (page: Page) => page.getByTestId("match-table");

async function focusTable(page: Page): Promise<void> {
  await table(page).focus();
}

async function setTheme(page: Page, theme: "dark" | "light"): Promise<void> {
  await page.evaluate((next) => {
    document.documentElement.setAttribute("data-theme", next);
    try {
      window.localStorage.setItem("riftbound.theme", next);
    } catch {
      // storage blocked: the attribute still fixes the theme
    }
  }, theme);
  await page.waitForTimeout(30);
}

async function hintMetrics(page: Page): Promise<{
  readonly width: number;
  readonly height: number;
  readonly cssWidth: number;
  readonly cssHeight: number;
  readonly keyDisplay: string;
  readonly keyWidth: number;
  readonly keyHeight: number;
  readonly keyInside: boolean;
  readonly textWidth: number;
  readonly textInside: boolean;
  readonly ordered: boolean;
  readonly borderColor: string;
  readonly color: string;
  readonly borderWidth: string;
  readonly borderRadius: string;
  readonly fontSize: string;
  readonly fontWeight: string;
  readonly fontFamily: string;
  readonly opacity: string;
  readonly pseudo: string;
  readonly key: string;
}> {
  return page.evaluate(() => {
    const button = document.querySelector<HTMLButtonElement>('[data-testid="chain-action"]')!;
    const kbd = button.querySelector<HTMLElement>("kbd[data-shortcut-key]")!;
    const b = button.getBoundingClientRect();
    const k = kbd.getBoundingClientRect();
    const s = getComputedStyle(kbd);
    const buttonStyle = getComputedStyle(button);
    const before = getComputedStyle(kbd, "::before");
    const textNode = [...button.childNodes].find(
      (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== "",
    )!;
    const range = document.createRange();
    range.selectNodeContents(textNode);
    const t = range.getBoundingClientRect();
    return {
      width: Math.round(b.width * 10) / 10,
      height: Math.round(b.height * 10) / 10,
      cssWidth: parseFloat(buttonStyle.width),
      cssHeight: parseFloat(buttonStyle.height),
      keyDisplay: s.display,
      keyWidth: k.width,
      keyHeight: k.height,
      keyInside:
        k.left >= b.left - 1 &&
        k.right <= b.right + 1 &&
        k.top >= b.top - 1 &&
        k.bottom <= b.bottom + 1,
      textWidth: t.width,
      textInside:
        t.left >= b.left - 1 &&
        t.right <= b.right + 1 &&
        t.top >= b.top - 1 &&
        t.bottom <= b.bottom + 1,
      ordered: t.right <= k.left + 1 && k.left <= b.right && t.left >= b.left,
      borderColor: s.borderTopColor,
      color: s.color,
      borderWidth: s.borderTopWidth,
      borderRadius: s.borderTopLeftRadius,
      fontSize: s.fontSize,
      fontWeight: s.fontWeight,
      fontFamily: s.fontFamily,
      opacity: s.opacity,
      pseudo: before.content,
      key: kbd.dataset.key ?? "",
    };
  });
}

test("desktop: key hints follow the kbd rule, fit inside the 200x48 band and survive themes and viewports", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop hints");
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });

  // The longest label: Showdown asks for Pass Focus, key Space.
  await page.goto("/practice?scenario=showdown");
  await expect(table(page)).toBeVisible();
  await expect(action(page)).toHaveText("Pass Focus");
  const keyNode = action(page).locator("kbd[data-shortcut-key]");
  await expect(keyNode).toBeVisible();
  await expect(keyNode).toHaveAttribute("data-shortcut-key", "main");
  await expect(keyNode).toHaveAttribute("data-key", "Space");
  await expect(action(page)).toHaveAttribute("aria-keyshortcuts", "Space");

  for (const viewport of [
    { width: 1280, height: 720 },
    { width: 1440, height: 900 },
    { width: 2560, height: 1300 },
  ]) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(160);
    for (const theme of ["dark", "light"] as const) {
      await setTheme(page, theme);
      const m = await hintMetrics(page);
      const label = `Pass Focus ${viewport.width}x${viewport.height} ${theme}`;
      expect(m.cssWidth, `${label}: button width`).toBeCloseTo(200, 0);
      expect(m.cssHeight, `${label}: button height`).toBeCloseTo(48, 0);
      expect(m.keyDisplay, `${label}: key shown on mouse/keyboard`).toMatch(/^(inline-)?flex$/);
      expect(m.keyWidth, `${label}: key has a box`).toBeGreaterThan(10);
      expect(m.keyHeight, `${label}: key has a box`).toBeGreaterThan(10);
      expect(m.keyInside, `${label}: key inside button`).toBe(true);
      expect(m.textWidth, `${label}: text has a box`).toBeGreaterThan(20);
      expect(m.textInside, `${label}: longest label not cut`).toBe(true);
      expect(m.ordered, `${label}: text then key, no overlap`).toBe(true);
      expect(m.borderWidth, `${label}: 1px currentColor border`).toBe("1px");
      expect(m.borderColor, `${label}: border uses currentColor`).toBe(m.color);
      expect(m.borderRadius, `${label}: 4px radius`).toBe("4px");
      expect(m.fontSize, `${label}: 12px mono`).toBe("12px");
      expect(m.fontWeight, `${label}: 600`).toBe("600");
      expect(m.fontFamily, `${label}: JetBrains Mono`).toContain("JetBrains Mono");
      expect(m.opacity, `${label}: opacity .75`).toBe("0.75");
      expect(m.pseudo, `${label}: key label`).toContain("Space");
      expect(m.key, `${label}: data key`).toBe("Space");
    }
  }
  await setTheme(page, "dark");

  // The other buttons: End Turn (E), Confirm (Enter), numbered options (1/2), Undo (Z).
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/practice?scenario=main-phase");
  await expect(action(page)).toHaveText("End Turn");
  await expect(action(page).locator("kbd[data-shortcut-key]")).toHaveAttribute("data-key", "E");
  await expect(action(page)).toHaveAttribute("aria-keyshortcuts", "E");
  const undo = page.getByTestId("match-header").getByRole("button", { name: "Undo", exact: true });
  await expect(undo).toHaveAccessibleName("Undo");
  await expect(undo).toHaveAttribute("title", /Z/);
  await expect(undo).toHaveAttribute("aria-keyshortcuts", /Z/);
  await expect(undo.locator("kbd[data-shortcut-key]")).toHaveCount(0);
  const redo = page.getByTestId("match-header").getByRole("button", { name: "Redo", exact: true });
  await expect(redo).toHaveAccessibleName("Redo");
  await expect(redo).toHaveAttribute("title", /Shift\+Z/);
  await expect(redo).toHaveAttribute("aria-keyshortcuts", /Shift\+Z/);
  await expect(redo.locator("kbd[data-shortcut-key]")).toHaveCount(0);

  await page.goto("/practice?scenario=decision-yes-no");
  await expect(decision(page)).toBeVisible();
  const yes = decision(page).locator('[data-shortcut-option="1"]');
  const no = decision(page).locator('[data-shortcut-option="2"]');
  await expect(yes.locator("kbd[data-shortcut-key]")).toHaveAttribute("data-key", "1");
  await expect(no.locator("kbd[data-shortcut-key]")).toHaveAttribute("data-key", "2");
  await expect(yes).toHaveAccessibleName("Yes");
  await expect(no).toHaveAccessibleName("No");

  await page.goto("/practice?scenario=decision-choose-objects");
  const confirm = decision(page).locator('[data-shortcut="confirm"]');
  await expect(confirm.locator("kbd[data-shortcut-key]")).toHaveAttribute("data-key", "Enter");
  await expect(confirm).toHaveAccessibleName("Confirm");
  await expect(confirm).toHaveAttribute("aria-keyshortcuts", "Enter");

  // Classic position keeps the hint on its own button, without clipping.
  await page.goto("/about:blank");
  await useClassicMainButton(page);
  await page.goto("/practice?scenario=spell-on-chain");
  await expect(action(page)).toHaveText("Resolve");
  await expect(action(page).locator("kbd[data-shortcut-key]")).toHaveAttribute("data-key", "Space");
  const classic = await action(page).evaluate((element) => {
    const button = element as HTMLButtonElement;
    const kbd = button.querySelector<HTMLElement>("kbd")!;
    const b = button.getBoundingClientRect();
    const k = kbd.getBoundingClientRect();
    const textNode = [...button.childNodes].find(
      (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== "",
    )!;
    const range = document.createRange();
    range.selectNodeContents(textNode);
    const t = range.getBoundingClientRect();
    return {
      display: getComputedStyle(kbd).display,
      inside:
        k.left >= b.left - 1 &&
        k.right <= b.right + 1 &&
        t.left >= b.left - 1 &&
        t.right <= b.right + 1,
      ordered: t.right <= k.left + 1,
    };
  });
  expect(classic.display).toMatch(/^(inline-)?flex$/);
  expect(classic.inside).toBe(true);
  expect(classic.ordered).toBe(true);
});

test("mobile: key hints are hidden on touch and the phone board stays identical", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "touch layout");
  test.setTimeout(120_000);
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 844, height: 390 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto("/practice?scenario=spell-on-chain");
    await expect(table(page)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Keyboard shortcuts", exact: true }),
    ).toBeHidden();
    await expect(action(page)).toHaveText("Resolve");
    await expect(action(page).locator("kbd[data-shortcut-key]")).toHaveCount(1);
    const hidden = await action(page)
      .locator("kbd[data-shortcut-key]")
      .evaluate((element) => {
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return { display: style.display, width: rect.width, height: rect.height };
      });
    expect(hidden.display, `${viewport.width}x${viewport.height}: hint hidden on touch`).toBe(
      "none",
    );
    expect(hidden.width).toBe(0);
    expect(hidden.height).toBe(0);
    const scroll = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      height: document.documentElement.scrollHeight,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
    }));
    expect(scroll.width).toBeLessThanOrEqual(scroll.innerWidth);
    expect(scroll.height).toBeLessThanOrEqual(scroll.innerHeight);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/practice?scenario=decision-yes-no");
  await expect(decision(page)).toBeVisible();
  const visibleKeys = await page
    .locator("button kbd[data-shortcut-key]")
    .evaluateAll(
      (nodes) => nodes.filter((node) => getComputedStyle(node).display !== "none").length,
    );
  expect(visibleKeys, "no key hint on a touch decision").toBe(0);
});

test("desktop: Space resolves, never ends the turn, E ends the turn, and legal-only", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop shortcuts");
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.goto("/practice?scenario=spell-on-chain");
  await expect(table(page)).toBeVisible();
  await waitForBoard(page);
  await focusTable(page);
  const seqBefore = Number(await table(page).getAttribute("data-seq"));
  await page.keyboard.press("Space");
  await expect
    .poll(async () => Number(await table(page).getAttribute("data-seq")))
    .toBeGreaterThan(seqBefore);
  // Hot-seat follows Priority and the band locks 500ms after the action changes.
  await expect(action(page)).not.toHaveAttribute("data-locked", "true", { timeout: 3_000 });
  await page.keyboard.press("Space");
  await expect(action(page)).toHaveText("End Turn", { timeout: 3_000 });

  await page.goto("/practice?scenario=main-phase");
  await expect(table(page)).toBeVisible();
  await waitForBoard(page);
  await focusTable(page);
  const turnBefore = await turnNumber(page);
  const seqMain = Number(await table(page).getAttribute("data-seq"));
  await page.keyboard.press("Space");
  await page.waitForTimeout(150);
  expect(await turnNumber(page), "Space never takes End Turn").toBe(turnBefore);
  expect(Number(await table(page).getAttribute("data-seq"))).toBe(seqMain);
  await page.keyboard.press("e");
  await expect
    .poll(async () => Number(await table(page).getAttribute("data-seq")))
    .toBeGreaterThan(seqMain);
  // Hot-seat follows the turn to Player 2; both seats' first turn read "Turn 1".
  await expect(page.getByTestId("active-seat")).toContainText("Player 2");
});

test("desktop: decision numbers, Enter confirms, M folds/reopens and ? shows the single table", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop shortcuts");
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.goto("/practice?scenario=decision-choose-objects");
  await expect(decision(page)).toContainText("exhaust up to 2 units");
  await expect(decision(page).locator("h2")).toBeFocused();
  await page.keyboard.press("1");
  await expect(decision(page).getByTestId("objects-counter")).toHaveText("1 of up to 2 chosen");
  await page.keyboard.press("2");
  await expect(decision(page).getByTestId("objects-counter")).toHaveText("2 of up to 2 chosen");
  await page.keyboard.press("Enter");
  await expect(decision(page)).toContainText("No decision pending.");

  await page.goto("/practice?scenario=decision-yes-no");
  await expect(decision(page)).toBeVisible();
  await page.keyboard.press("2");
  await expect(decision(page)).toContainText("No decision pending.");
  await page.goto("/practice?scenario=decision-yes-no");
  await expect(decision(page)).toBeVisible();
  await page.keyboard.press("1");
  await expect(decision(page)).toContainText("No decision pending.");

  await page.goto("/practice?scenario=decision-choose-objects");
  await expect(decision(page)).toBeVisible();
  await page.keyboard.press("m");
  await expect(page.getByTestId("decision-layer")).toHaveCount(0);
  await expect(decision(page)).toHaveAttribute("data-collapsed", "true");
  await page.keyboard.press("m");
  await expect(page.getByTestId("decision-layer")).toBeVisible();

  await page.goto("/practice?scenario=main-phase");
  await expect(table(page)).toBeVisible();
  await waitForBoard(page);
  await focusTable(page);
  const seq = Number(await table(page).getAttribute("data-seq"));
  await page.keyboard.press("Shift+Slash");
  const dialog = page.getByTestId("shortcuts-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("[data-shortcut-row]")).toHaveCount(8);
  for (const text of [
    "Resolve, Pass or Pass Focus (the main action, never End Turn)",
    "End Turn",
    "Confirm the open decision",
    "Choose an option (Yes is 1, No is 2)",
    "Minimize or reopen the Decision",
  ]) {
    await expect(dialog).toContainText(text);
  }
  await page.keyboard.press("e");
  await page.waitForTimeout(100);
  expect(await turnNumber(page)).toBe(1);
  expect(Number(await table(page).getAttribute("data-seq"))).toBe(seq);
  await page.keyboard.press("Shift+Slash");
  await expect(dialog).toHaveCount(0);
  await page.keyboard.press("Shift+Slash");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("desktop: Setup, Leave confirmation and Report a bug block the match keys", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop shortcuts");
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/practice?scenario=main-phase");
  await expect(table(page)).toBeVisible();
  await waitForBoard(page);
  await focusTable(page);
  const seq = Number(await table(page).getAttribute("data-seq"));

  await openSetup(page);
  await page.keyboard.press("e");
  await page.waitForTimeout(120);
  expect(await turnNumber(page)).toBe(1);
  expect(Number(await table(page).getAttribute("data-seq"))).toBe(seq);
  await closeSetup(page);

  await page.getByTestId("bug-report-panel-button").click();
  await expect(page.getByRole("dialog", { name: "Report a bug" })).toBeVisible();
  await page.keyboard.press("e");
  await page.waitForTimeout(120);
  expect(Number(await table(page).getAttribute("data-seq"))).toBe(seq);
  await page.getByRole("button", { name: "Close dialog" }).click();
  await expect(page.getByRole("dialog", { name: "Report a bug" })).toHaveCount(0);

  await page.getByTestId("match-table").locator('a[href="/play"]').first().click();
  const leave = page.getByTestId("abandon-confirm");
  await expect(leave).toBeVisible();
  await page.keyboard.press("e");
  await page.waitForTimeout(120);
  expect(Number(await table(page).getAttribute("data-seq"))).toBe(seq);
  await leave.getByRole("button", { name: "Keep playing" }).click();
});

test("desktop: clicking Resolve until End Turn then Space never ends the turn", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop shortcuts");
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/practice?scenario=spell-on-chain");
  await expect(table(page)).toBeVisible();
  await waitForBoard(page);
  const button = action(page);
  await expect(button).toHaveText("Resolve");
  for (let attempt = 0; attempt < 4; attempt += 1) {
    if ((await button.textContent())?.trim() === "End Turn") break;
    await expect(button).not.toHaveAttribute("data-locked", "true", { timeout: 3_000 });
    await button.click();
  }
  await expect(button).toHaveText("End Turn");
  await expect(button).not.toHaveAttribute("data-locked", "true", { timeout: 3_000 });
  await expect(button).toBeFocused();
  const turnBefore = await turnNumber(page);
  const seqBefore = Number(await table(page).getAttribute("data-seq"));
  await page.keyboard.press("Space");
  await page.waitForTimeout(150);
  await expect(button).toHaveText("End Turn");
  expect(await turnNumber(page), "Space never takes End Turn after a mouse click").toBe(turnBefore);
  expect(Number(await table(page).getAttribute("data-seq"))).toBe(seqBefore);
});

test("desktop: a checkbox clicked with the mouse stays as it is when Space resolves the chain", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop shortcuts");
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  // Auto resolve Off (#1296) so the spell waits for Space.
  await page.addInitScript(() =>
    window.localStorage.setItem("riftbound.autoResolveTriggers", "off"),
  );
  await page.goto("/practice?scenario=main-phase&vs=bot&level=facil");
  await expect(table(page)).toBeVisible();
  await waitForBoard(page);
  const toggle = page.getByTestId("bot-speed-toggle");
  const card = page
    .getByRole("list", { name: "Cards in your hand" })
    .getByRole("button", { name: /^Select a-spell,/ })
    .first();
  await expect(card).toBeEnabled();
  await card.click();
  await page.getByRole("button", { name: /^Auto pay for a-spell$/ }).click();
  // The checkbox keeps the focus while the chain still holds the spell.
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expect(toggle).toBeFocused();
  const button = action(page);
  await expect(button).toHaveText("Resolve");
  await expect(button).not.toHaveAttribute("data-locked", "true", { timeout: 3_000 });
  await expect(toggle).toBeFocused();
  const seqBefore = Number(await table(page).getAttribute("data-seq"));
  await page.keyboard.press("Space");
  await expect
    .poll(async () => Number(await table(page).getAttribute("data-seq")))
    .toBeGreaterThan(seqBefore);
  await expect(toggle).toBeChecked();
  await expect(toggle).toBeFocused();
});

test("desktop: Tab to a button then Space activates only that button, once", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop shortcuts");
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/practice?scenario=decision-yes-no");
  await expect(decision(page)).toBeVisible();
  const no = decision(page).getByRole("button", { name: "No", exact: true });
  for (let step = 0; step < 20; step += 1) {
    if (await no.evaluate((element) => element === document.activeElement)) break;
    await page.keyboard.press("Tab");
  }
  await expect(no).toBeFocused();
  const seqBefore = Number(await table(page).getAttribute("data-seq"));
  await page.keyboard.press("Space");
  await expect(decision(page)).toContainText("No decision pending.");
  await expect
    .poll(async () => Number(await table(page).getAttribute("data-seq")))
    .toBe(seqBefore + 1);
});

test("desktop: Space during the 500ms Center band lock does nothing", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop shortcuts");
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/practice?scenario=spell-on-chain");
  await expect(table(page)).toBeVisible();
  await waitForBoard(page);
  const button = action(page);
  await expect(button).toHaveText("Resolve");
  await button.click();
  await expect(button).toHaveAttribute("data-locked", "true");
  await expect(button).toHaveAttribute("data-kind", /^(passPriority|passFocus)$/);
  await expect(button).toBeFocused();
  const seqBefore = Number(await table(page).getAttribute("data-seq"));
  await page.keyboard.press("Space");
  await page.waitForTimeout(150);
  expect(Number(await table(page).getAttribute("data-seq")), "Space respects the lock").toBe(
    seqBefore,
  );
});

test("desktop: without a decision, programmatic focus on a card button and Enter opens the card", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop shortcuts");
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/practice?scenario=main-phase");
  await expect(table(page)).toBeVisible();
  await waitForBoard(page);
  const card = page
    .getByTestId("match-table")
    .getByRole("button", { name: /^View / })
    .first();
  await expect(card).toBeVisible();
  await card.focus();
  await expect(card).toBeFocused();
  await expect(page.getByTestId("card-preview-backdrop")).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("card-preview-backdrop")).toBeVisible();
});

test("desktop: a repeated Enter keydown on a focused End Turn does not end the turn", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop shortcuts");
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/practice?scenario=main-phase");
  await expect(table(page)).toBeVisible();
  await waitForBoard(page);
  const button = action(page);
  await expect(button).toHaveText("End Turn");
  await button.focus();
  await expect(button).toBeFocused();
  const turnBefore = await turnNumber(page);
  const seqBefore = Number(await table(page).getAttribute("data-seq"));
  const prevented = await button.evaluate((element) => {
    const event = new KeyboardEvent("keydown", {
      key: "Enter",
      code: "Enter",
      bubbles: true,
      cancelable: true,
      repeat: true,
    });
    element.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(prevented, "held Enter on End Turn is prevented").toBe(true);
  await page.waitForTimeout(150);
  expect(await turnNumber(page), "held Enter does not end the turn").toBe(turnBefore);
  expect(Number(await table(page).getAttribute("data-seq"))).toBe(seqBefore);
});

test("desktop: a fresh Enter on a focused End Turn ends the turn", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop shortcuts");
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/practice?scenario=main-phase");
  await expect(table(page)).toBeVisible();
  await waitForBoard(page);
  const button = action(page);
  await expect(button).toHaveText("End Turn");
  await button.focus();
  await expect(button).toBeFocused();
  const seqBefore = Number(await table(page).getAttribute("data-seq"));
  await page.keyboard.press("Enter");
  await expect
    .poll(async () => Number(await table(page).getAttribute("data-seq")))
    .toBeGreaterThan(seqBefore);
  await expect(page.getByTestId("active-seat")).toContainText("Player 2");
});

test("desktop: Keyboard shortcuts entry fits the panel with 999 / 999 and the ? badges stay inside the dialog", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop shortcuts");
  test.setTimeout(120_000);
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 1280, height: 720 },
  ]) {
    const at = `${viewport.width}x${viewport.height}`;
    await page.setViewportSize(viewport);
    await page.goto("/practice?scenario=occupied-battlefield");
    await expect(table(page)).toBeVisible();
    await waitForBoard(page);
    const entry = page.getByRole("button", { name: "Keyboard shortcuts", exact: true });
    await expect(entry, `${at}: entry visible on desktop`).toBeVisible();

    const measured = await page.evaluate(() => {
      const header = document.querySelector<HTMLElement>('[data-testid="match-header"]')!;
      const panel = document.querySelector<HTMLElement>('[data-area="panel"]')!;
      const position = document.querySelector<HTMLElement>('[data-testid="history-position"]')!;
      position.textContent = "999 / 999";
      const find = (selector: string, label: string): HTMLElement => {
        const element = header.querySelector<HTMLElement>(selector);
        if (element === null) throw new Error(`missing ${label}`);
        return element;
      };
      const elements = [
        ["Undo", find('button[aria-label="Undo"]', "Undo")],
        ["History", find('[data-testid="history-toggle"]', "History")],
        ["Redo", find('button[aria-label="Redo"]', "Redo")],
        ["Help", find('button[aria-label="Help"]', "Help")],
        [
          "Keyboard shortcuts",
          find('button[aria-label="Keyboard shortcuts"]', "Keyboard shortcuts"),
        ],
        ["Setup", find('[data-testid="setup-toggle"]', "Setup")],
        ["Concede", find('button[aria-label="Concede"]', "Concede")],
      ] as const;
      const box = (element: HTMLElement) => {
        const rect = element.getBoundingClientRect();
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      };
      return {
        header: box(header),
        panel: box(panel),
        controls: elements.map(([name, element]) => ({ name, box: box(element) })),
        counter: {
          text: position.textContent,
          scrollWidth: position.scrollWidth,
          clientWidth: position.clientWidth,
        },
        scroll: {
          sh: document.documentElement.scrollHeight,
          sw: document.documentElement.scrollWidth,
          ih: innerHeight,
          iw: innerWidth,
        },
      };
    });

    const overlaps = (
      a: { x: number; y: number; width: number; height: number },
      b: { x: number; y: number; width: number; height: number },
    ) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    for (let i = 0; i < measured.controls.length; i += 1) {
      for (let j = i + 1; j < measured.controls.length; j += 1) {
        const a = measured.controls[i]!;
        const b = measured.controls[j]!;
        expect(overlaps(a.box, b.box), `${at}: ${a.name} and ${b.name} do not overlap`).toBe(false);
      }
    }
    for (const control of measured.controls) {
      expect(control.box.x, `${at}: ${control.name} left`).toBeGreaterThanOrEqual(
        measured.header.x - 1,
      );
      expect(control.box.x + control.box.width, `${at}: ${control.name} right`).toBeLessThanOrEqual(
        measured.header.x + measured.header.width + 1,
      );
      expect(control.box.y, `${at}: ${control.name} top`).toBeGreaterThanOrEqual(
        measured.panel.y - 1,
      );
      expect(
        control.box.y + control.box.height,
        `${at}: ${control.name} bottom`,
      ).toBeLessThanOrEqual(measured.panel.y + measured.panel.height + 1);
    }
    expect(measured.counter.text).toBe("999 / 999");
    expect(measured.counter.scrollWidth, `${at}: counter not clipped`).toBeLessThanOrEqual(
      measured.counter.clientWidth,
    );
    expect(measured.scroll.sh, `${at}: no vertical scroll`).toBeLessThanOrEqual(measured.scroll.ih);
    expect(measured.scroll.sw, `${at}: no horizontal scroll`).toBeLessThanOrEqual(
      measured.scroll.iw,
    );

    await entry.click();
    const dialog = page.getByTestId("shortcuts-dialog");
    await expect(dialog).toBeVisible();
    const audit = await dialog.evaluate((element) => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      const left = rect.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
      const right =
        rect.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight);
      const top = rect.top + parseFloat(style.borderTopWidth) + parseFloat(style.paddingTop);
      const bottom =
        rect.bottom - parseFloat(style.borderBottomWidth) - parseFloat(style.paddingBottom);
      const badges = [...element.querySelectorAll("kbd")].map((badge) => {
        const box = badge.getBoundingClientRect();
        return {
          text: badge.textContent ?? "",
          left: box.left,
          right: box.right,
          top: box.top,
          bottom: box.bottom,
        };
      });
      const redo = element.querySelector<HTMLElement>('[data-shortcut-row="redo"]')!;
      return {
        inside: { left, right, top, bottom },
        badges,
        redoBadges: [...redo.querySelectorAll("kbd")].map((badge) => badge.textContent ?? ""),
        redoText: redo.textContent ?? "",
      };
    });
    expect(audit.redoBadges, `${at}: one badge per redo alternative`).toEqual([
      "Shift+Z",
      "Ctrl/Cmd+Shift+Z",
    ]);
    expect(audit.redoText, `${at}: "or" stays outside the badges`).toContain(
      "Shift+Z or Ctrl/Cmd+Shift+Z",
    );
    for (const badge of audit.badges) {
      expect(badge.left, `${at}: ${badge.text} inside dialog left`).toBeGreaterThanOrEqual(
        audit.inside.left - 1,
      );
      expect(badge.right, `${at}: ${badge.text} inside dialog right`).toBeLessThanOrEqual(
        audit.inside.right + 1,
      );
      expect(badge.top, `${at}: ${badge.text} inside dialog top`).toBeGreaterThanOrEqual(
        audit.inside.top - 1,
      );
      expect(badge.bottom, `${at}: ${badge.text} inside dialog bottom`).toBeLessThanOrEqual(
        audit.inside.bottom + 1,
      );
    }
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  }
});
