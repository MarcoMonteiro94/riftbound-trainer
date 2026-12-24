import { expect, test, type Page } from "@playwright/test";
import { answer, playFromHand, startMatch, turnNumber } from "../../scripts/play/driver";
import { closeSetup, openSetup, waitForBoard } from "./helpers";
import { IDLE_BOT_DECK } from "./real-play/decks";

// #1295: the five main-button positions from the approved prototype on the
// desktop and the phone: Center (band on desktop, card on phones), Side column,
// Beside the hand, Click the table and Classic unchanged. Covers the full-board
// matrix (no scroll, one action, target sizes, no cover), real matches per
// position, the click-the-table rules, the shared 500ms lock, shortcuts and
// the Setup group on both devices.

const STORAGE_KEY = "riftbound.mainButtonPosition";
const POSITIONS = ["center", "side", "hand", "table", "classic"] as const;
type Position = (typeof POSITIONS)[number];

const DESKTOP_VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 2560, height: 1300 },
] as const;
const PHONE_VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 844, height: 390 },
] as const;

const chainAction = (page: Page) => page.getByTestId("chain-action");

async function setStoredPosition(page: Page, position: Position): Promise<void> {
  await page.addInitScript(
    ({ key, value }) => {
      try {
        window.localStorage.setItem(key, value);
      } catch {
        // storage blocked: the default applies
      }
    },
    { key: STORAGE_KEY, value: position },
  );
}

async function storeAndReload(page: Page, position: Position): Promise<void> {
  await page.evaluate(({ key, value }) => window.localStorage.setItem(key, value), {
    key: STORAGE_KEY,
    value: position,
  });
  await page.reload();
  await expect(page.getByTestId("match-table")).toBeVisible();
  await waitForBoard(page);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.querySelector('[data-testid="chain-action"]')?.getAttribute("data-locked") !==
          "true",
      ),
    )
    .toBe(true);
}

interface ActionInfo {
  readonly place: string | null;
  readonly kind: string | null;
  readonly text: string;
  readonly label: string | null;
  readonly locked: boolean;
  readonly disabled: boolean;
  readonly tag: string | null;
}

async function actionInfo(page: Page): Promise<ActionInfo> {
  return chainAction(page).evaluate((element) => {
    const button = element as HTMLButtonElement;
    return {
      place: button.getAttribute("data-place"),
      kind: button.getAttribute("data-kind"),
      text: (button.textContent ?? "").trim(),
      label: button.getAttribute("aria-label"),
      locked: button.getAttribute("data-locked") === "true",
      disabled:
        button.disabled ||
        button.getAttribute("aria-disabled") === "true" ||
        button.getAttribute("data-locked") === "true",
      tag: button.tagName,
    };
  });
}

async function waitAction(page: Page, expected: string): Promise<void> {
  await expect
    .poll(
      async () => {
        const info = await actionInfo(page);
        if (info.disabled) return null;
        const name = info.label ?? info.text;
        return name === expected ? name : null;
      },
      { timeout: 30_000, message: `action ${expected}` },
    )
    .toBe(expected);
}

/** The empty battlefield point where the click-table action answers. */
async function emptyTablePoint(page: Page): Promise<{ x: number; y: number }> {
  const point = await page.evaluate(() => {
    const action = document.querySelector<HTMLElement>('[data-testid="chain-action"]');
    const zone = document.querySelector<HTMLElement>('[data-area="battlefields"]');
    if (action === null || zone === null) return null;
    const box = zone.getBoundingClientRect();
    for (let row = 1; row < 24; row += 1) {
      for (let col = 1; col < 36; col += 1) {
        const x = box.left + (box.width * col) / 36;
        const y = box.top + (box.height * row) / 24;
        const top = document.elementFromPoint(x, y);
        if (top !== null && (top === action || action.contains(top))) return { x, y };
      }
    }
    return null;
  });
  expect(point, "an empty spot on the battlefields").not.toBeNull();
  return point!;
}

async function clickAction(page: Page): Promise<void> {
  const info = await actionInfo(page);
  if (info.place === "table" && info.kind !== "endTurn") {
    const point = await emptyTablePoint(page);
    await page.mouse.click(point.x, point.y);
    return;
  }
  await chainAction(page).click();
}

test("Setup offers the five positions on this device, applies live and persists", async ({
  page,
}, testInfo) => {
  const desktop = testInfo.project.name === "desktop";
  await page.goto("/practice?scenario=spell-on-chain");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await openSetup(page);
  const settings = page.getByTestId("main-button-settings");
  await expect(settings).toBeVisible();
  await expect(settings.getByRole("radio")).toHaveCount(5);
  await expect(settings).toContainText("Default");
  await expect(settings.getByRole("radio", { name: /^Center/ })).toBeChecked({ checked: desktop });
  await expect(settings.getByRole("radio", { name: /^Classic/ })).toBeChecked({
    checked: !desktop,
  });
  await expect(settings).toContainText(desktop ? "Click the table" : "Tap the table");
  await expect(settings).toContainText(
    desktop
      ? "Between the battlefields and your zone."
      : "Resolve and Pass Focus on the right, End Turn on the left.",
  );

  await settings.getByRole("radio", { name: /^Beside the hand/ }).check();
  await expect(page.getByTestId("match-table")).toHaveAttribute("data-main-button", "hand");
  await expect(chainAction(page)).toHaveAttribute("data-place", "hand");
  await expect(settings).toContainText(
    desktop ? "To the right of your hand." : "Above your hand, on the right.",
  );
  await closeSetup(page);
  await page.reload();
  await expect(page.getByTestId("match-table")).toHaveAttribute("data-main-button", "hand");
  await expect(chainAction(page)).toHaveAttribute("data-place", "hand");
  await openSetup(page);
  await expect(
    page.getByTestId("main-button-settings").getByRole("radio", { name: /^Beside the hand/ }),
  ).toBeChecked();
  await page.getByTestId("main-button-settings").getByRole("radio", { name: /table/i }).check();
  await expect(chainAction(page)).toHaveAttribute("data-place", "table");
});

for (const viewport of [...DESKTOP_VIEWPORTS, ...PHONE_VIEWPORTS]) {
  const phoneLayout = viewport.width < 900 || viewport.height <= 500;
  test(`full board ${viewport.width}x${viewport.height}: every position has one free action and no cover`, async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== (phoneLayout ? "mobile" : "desktop"),
      "viewport belongs to the other project",
    );
    test.setTimeout(420_000);
    await page.setViewportSize(viewport);
    await page.goto("/practice?scenario=main-button-full-1295");
    await expect(page.getByTestId("match-table")).toBeVisible();
    for (const position of POSITIONS) {
      await storeAndReload(page, position);
      const report = await page.evaluate(
        ({ plus, desktopFlag }) => {
          const action = document.querySelector<HTMLElement>('[data-testid="chain-action"]');
          const count = document.querySelectorAll('[data-testid="chain-action"]').length;
          if (action === null) return { count, error: "missing action" };
          const box = action.getBoundingClientRect();
          const place = action.getAttribute("data-place");
          const targets = [
            ...document.querySelectorAll<HTMLElement>(
              '[data-card-id], [data-area="battlefield"] [data-bf-art], [aria-label$="Runes"] button',
            ),
          ].filter(
            (element) =>
              element.getClientRects().length > 0 &&
              !element.matches('[data-area="battlefield"]') &&
              !element.closest('[data-testid="main-action-band"]'),
          );
          const rectOf = (element: Element) => element.getBoundingClientRect();
          const overlaps = (a: DOMRect, b: DOMRect) =>
            Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
            Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
          let overlapped = 0;
          let coveredTargets = 0;
          let emptyHits = 0;
          let centerHitsAction = false;
          if (place === "table") {
            for (const target of targets) {
              const rect = rectOf(target);
              if (rect.width < 1 || rect.height < 1) continue;
              const top = document.elementFromPoint(
                rect.left + rect.width / 2,
                rect.top + rect.height / 2,
              );
              if (top !== null && (top === action || action.contains(top))) coveredTargets += 1;
            }
            const zone = document.querySelector<HTMLElement>('[data-area="battlefields"]');
            if (zone !== null) {
              const zoneBox = zone.getBoundingClientRect();
              for (let row = 0; row < 8; row += 1) {
                for (let col = 0; col < 12; col += 1) {
                  const x = zoneBox.left + 4 + ((zoneBox.width - 8) * (col + 0.5)) / 12;
                  const y = zoneBox.top + 4 + ((zoneBox.height - 8) * (row + 0.5)) / 8;
                  const top = document.elementFromPoint(x, y);
                  if (top !== null && (top === action || action.contains(top))) emptyHits += 1;
                }
              }
            }
          } else {
            for (const target of targets) {
              const rect = rectOf(target);
              if (rect.width < 1 || rect.height < 1) continue;
              if (overlaps(box, rect)) overlapped += 1;
            }
            const center = document.elementFromPoint(
              box.left + box.width / 2,
              box.top + box.height / 2,
            );
            centerHitsAction = center !== null && (center === action || action.contains(center));
          }
          const hint = document.querySelector<HTMLElement>("[data-shortcut-key]");
          const hintDisplay = hint === null ? null : getComputedStyle(hint).display;
          const doc = document.scrollingElement!;
          return {
            count,
            place,
            width: Math.round(box.width),
            height: Math.round(box.height),
            cssHeight: parseFloat(getComputedStyle(action).height) || 0,
            overlapped,
            coveredTargets,
            emptyHits,
            centerHitsAction,
            hintDisplay,
            scrollX: doc.scrollWidth - window.innerWidth,
            scrollY: doc.scrollHeight - window.innerHeight,
            innerWidth: window.innerWidth,
            innerHeight: window.innerHeight,
            plus,
            desktopFlag,
          };
        },
        { plus: position, desktopFlag: !phoneLayout },
      );
      const label = `${position} ${viewport.width}x${viewport.height}`;
      expect(report.count, `${label}: one action`).toBe(1);
      expect(report.scrollX, `${label}: no horizontal scroll`).toBeLessThanOrEqual(0);
      expect(report.scrollY, `${label}: no vertical scroll`).toBeLessThanOrEqual(0);
      expect(report.width, `${label}: inside viewport width`).toBeGreaterThan(0);
      expect(report.width, `${label}: inside viewport width`).toBeLessThanOrEqual(viewport.width);
      if (report.place === "table") {
        expect(report.coveredTargets, `${label}: cards/units/runes stay pickable`).toBe(0);
        expect(report.emptyHits, `${label}: empty battlefield spot resolves`).toBeGreaterThan(0);
      } else {
        expect(report.overlapped, `${label}: action does not cover cards/units/runes/hand`).toBe(0);
        expect(report.centerHitsAction, `${label}: action is free at its center`).toBe(true);
        if (phoneLayout) {
          expect(report.height, `${label}: touch target`).toBeGreaterThanOrEqual(44);
        } else if (position !== "classic") {
          expect(report.cssHeight, `${label}: desktop target height`).toBeGreaterThanOrEqual(44);
        }
      }
      if (!phoneLayout) {
        expect(report.hintDisplay, `${label}: desktop key hint`).not.toBeNull();
        expect(report.hintDisplay, `${label}: desktop key hint`).not.toBe("none");
      } else {
        expect(report.hintDisplay === null || report.hintDisplay === "none").toBe(true);
      }
    }
  });
}

for (const position of POSITIONS) {
  test(`real match ${position}: resolve, pass Focus and end the turn`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(240_000);
    const desktop = testInfo.project.name === "desktop";
    if (desktop) await page.setViewportSize({ width: 1440, height: 900 });
    await setStoredPosition(page, position);
    await startMatch(page, {
      deck: "akali",
      opponent: IDLE_BOT_DECK,
      seed: 6,
      skipAnimation: true,
    });
    await expect(page.getByTestId("match-table")).toHaveAttribute("data-main-button", position);
    await expect(chainAction(page)).toHaveCount(1);

    await playFromHand(page, "Entrenched Boar");
    await answer(page, false);
    await waitAction(page, "End Turn");
    await clickAction(page);
    await expect.poll(() => turnNumber(page), { timeout: 30_000 }).toBeGreaterThanOrEqual(2);

    await page
      .getByRole("button", { name: /^Move Entrenched Boar/ })
      .first()
      .click();
    await page.getByRole("button", { name: "Move here: Abandoned Hall" }).click();
    await waitAction(page, "Pass Focus");
    await clickAction(page);

    await playFromHand(page, "Falling Star");
    const decision = page.getByTestId("decision");
    if (await decision.isVisible().catch(() => false)) await answer(page, true);
    for (let step = 0; step < 16; step += 1) {
      const info = await actionInfo(page);
      const name = info.label ?? info.text;
      if (name === "End Turn" && !info.disabled) break;
      if (!info.disabled && (name === "Resolve" || name === "Pass")) {
        await clickAction(page);
        await page.waitForTimeout(120);
      } else {
        await page.waitForTimeout(100);
      }
    }
    await waitAction(page, "End Turn");
    const before = await turnNumber(page);
    await clickAction(page);
    await expect.poll(() => turnNumber(page), { timeout: 30_000 }).toBeGreaterThan(before);
  });
}

test("click the table: only the empty battlefield resolves; cards, units, art, runes, drags, long presses and modals never do", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  const desktop = testInfo.project.name === "desktop";
  if (desktop) await page.setViewportSize({ width: 1440, height: 900 });
  await setStoredPosition(page, "table");
  await page.goto("/practice?scenario=main-button-full-1295");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await waitForBoard(page);
  await expect.poll(async () => (await actionInfo(page)).locked).toBe(false);
  const seq = () =>
    page.evaluate(() =>
      Number(document.querySelector('[data-testid="match-table"]')?.getAttribute("data-seq")),
    );
  const start = await seq();

  const clickBox = async (selector: string, index = 0) => {
    const box = await page.locator(selector).nth(index).boundingBox();
    expect(box, selector).not.toBeNull();
    await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.waitForTimeout(180);
  };

  // Card in hand and unit on a battlefield: none resolves the action.
  const handBox = await page.locator('[data-area="you"] [data-area="hand"]').boundingBox();
  await page.mouse.click(handBox!.x + handBox!.width / 2, handBox!.y + handBox!.height / 2);
  await page.waitForTimeout(180);
  expect(await seq(), "hand card click").toBe(start);
  await page.keyboard.press("Escape");
  await clickBox('[data-area="battlefield"] [data-card-id]');
  if ((await page.getByTestId("card-preview-backdrop").count()) > 0) {
    expect(await seq(), "unit card click").toBe(start);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("card-preview-backdrop")).toBeHidden();
  }
  expect(await seq(), "unit card click").toBe(start);

  // A rune may activate its own ability, but never resolves the main action.
  const rune = page.locator('[aria-label$="Runes"] button').first();
  if ((await rune.count()) > 0) {
    const runeBox = await rune.boundingBox();
    await page.mouse.click(runeBox!.x + runeBox!.width / 2, runeBox!.y + runeBox!.height / 2);
    await page.waitForTimeout(180);
    const afterRune = await actionInfo(page);
    expect(afterRune.place, "rune click keeps the table action").toBe("table");
    expect(afterRune.kind, "rune click never resolves the chain").toBe("passPriority");
  }

  // A battlefield opens the large card; the preview blocks the table action.
  const baseline = await seq();
  const point = await emptyTablePoint(page);
  const artBox = await page
    .locator('[data-area="battlefield"] [data-bf-art]')
    .first()
    .boundingBox();
  await page.mouse.click(artBox!.x + artBox!.width / 2, artBox!.y + artBox!.height / 2);
  await expect(page.getByTestId("card-preview-backdrop")).toBeVisible();
  expect(await seq(), "battlefield preview click").toBe(baseline);
  await page.mouse.click(point.x, point.y);
  expect(await seq(), "click behind the preview").toBe(baseline);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("card-preview-backdrop")).toBeHidden();

  // Drag and long press on an empty spot never resolve.
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + 24, point.y + 12, { steps: 4 });
  await page.mouse.up();
  expect(await seq(), "drag").toBe(baseline);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.waitForTimeout(620);
  await page.mouse.up();
  expect(await seq(), "long press").toBe(baseline);

  // Setup blocks the click (the desktop board stays visible; phones are inert).
  await openSetup(page);
  if (desktop) {
    await page.mouse.click(point.x, point.y);
  } else {
    await chainAction(page).evaluate((element) => (element as HTMLButtonElement).click());
  }
  expect(await seq(), "click with Setup open").toBe(baseline);
  await closeSetup(page);

  // The accessible button exists with the action name and responds to keyboard.
  const accessible = chainAction(page);
  await expect(accessible).toHaveAttribute("aria-label", "Resolve");
  await accessible.focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => seq()).toBeGreaterThan(baseline);
});

test("click the table: End Turn stays a real button and Space/E shortcuts still drive the one action", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  const desktop = testInfo.project.name === "desktop";
  if (desktop) await page.setViewportSize({ width: 1440, height: 900 });
  await setStoredPosition(page, "table");
  await page.goto("/practice?scenario=main-phase");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await waitForBoard(page);
  const button = chainAction(page);
  await expect(button).toHaveText("End Turn");
  await expect(button).toHaveAttribute("data-place", "table");
  const seqBefore = await page.evaluate(() =>
    Number(document.querySelector('[data-testid="match-table"]')?.getAttribute("data-seq")),
  );
  await button.click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        Number(document.querySelector('[data-testid="match-table"]')?.getAttribute("data-seq")),
      ),
    )
    .toBeGreaterThan(seqBefore);

  // Shortcut Space on a chain state clicks the hotspot; the key hint is
  // visible on desktop and hidden on touch.
  await page.goto("/practice?scenario=spell-on-chain");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await waitForBoard(page);
  await expect.poll(async () => (await actionInfo(page)).locked).toBe(false);
  const seq = () =>
    page.evaluate(() =>
      Number(document.querySelector('[data-testid="match-table"]')?.getAttribute("data-seq")),
    );
  const start = await seq();
  const hint = page.locator("[data-shortcut-key]").first();
  if (desktop) await expect(hint).toBeVisible();
  else await expect(hint).toBeHidden();
  await page.keyboard.press(" ");
  await expect.poll(() => seq()).toBeGreaterThan(start);
});

test("Space works through the one action in every position", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const desktop = testInfo.project.name === "desktop";
  if (desktop) await page.setViewportSize({ width: 1440, height: 900 });
  for (const position of POSITIONS) {
    await setStoredPosition(page, position);
    await page.goto("/practice?scenario=spell-on-chain");
    await expect(page.getByTestId("match-table")).toBeVisible();
    await waitForBoard(page);
    await expect.poll(async () => (await actionInfo(page)).locked).toBe(false);
    const seq = () =>
      page.evaluate(() =>
        Number(document.querySelector('[data-testid="match-table"]')?.getAttribute("data-seq")),
      );
    const before = await seq();
    await page.keyboard.press(" ");
    await expect.poll(() => seq(), { message: position }).toBeGreaterThan(before);
  }
});

test("click the table warning never disappears and never covers cards, units or art", async ({
  page,
}, testInfo) => {
  test.setTimeout(300_000);
  const desktop = testInfo.project.name === "desktop";
  const viewports = desktop ? DESKTOP_VIEWPORTS : PHONE_VIEWPORTS;
  await setStoredPosition(page, "table");
  for (const scenario of ["chain-stack", "main-button-full-1295"] as const) {
    for (const viewport of viewports) {
      await page.setViewportSize(viewport);
      await page.goto(`/practice?scenario=${scenario}`);
      await expect(page.getByTestId("match-table")).toBeVisible();
      await waitForBoard(page);
      await expect
        .poll(
          () =>
            page.evaluate(() => {
              const notices = [
                ...document.querySelectorAll<HTMLElement>('[data-testid="table-action-pill"]'),
              ].filter((element) => {
                const rect = element.getBoundingClientRect();
                const style = getComputedStyle(element);
                return (
                  rect.width > 1 &&
                  rect.height > 1 &&
                  style.display !== "none" &&
                  style.visibility !== "hidden"
                );
              });
              return notices.length === 1 && (notices[0]!.textContent ?? "").includes("Flash");
            }),
          { timeout: 10_000, message: `${scenario} ${viewport.width}x${viewport.height}` },
        )
        .toBe(true);
      const report = await page.evaluate(() => {
        const notices = [
          ...document.querySelectorAll<HTMLElement>('[data-testid="table-action-pill"]'),
        ].filter((element) => {
          const rect = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          return (
            rect.width > 1 &&
            rect.height > 1 &&
            style.display !== "none" &&
            style.visibility !== "hidden"
          );
        });
        const notice = notices[0]!;
        const box = notice.getBoundingClientRect();
        const targets = [
          ...document.querySelectorAll<HTMLElement>(
            '[data-area="battlefield"] [data-card-id], [data-area="battlefield"] [data-bf-art], [data-area="battlefield"] header, [data-testid="battlefield-might"], [data-area="you"] [data-card-id], [data-area="you"] [data-rune-card]',
          ),
        ].filter((element) => element.getClientRects().length > 0);
        const covered = targets.filter((element) => {
          const rect = element.getBoundingClientRect();
          if (rect.width < 1 || rect.height < 1) return false;
          const overlapX = Math.min(box.right, rect.right) - Math.max(box.left, rect.left);
          const overlapY = Math.min(box.bottom, rect.bottom) - Math.max(box.top, rect.top);
          return overlapX > 1 && overlapY > 1;
        }).length;
        return {
          count: notices.length,
          text: notice.textContent ?? "",
          covered,
          insideViewport:
            box.left >= -1 &&
            box.top >= -1 &&
            box.right <= window.innerWidth + 1 &&
            box.bottom <= window.innerHeight + 1,
        };
      });
      const label = `${scenario} ${viewport.width}x${viewport.height}`;
      expect(report.count, `${label}: one visible warning`).toBe(1);
      expect(report.text, `${label}: warning names the card`).toContain("Flash");
      expect(report.covered, `${label}: warning covers no card/unit/art`).toBe(0);
      expect(report.insideViewport, `${label}: warning inside viewport`).toBe(true);
    }
  }
});

test("Center on the phone always shows the resolving card name and Priority when the card is compact", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone Center layout");
  test.setTimeout(240_000);
  await setStoredPosition(page, "center");
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 844, height: 390 },
  ] as const) {
    await page.setViewportSize(viewport);
    for (const scenario of ["chain-stack", "main-button-full-1295"] as const) {
      await page.goto(`/practice?scenario=${scenario}`);
      await expect(page.getByTestId("match-table")).toBeVisible();
      await waitForBoard(page);
      await expect
        .poll(() =>
          page.evaluate(() => {
            const layer = document.querySelector('[data-testid="center-mobile-layer"]');
            const panel = document.querySelector('[aria-label="Chain"]');
            const panelVisible = panel !== null && getComputedStyle(panel).display !== "none";
            const crowded = layer?.getAttribute("data-crowded") === "true";
            const layerText = layer?.textContent ?? "";
            const panelText = panel?.textContent ?? "";
            if (crowded) {
              return panelVisible && panelText.includes("Flash") && panelText.includes("Priority");
            }
            return layerText.includes("Flash");
          }),
        )
        .toBe(true);
      const detail = await page.evaluate(() => {
        const layer = document.querySelector('[data-testid="center-mobile-layer"]');
        const panel = document.querySelector('[aria-label="Chain"]');
        return {
          crowded: layer?.getAttribute("data-crowded") === "true",
          panelVisible: panel !== null && getComputedStyle(panel).display !== "none",
          panelText: panel?.textContent ?? "",
          layerText: layer?.textContent ?? "",
        };
      });
      const label = `${scenario} ${viewport.width}x${viewport.height}`;
      if (viewport.height <= 500 || scenario === "main-button-full-1295") {
        expect(detail.crowded, `${label}: compact button`).toBe(true);
        expect(detail.panelVisible, `${label}: Chain band shown`).toBe(true);
        expect(detail.panelText, `${label}: card name`).toContain("Flash");
        expect(detail.panelText, `${label}: Priority`).toContain("Priority");
      } else {
        expect(detail.crowded, `${label}: card on screen`).toBe(false);
        expect(detail.panelVisible, `${label}: Chain band hidden`).toBe(false);
        expect(detail.layerText, `${label}: card name`).toContain("Flash");
      }
    }
  }
});

test("landscape phone: phase, button and Chain band never cross in the five positions", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone landscape layout");
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/practice?scenario=chain-stack");
  await expect(page.getByTestId("match-table")).toBeVisible();
  for (const position of POSITIONS) {
    await page.evaluate(({ key, value }) => window.localStorage.setItem(key, value), {
      key: STORAGE_KEY,
      value: position,
    });
    await page.reload();
    await expect(page.getByTestId("match-table")).toBeVisible();
    await waitForBoard(page);
    await page.waitForTimeout(200);
    const layout = await page.evaluate(() => {
      const rect = (selector: string) => {
        const element = document.querySelector<HTMLElement>(selector);
        if (element === null) return null;
        const box = element.getBoundingClientRect();
        return {
          left: box.left,
          top: box.top,
          right: box.right,
          bottom: box.bottom,
          width: box.width,
          height: box.height,
        };
      };
      const phase = document.querySelector<HTMLElement>('[data-testid="phase-label"]');
      const box = phase?.getBoundingClientRect();
      const hit =
        box === undefined
          ? null
          : document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      const phaseHit = phase !== null && hit !== null && (hit === phase || phase.contains(hit));
      return {
        phase: rect('[data-testid="phase-label"]'),
        action: rect('[data-testid="chain-action"]'),
        panel: rect('[aria-label="Chain"]'),
        switchSeat: rect('[data-testid="switch-seat"]'),
        phaseHit,
      };
    });
    expect(layout.phase, `${position}: phase visible`).not.toBeNull();
    expect(layout.action, `${position}: action visible`).not.toBeNull();
    expect(layout.panel, `${position}: Chain band visible`).not.toBeNull();
    const overlaps = (a: typeof layout.phase, b: typeof layout.phase) =>
      a !== null &&
      b !== null &&
      Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
      Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
    expect(overlaps(layout.phase, layout.action), `${position}: phase vs button`).toBe(false);
    expect(overlaps(layout.phase, layout.panel), `${position}: phase vs Chain band`).toBe(false);
    if (position !== "classic") {
      expect(overlaps(layout.action, layout.panel), `${position}: button vs Chain band`).toBe(
        false,
      );
    }
    if (layout.switchSeat !== null) {
      expect(overlaps(layout.switchSeat, layout.phase), `${position}: switch vs phase`).toBe(false);
      expect(overlaps(layout.switchSeat, layout.action), `${position}: switch vs button`).toBe(
        false,
      );
      expect(overlaps(layout.switchSeat, layout.panel), `${position}: switch vs band`).toBe(false);
    }
    expect(layout.phaseHit, `${position}: phase receives the hit at its centre`).toBe(true);
  }
});

test("click the table: the Play bar stays where Classic puts it and Play receives the click", async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000);
  const desktop = testInfo.project.name === "desktop";
  await page.setViewportSize(desktop ? { width: 1440, height: 900 } : { width: 390, height: 844 });
  await page.goto("/practice?scenario=spell-on-chain");
  const measure = async (position: Position) => {
    await page.evaluate(({ key, value }) => window.localStorage.setItem(key, value), {
      key: STORAGE_KEY,
      value: position,
    });
    await page.reload();
    await expect(page.getByTestId("match-table")).toBeVisible();
    await waitForBoard(page);
    await page.waitForTimeout(300);
    await page
      .locator('[aria-label^="Select a-reaction"]')
      .first()
      .evaluate((el) => (el as HTMLElement).click());
    const bar = page.getByTestId("play-action");
    await expect(bar).toBeVisible();
    await expect(bar).toHaveAttribute("data-placed", "true");
    // The selected card rises out of the fan; let the bar settle with it.
    await page.waitForTimeout(600);
    const box = await bar.boundingBox();
    expect(box).not.toBeNull();
    return box!;
  };
  const classic = await measure("classic");
  const table = await measure("table");
  expect(Math.abs(table.x - classic.x), "bar x").toBeLessThanOrEqual(8);
  expect(Math.abs(table.y - classic.y), "bar y").toBeLessThanOrEqual(8);
  const seq = () =>
    page.evaluate(() =>
      Number(document.querySelector('[data-testid="match-table"]')?.getAttribute("data-seq")),
    );
  const before = await seq();
  await page
    .getByRole("button", { name: /^(Play|Confirm play)$/ })
    .first()
    .click();
  await expect.poll(() => seq()).toBeGreaterThan(before);
});

test("click the table only measures when something changes: zero rAF while idle, before and after two plays", async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000);
  const desktop = testInfo.project.name === "desktop";
  await page.addInitScript(() => {
    const original = window.requestAnimationFrame.bind(window);
    let count = 0;
    Object.defineProperty(window, "__rafCount", {
      configurable: true,
      get: () => count,
    });
    Object.defineProperty(window, "__resetRafCount", {
      configurable: true,
      value: () => {
        count = 0;
      },
    });
    window.requestAnimationFrame = ((callback: FrameRequestCallback) => {
      count += 1;
      return original(callback);
    }) as typeof window.requestAnimationFrame;
  });
  await setStoredPosition(page, "table");
  const viewport = desktop ? { width: 1440, height: 900 } : { width: 390, height: 844 };
  await page.setViewportSize(viewport);
  const rafCount = () =>
    page.evaluate(() => Number((window as unknown as { __rafCount: number }).__rafCount));
  const resetRaf = () =>
    page.evaluate(() => (window as unknown as { __resetRafCount: () => void }).__resetRafCount());
  const seq = () =>
    page.evaluate(() =>
      Number(document.querySelector('[data-testid="match-table"]')?.getAttribute("data-seq")),
    );
  const idleIsQuiet = async (label: string) => {
    await resetRaf();
    await page.waitForTimeout(1000);
    expect(await rafCount(), label).toBe(0);
  };
  for (const scenario of ["chain-stack", "main-button-full-1295"] as const) {
    await page.goto(`/practice?scenario=${scenario}`);
    await expect(page.getByTestId("match-table")).toBeVisible();
    await waitForBoard(page);
    await expect
      .poll(() =>
        page.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>('[data-testid="table-action-pill"]')].some(
            (element) => {
              const rect = element.getBoundingClientRect();
              return rect.width > 1 && rect.height > 1;
            },
          ),
        ),
      )
      .toBe(true);
    // The table and the first-match tip have settled: the board is idle.
    await page.waitForTimeout(1200);
    await idleIsQuiet(`${scenario}: idle before plays`);
    for (let play = 0; play < 2; play += 1) {
      await expect
        .poll(async () => {
          const info = await actionInfo(page).catch(() => null);
          return info === null ? true : !info.locked;
        })
        .toBe(true);
      const info = await actionInfo(page);
      if (info.disabled) break;
      const before = await seq();
      await clickAction(page);
      await expect
        .poll(() => seq(), { message: `${scenario} play ${play + 1}` })
        .toBeGreaterThan(before);
      await page.waitForTimeout(650);
    }
    await page.waitForTimeout(1000);
    await idleIsQuiet(`${scenario}: idle after two plays`);
  }
});
