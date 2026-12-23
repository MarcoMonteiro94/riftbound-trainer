import { newAuthedContext, openFriendTable } from "./fixture";
/**
 * E2E #1025: regressão mobile da entrada de sala — o campo de código passava da
 * borda em 390x844. A entrada é a mesa do Play (#1303): criar, código e Watch
 * cabem na tela em 390, 360, 844x390 e 1440, dark e light, sem input vazando.
 */

import { expect, test, type Locator, type Page } from "@playwright/test";

const VIEWPORTS = [
  { name: "390x844", width: 390, height: 844 },
  { name: "360x740", width: 360, height: 740 },
  { name: "844x390", width: 844, height: 390 },
  { name: "1440x900", width: 1440, height: 900 },
] as const;

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

async function boxOf(locator: Locator, label: string): Promise<Box> {
  const box = await locator.boundingBox();
  expect(box, `${label}: boundingBox`).not.toBeNull();
  return box!;
}

async function overflowX(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

function expectInside(box: Box, container: Box, label: string): void {
  expect(box.x, `${label}: left`).toBeGreaterThanOrEqual(container.x - 0.5);
  expect(box.x + box.width, `${label}: right`).toBeLessThanOrEqual(
    container.x + container.width + 0.5,
  );
}

async function auditTouchTargets(page: Page, label: string): Promise<void> {
  const controls = await page.evaluate(() => {
    const root = document.querySelector("main");
    if (root === null) return [];
    const rows: { name: string; w: number; h: number }[] = [];
    const selector =
      'button, a[href], input:not([type="checkbox"]), select, [role="button"], [role="radio"]';
    for (const element of root.querySelectorAll<HTMLElement>(selector)) {
      if (!element.checkVisibility()) continue;
      const style = getComputedStyle(element);
      if (style.display === "none" || style.visibility === "hidden") continue;
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      rows.push({
        name: (
          element.getAttribute("data-testid") ??
          element.getAttribute("aria-label") ??
          element.textContent ??
          ""
        )
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 50),
        w: rect.width,
        h: rect.height,
      });
    }
    return rows;
  });
  for (const control of controls) {
    expect(control.w, `${label}: ${control.name} width < 44`).toBeGreaterThanOrEqual(43.5);
    expect(control.h, `${label}: ${control.name} height < 44`).toBeGreaterThanOrEqual(43.5);
  }
}

async function expectFriendTable(
  page: Page,
  viewport: (typeof VIEWPORTS)[number],
  label: string,
): Promise<void> {
  const table = await boxOf(page.getByTestId("prematch"), `${label} table`);
  expect(table.x, `${label}: table left`).toBeGreaterThanOrEqual(-0.5);
  expect(table.x + table.width, `${label}: table right`).toBeLessThanOrEqual(viewport.width + 0.5);
  expect(await overflowX(page), `${label}: horizontal overflow`).toBeLessThanOrEqual(0);
  await auditTouchTargets(page, label);

  const phone = viewport.width < 980;
  if (phone) await page.getByRole("button", { name: "I have a code" }).click();
  const container = phone ? page.getByRole("dialog") : page.getByTestId("prematch");
  const containerBox = await boxOf(container, `${label} code container`);
  const input = page.getByTestId("room-code-input").filter({ visible: true });
  const inputBox = await boxOf(input, `${label} code input`);
  expectInside(inputBox, containerBox, `${label} code input`);
  expect(inputBox.width, `${label}: code input usable width`).toBeGreaterThanOrEqual(160);
  expect(await input.evaluate((node) => getComputedStyle(node).boxSizing)).toBe("border-box");
  const watch = await boxOf(
    page.getByTestId(phone ? "room-watch-sheet" : "room-watch"),
    `${label} watch`,
  );
  expectInside(watch, containerBox, `${label} watch`);
  if (phone) await page.getByRole("button", { name: "Close" }).click();
}

for (const account of ["signed-in", "token override"] as const) {
  test(`friend entry stays inside the viewport (${account})`, async ({ browser }) => {
    const context = await newAuthedContext(browser, { viewport: { width: 1440, height: 900 } });
    try {
      if (account === "token override") {
        await context.addInitScript(() => {
          (
            window as unknown as { __RIFTBOUND_ONLINE_AUTH_TOKEN__?: string }
          ).__RIFTBOUND_ONLINE_AUTH_TOKEN__ = "tok-e2e-1025";
        });
      }
      const page = await context.newPage();
      for (const viewport of VIEWPORTS) {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await page.goto("/online?view=room");
        await openFriendTable(page);
        for (const theme of ["dark", "light"] as const) {
          await page.evaluate(
            (next) => document.documentElement.setAttribute("data-theme", next),
            theme,
          );
          await expectFriendTable(page, viewport, `${account} ${viewport.name} ${theme}`);
        }
      }
    } finally {
      await context.close();
    }
  });
}
