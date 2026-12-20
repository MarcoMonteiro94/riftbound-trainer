import { expect, test, type Locator, type Page } from "@playwright/test";
import { waitForBoard } from "./helpers";

// A 1x1 PNG answers the Next image optimizer, so no spec touches the network.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeEach(async ({ page }) => {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

const dialog = (page: Page) => page.getByRole("dialog");
const preview = (page: Page) => page.getByTestId("card-preview");

const abandonTrigger = (page: Page) =>
  page.getByRole("button", { name: "Preview Abandon", exact: true });

async function openAbandon(page: Page) {
  const trigger = abandonTrigger(page);
  await expect(trigger).toBeVisible();
  await trigger.click();
  await expect(dialog(page)).toBeVisible();
  await expect(preview(page).locator("h3")).toHaveText("Abandon");
  return trigger;
}

async function lockState(page: Page) {
  return page.evaluate(() => {
    const backdrop = document.querySelector<HTMLElement>('[data-testid="card-preview-backdrop"]');
    if (backdrop === null) return null;
    const siblings = [...document.body.children].filter(
      (child): child is HTMLElement =>
        child instanceof HTMLElement && child !== backdrop && !child.contains(backdrop),
    );
    const main = document.querySelector<HTMLElement>("main");
    return {
      siblings: siblings.length,
      siblingsHidden: siblings.every(
        (child) => child.hasAttribute("inert") && child.getAttribute("aria-hidden") === "true",
      ),
      mainInert: main?.hasAttribute("inert") ?? null,
      mainAriaHidden: main?.getAttribute("aria-hidden") ?? null,
      htmlOverflow: getComputedStyle(document.documentElement).overflow,
      bodyOverflow: getComputedStyle(document.body).overflow,
      bodyPosition: getComputedStyle(document.body).position,
    };
  });
}

async function expectLocked(page: Page) {
  const state = await lockState(page);
  expect(state, "the preview backdrop exists").not.toBeNull();
  expect(state!.siblings, "there are app siblings outside the portal").toBeGreaterThan(0);
  expect(state!.siblingsHidden, "every sibling of the portal is inert and aria-hidden").toBe(true);
  expect(state!.mainInert, "main is inert").toBe(true);
  expect(state!.mainAriaHidden, "main is aria-hidden").toBe("true");
  expect(state!.htmlOverflow, "html overflow is locked").toBe("hidden");
  expect(state!.bodyOverflow, "body overflow is locked").toBe("hidden");
  expect(state!.bodyPosition, "body is fixed to preserve the scroll offset").toBe("fixed");
}

async function expectRestored(page: Page, label: string) {
  const state = await page.evaluate(() => {
    const html = document.documentElement;
    const body = document.body;
    const main = document.querySelector<HTMLElement>("main");
    const sidebar = document.querySelector<HTMLElement>('[data-testid="site-sidebar"]');
    const children = [...body.children].filter(
      (child): child is HTMLElement => child instanceof HTMLElement,
    );
    return {
      remainingInert: children.filter((child) => child.hasAttribute("inert")).length,
      mainInert: main?.hasAttribute("inert") ?? false,
      mainAriaHidden: main?.getAttribute("aria-hidden") ?? null,
      sidebarInert: sidebar?.hasAttribute("inert") ?? false,
      sidebarAriaHidden: sidebar?.getAttribute("aria-hidden") ?? null,
      htmlOverflow: html.style.overflow,
      bodyOverflow: body.style.overflow,
      bodyPosition: body.style.position,
      bodyTop: body.style.top,
      bodyPaddingRight: body.style.paddingRight,
    };
  });
  expect(state.remainingInert, `${label}: no inert left behind`).toBe(0);
  expect(state.mainInert, `${label}: main inert cleared`).toBe(false);
  expect(state.mainAriaHidden, `${label}: main aria-hidden cleared`).toBeNull();
  expect(state.sidebarInert, `${label}: sidebar inert cleared`).toBe(false);
  expect(state.sidebarAriaHidden, `${label}: sidebar aria-hidden cleared`).toBeNull();
  expect(state.htmlOverflow, `${label}: html overflow restored`).toBe("");
  expect(state.bodyOverflow, `${label}: body overflow restored`).toBe("");
  expect(state.bodyPosition, `${label}: body position restored`).toBe("");
  expect(state.bodyTop, `${label}: body top restored`).toBe("");
  expect(state.bodyPaddingRight, `${label}: scrollbar compensation cleared`).toBe("");
}

async function swipeUp(page: Page, fromY: number) {
  const client = await page.context().newCDPSession(page);
  const { width } = page.viewportSize()!;
  const x = Math.round(width / 2);
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x, y: fromY }],
  });
  for (let step = 1; step <= 5; step++) {
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x, y: fromY - step * 45 }],
    });
    await page.waitForTimeout(16);
  }
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await client.detach();
}

async function expectScrollLocked(page: Page) {
  const start = await page.evaluate(() => ({
    x: window.scrollX,
    y: window.scrollY,
  }));
  const viewport = page.viewportSize()!;

  await page.mouse.move(Math.round(viewport.width / 2), Math.round(viewport.height / 2));
  await page.mouse.wheel(0, 600);
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => window.scrollY), "wheel on the backdrop").toBe(start.y);
  expect(await page.evaluate(() => window.scrollX), "wheel on the backdrop (x)").toBe(start.x);

  await page.evaluate(() => window.scrollTo(0, 600));
  await page.waitForTimeout(50);
  expect(await page.evaluate(() => window.scrollY), "programmatic scroll").toBe(start.y);

  const prevented = await page.evaluate(() => {
    const backdrop = document.querySelector<HTMLElement>('[data-testid="card-preview-backdrop"]')!;
    const wheel = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 600 });
    backdrop.dispatchEvent(wheel);
    const touch = new Event("touchmove", { bubbles: true, cancelable: true });
    backdrop.dispatchEvent(touch);
    return { wheel: wheel.defaultPrevented, touch: touch.defaultPrevented };
  });
  expect(prevented.wheel, "wheel listener cancels on the backdrop").toBe(true);
  expect(prevented.touch, "touchmove listener cancels on the backdrop").toBe(true);

  const hasTouch = await page.evaluate(
    () => "ontouchstart" in window || navigator.maxTouchPoints > 0,
  );
  if (hasTouch) {
    await swipeUp(page, viewport.height - 32);
    await page.waitForTimeout(100);
    expect(await page.evaluate(() => window.scrollY), "touch swipe on the backdrop").toBe(start.y);
    await expect(dialog(page)).toBeVisible();
  }
  return start;
}

async function tileRect(page: Page) {
  const box = await page.getByTestId("card-tile").first().boundingBox();
  expect(box).not.toBeNull();
  return box!;
}

const CASES = [
  { name: "desktop-1440x900", width: 1440, height: 900, project: "desktop" },
  { name: "phone-390x844", width: 390, height: 844, project: "mobile" },
  { name: "phone-360x740", width: 360, height: 740, project: "mobile" },
  { name: "landscape-844x390", width: 844, height: 390, project: "mobile" },
] as const;

for (const view of CASES) {
  for (const theme of ["dark", "light"] as const) {
    test(`/cards ${view.name} ${theme}: the large preview locks the page and isolates it (#1068)`, async ({
      page,
    }, testInfo) => {
      test.skip(testInfo.project.name !== view.project, `runs on the ${view.project} project`);
      await page.setViewportSize({ width: view.width, height: view.height });
      await page.addInitScript((nextTheme) => {
        try {
          localStorage.setItem("riftbound.theme", nextTheme);
        } catch {
          // Storage can be blocked: the attribute below still pins the theme.
        }
      }, theme);
      await page.goto("/cards?q=Abandon");
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      const trigger = abandonTrigger(page);
      await expect(trigger).toBeVisible();
      // Center the tile first so Playwright's click does not scroll it under the toolbar.
      await trigger.evaluate((element) =>
        element.scrollIntoView({ block: "center", inline: "center" }),
      );
      await page.waitForTimeout(80);
      const beforeRect = await tileRect(page);
      const beforeScroll = await page.evaluate(() => window.scrollY);
      await openAbandon(page);
      // Playwright's click can scroll a few px under the sticky toolbar; compare
      // against the visual position at the scroll offset the lock captured.
      const lockedTop = await page.evaluate(() => document.body.style.top);
      const scrollAtLock = Math.round(-parseFloat(lockedTop));
      const expectedY = beforeRect.y + (beforeScroll - scrollAtLock);
      const close = page.getByRole("button", { name: "Close preview" });
      await expect(dialog(page)).toHaveAttribute("aria-modal", "true");
      await expect(dialog(page)).toHaveAttribute("aria-label", "Abandon, large preview");
      await expect(close).toBeFocused();
      const closeBox = await close.boundingBox();
      expect(closeBox!.width, "Close target width").toBeGreaterThanOrEqual(44);
      expect(closeBox!.height, "Close target height").toBeGreaterThanOrEqual(44);
      expect(closeBox!.x).toBeGreaterThanOrEqual(0);
      expect(closeBox!.y).toBeGreaterThanOrEqual(0);
      expect(closeBox!.x + closeBox!.width).toBeLessThanOrEqual(view.width + 1);
      expect(closeBox!.y + closeBox!.height).toBeLessThanOrEqual(view.height + 1);

      const cardBox = (await preview(page).boundingBox())!;
      expect(cardBox.x, "preview left").toBeGreaterThanOrEqual(-1);
      expect(cardBox.y, "preview top").toBeGreaterThanOrEqual(-1);
      expect(cardBox.x + cardBox.width, "preview right").toBeLessThanOrEqual(view.width + 1);
      expect(cardBox.y + cardBox.height, "preview bottom").toBeLessThanOrEqual(view.height + 1);

      await expectLocked(page);
      const duringRect = await tileRect(page);
      expect(
        Math.abs(duringRect.x - beforeRect.x),
        "no horizontal shift when opening",
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs(duringRect.width - beforeRect.width),
        "no width shift when opening",
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs(duringRect.height - beforeRect.height),
        "no height shift when opening",
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs(duringRect.y - expectedY),
        "no vertical layout shift when opening",
      ).toBeLessThanOrEqual(1);
      await page.screenshot({
        path: `test-results/i1068-${view.name}-${theme}-open.png`,
      });

      await expectScrollLocked(page);
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      await expect(dialog(page)).toBeVisible();

      // Focus stays trapped inside the dialog while tabbing.
      for (let i = 0; i < 6; i++) {
        await page.keyboard.press("Tab");
        const inside = await page.evaluate(() => {
          const root = document.querySelector('[data-testid="card-preview-backdrop"]');
          return root !== null && root.contains(document.activeElement);
        });
        expect(inside, "Tab stays inside the preview dialog").toBe(true);
      }

      await page.keyboard.press("Escape");
      await expect(dialog(page)).toHaveCount(0);
      await expect(close).toHaveCount(0);
      await expectRestored(page, "Escape");
      await expect(trigger).toBeFocused();
      const afterRect = await tileRect(page);
      expect(
        Math.abs(afterRect.x - beforeRect.x),
        "no horizontal shift when closing",
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs(afterRect.y - expectedY),
        "no vertical layout shift when closing",
      ).toBeLessThanOrEqual(1);
      await page.screenshot({
        path: `test-results/i1068-${view.name}-${theme}-closed.png`,
      });

      // Close button path restores the same state and focus.
      await trigger.click();
      await expect(dialog(page)).toBeVisible();
      await expectLocked(page);
      await page.getByRole("button", { name: "Close preview" }).click();
      await expect(dialog(page)).toHaveCount(0);
      await expectRestored(page, "Close button");
      await expect(trigger).toBeFocused();
    });
  }
}

test("preview dialog restores the catalog scroll position on close (#1068)", async ({
  page,
}, testInfo) => {
  const desktop = testInfo.project.name === "desktop";
  await page.setViewportSize(desktop ? { width: 1440, height: 900 } : { width: 390, height: 844 });
  await page.goto("/cards");
  await expect(page.getByTestId("card-tile").first()).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 420));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
  const before = await page.evaluate(() => ({
    y: window.scrollY,
    tileTop: document.querySelector('[data-testid="card-tile"]')!.getBoundingClientRect().top,
  }));
  await page.screenshot({ path: "test-results/i1068-scrolled-before.png" });

  const opened = await page.evaluate(() => {
    const buttons = [
      ...document.querySelectorAll<HTMLElement>(
        '[data-testid="card-tile"] button[aria-label^="Preview "]',
      ),
    ];
    const visible = buttons.find((button) => {
      const rect = button.getBoundingClientRect();
      return rect.top >= 80 && rect.bottom <= window.innerHeight - 16;
    });
    if (visible === undefined) return null;
    visible.focus({ preventScroll: true });
    visible.click();
    return visible.getAttribute("aria-label");
  });
  expect(opened, "a visible card tile was clicked").not.toBeNull();
  await expect(dialog(page)).toBeVisible();
  await expectLocked(page);

  const during = await page.evaluate(() => ({
    top: document.body.style.top,
    scrollY: window.scrollY,
    tileTop: document.querySelector('[data-testid="card-tile"]')!.getBoundingClientRect().top,
  }));
  expect(Math.abs(parseFloat(during.top))).toBe(Math.round(before.y));
  expect(during.scrollY, "document scroll locked").toBe(0);
  expect(
    Math.abs(during.tileTop - before.tileTop),
    "the catalog stays at the same visual position",
  ).toBeLessThanOrEqual(1);
  await page.screenshot({ path: "test-results/i1068-scrolled-open.png" });

  await page.mouse.move((page.viewportSize()?.width ?? 390) / 2, 120);
  await page.mouse.wheel(0, 600);
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expectRestored(page, "scrolled Escape");
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(before.y);
  const afterTileTop = await page.evaluate(
    () => document.querySelector('[data-testid="card-tile"]')!.getBoundingClientRect().top,
  );
  expect(
    Math.abs(afterTileTop - before.tileTop),
    "catalog returns to its original position",
  ).toBeLessThanOrEqual(1);
  await page.screenshot({ path: "test-results/i1068-scrolled-after.png" });
});

async function longPress(target: Locator) {
  const box = (await target.boundingBox())!;
  const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
  // The dialog inerts the table as soon as it opens, so keep the element handle
  // rather than re-resolving a role locator for the finger lift.
  const handle = await target.elementHandle();
  if (handle === null) throw new Error("long press target disappeared");
  await handle.dispatchEvent("pointerdown", {
    pointerType: "touch",
    pointerId: 7,
    isPrimary: true,
    ...at,
  });
  await target.page().waitForTimeout(650);
  await handle.dispatchEvent("pointerup", { pointerType: "touch", pointerId: 7, ...at });
  await handle.dispose();
}

test("phone: the preview panel still scrolls inside while the catalog stays locked (#1068)", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "touch inner scroll");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/cards?q=Abandon");
  await openAbandon(page);
  expect(
    await page.evaluate(() => {
      const card = document.querySelector<HTMLElement>('[data-testid="card-preview"]')!;
      return card.scrollHeight > card.clientHeight + 1;
    }),
    "the phone preview has scrollable content",
  ).toBe(true);
  const client = await page.context().newCDPSession(page);
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: 195, y: 650 }],
  });
  for (let step = 1; step <= 5; step++) {
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: 195, y: 650 - step * 50 }],
    });
    await page.waitForTimeout(16);
  }
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await client.detach();
  await expect
    .poll(() =>
      page.evaluate(
        () => document.querySelector<HTMLElement>('[data-testid="card-preview"]')!.scrollTop,
      ),
    )
    .toBeGreaterThan(0);
  expect(await page.evaluate(() => window.scrollY), "background stays locked").toBe(0);
  await expect(dialog(page)).toBeVisible();
  await expectLocked(page);
});

test("practice table: the preview dialog inerts the table and restores it (#1068)", async ({
  page,
  isMobile,
}) => {
  await page.goto("/practice?seed=3&setup=auto");
  await page.getByRole("button", { name: "Keep hand" }).click();
  await expect(page.getByTestId("match-table")).toBeVisible();
  await waitForBoard(page);
  const table = page.getByTestId("match-table");
  const legend = page
    .locator('[data-area="opponent"]')
    .getByRole("region", { name: /Legend$/ })
    .getByRole("img")
    .first();
  await expect(legend).toBeVisible();
  const before = await table.boundingBox();
  if (isMobile) await longPress(legend);
  else await legend.click();
  await expect(dialog(page)).toBeVisible();
  await expectLocked(page);
  await expect(table).toHaveAttribute("aria-hidden", "true");
  expect(await table.getAttribute("inert"), "table is inert").not.toBeNull();
  await expectScrollLocked(page);
  const during = await table.boundingBox();
  expect(Math.abs(during!.x - before!.x), "table does not shift").toBeLessThanOrEqual(1);
  expect(Math.abs(during!.y - before!.y), "table does not shift (y)").toBeLessThanOrEqual(1);

  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expectRestored(page, "table Escape");
  expect(await table.getAttribute("inert"), "table inert cleared").toBeNull();
  expect(await table.getAttribute("aria-hidden"), "table aria-hidden cleared").toBeNull();
});
