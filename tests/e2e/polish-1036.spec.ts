import { expect, test, type Page } from "@playwright/test";
import { clickHeaderButton } from "./helpers";

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeEach(async ({ page }) => {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

const table = (page: Page) => page.getByTestId("match-table");

test("desktop board chrome targets reach 44px without scrolling or losing the log layout (#1036)", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop board chrome");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/practice?scenario=occupied-battlefield");
  await expect(table(page)).toBeVisible();

  const header = page.getByTestId("match-header");
  for (const name of ["Help", "Setup", "Concede"] as const) {
    const button = header.getByRole("button", { name, exact: true });
    await expect(button).toBeVisible();
    const box = await button.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const hit = getComputedStyle(element, "::after");
      return {
        width: rect.width,
        height: rect.height,
        hitWidth: Number.parseFloat(hit.width) || 0,
        hitHeight: Number.parseFloat(hit.height) || 0,
      };
    });
    expect(
      Math.max(box.width, box.hitWidth),
      `${name} clickable width ${box.width}/${box.hitWidth}`,
    ).toBeGreaterThanOrEqual(44);
    expect(
      Math.max(box.height, box.hitHeight),
      `${name} clickable height ${box.height}/${box.hitHeight}`,
    ).toBeGreaterThanOrEqual(44);
  }

  const toolbar = page.getByTestId("log-section").getByRole("toolbar", {
    name: "Turn log controls",
  });
  const tools = toolbar.locator(":scope > button");
  await expect(tools).not.toHaveCount(0);
  for (let index = 0; index < (await tools.count()); index += 1) {
    const tool = tools.nth(index);
    const box = await tool.boundingBox();
    expect(box, `tool ${index}`).not.toBeNull();
    expect(box!.width, `tool ${index} width`).toBeGreaterThanOrEqual(44);
    expect(box!.height, `tool ${index} height`).toBeGreaterThanOrEqual(44);
  }

  const names = page.getByTestId("turn-log").getByRole("button");
  await expect(names.first()).toBeVisible();
  const count = Math.min(await names.count(), 8);
  for (let index = 0; index < count; index += 1) {
    const name = names.nth(index);
    const box = await name.boundingBox();
    expect(box, `turn-log name ${index}`).not.toBeNull();
    const label = await name.textContent();
    expect(box!.width, `turn-log name ${index} "${label}" width`).toBeGreaterThanOrEqual(44);
    expect(box!.height, `turn-log name ${index} "${label}" height`).toBeGreaterThanOrEqual(44);
  }

  const overflow = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth - window.innerWidth,
    height: document.documentElement.scrollHeight - window.innerHeight,
  }));
  expect(overflow.width).toBeLessThanOrEqual(0);
  expect(overflow.height).toBeLessThanOrEqual(0);
  await testInfo.attach("practice-1440x900", {
    body: await page.screenshot(),
    contentType: "image/png",
  });
});

test("the result is a modal dialog with trapped focus and restored focus (#1036)", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop result dialog");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/practice?scenario=occupied-battlefield");
  await expect(table(page)).toBeVisible();
  await clickHeaderButton(page, "Concede");
  await page.getByRole("button", { name: "Concede game" }).click();

  const result = page.getByTestId("game-result");
  await expect(result).toBeVisible();
  await expect(result).toHaveAttribute("role", "dialog");
  await expect(result).toHaveAttribute("aria-modal", "true");
  const labelledBy = await result.getAttribute("aria-labelledby");
  expect(labelledBy).toBe("result-title");
  await expect(result.locator(`#${labelledBy}`)).toBeVisible();
  await expect(result.locator(`#${labelledBy}`)).toBeFocused();
  await expect(page.getByTestId("match-header")).toHaveAttribute("inert", "");

  const focusables = result.locator(
    'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
  );
  const first = focusables.first();
  const last = focusables.last();
  await last.focus();
  await page.keyboard.press("Tab");
  await expect(first).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(last).toBeFocused();

  await result.getByRole("button", { name: "View board" }).click();
  await expect(result).toBeHidden();
  await expect(page.getByTestId("game-result-chip")).toBeFocused();
  await expect(page.getByTestId("match-header")).not.toHaveAttribute("inert", "");
  await page.getByTestId("game-result-chip").click();
  await expect(result).toBeVisible();
  await expect(result.locator(`#${labelledBy}`)).toBeFocused();

  await testInfo.attach("result-1440x900", {
    body: await page.screenshot(),
    contentType: "image/png",
  });
});

test("landing hero fan cards stay inside every viewport, dark and light (#1036)", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewports are set per case");
  await page.goto("/");
  await expect(page.getByTestId("landing-hero")).toBeVisible();
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
    { width: 844, height: 390 },
  ] as const) {
    await page.setViewportSize(viewport);
    for (const theme of ["dark", "light"] as const) {
      await page.evaluate((value) => {
        document.documentElement.setAttribute("data-theme", value);
      }, theme);
      const metrics = await page.evaluate(() => {
        const hero = document.querySelector('[data-testid="landing-hero"]') as HTMLElement;
        const cards = [...document.querySelectorAll('[data-testid="landing-hero-fan-card"]')];
        const boxes = cards.map((card) => {
          const rect = card.getBoundingClientRect();
          return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
        });
        return {
          width: window.innerWidth,
          heroScroll: hero.scrollWidth,
          heroClient: hero.clientWidth,
          boxes,
          docOverflow: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      const label = `${viewport.width}x${viewport.height} ${theme}`;
      expect(metrics.boxes.length, label).toBe(5);
      expect(metrics.docOverflow, `${label} document overflow`).toBeLessThanOrEqual(0);
      expect(metrics.heroScroll, `${label} hero scroll width`).toBeLessThanOrEqual(
        metrics.heroClient + 1,
      );
      for (const [index, box] of metrics.boxes.entries()) {
        expect(box.left, `${label} card ${index} left`).toBeGreaterThanOrEqual(-0.5);
        expect(box.right, `${label} card ${index} right`).toBeLessThanOrEqual(metrics.width + 0.5);
      }
      if (viewport.width === 844) {
        await testInfo.attach(`home-landscape-${theme}`, {
          body: await page.screenshot(),
          contentType: "image/png",
        });
      }
    }
  }
});
