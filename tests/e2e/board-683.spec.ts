import { expect, test, type Locator, type Page } from "@playwright/test";
import { clickHeaderButton } from "./helpers";

// #683: the board's overlaps on portrait phones. The Showdown chip and the opponent's Might
// share the battlefield header; the damage sheet lists every target without scrolling and
// keeps Confirm damage in view; a top sheet's Minimize stays clear of the Menu; exhausted
// runes and identical units pile under a "×N" counter; the folded result sits in the empty
// action row, off the opponent's hand, with no "Opponent wins" notice on it.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone layout");
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

const VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 412, height: 780 },
] as const;

type Box = { x: number; y: number; width: number; height: number };

/** How far two boxes cover each other (0 when they only touch). */
function overlap(a: Box, b: Box) {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0.5 && h > 0.5 ? w * h : 0;
}

async function box(locator: Locator): Promise<Box> {
  await expect(locator).toBeVisible();
  const found = await locator.boundingBox();
  expect(found, "a box").not.toBeNull();
  return found!;
}

async function settle(locator: Locator) {
  await locator.evaluate((node) => Promise.all(node.getAnimations().map((a) => a.finished)));
}

/** The point at the center of `locator` hits it (nothing sits on top). */
async function onTop(page: Page, locator: Locator) {
  return locator.evaluate((node) => {
    const r = node.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return hit !== null && (hit === node || node.contains(hit));
  });
}

for (const viewport of VIEWPORTS) {
  const label = `${viewport.width}x${viewport.height}`;

  test.describe(label, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize(viewport);
    });

    test("the Showdown chip and the opponent's Might sit side by side", async ({ page }) => {
      await page.goto("/practice?scenario=assign-damage-crowd");
      const zone = page.locator('[data-area="battlefield"]').filter({
        has: page.locator('header [data-testid="battlefield-might"][data-side="opponent"]'),
      });
      await expect(zone.first()).toBeVisible();
      const head = zone.first().locator("header");
      const chip = head.locator('[class*="chipShowdown"]');
      const might = head.locator('[data-testid="battlefield-might"][data-side="opponent"]');
      await expect(chip).toBeVisible();
      const [c, m] = [await box(chip), await box(might)];
      expect(overlap(c, m), `${label}: chip under the Might`).toBe(0);
      expect(c.x + c.width, `${label}: chip before the Might`).toBeLessThanOrEqual(m.x + 0.5);
      const clipped = await chip.evaluate((node) => node.scrollWidth > node.clientWidth + 1);
      expect(clipped, `${label}: the chip's text fits`).toBe(false);
    });

    test("the damage sheet shows every target and Confirm damage without scrolling", async ({
      page,
    }) => {
      await page.goto("/practice?scenario=assign-damage-crowd");
      const form = page.locator('form[aria-label="Assign combat damage"]');
      await expect(form).toBeVisible();
      await settle(page.getByTestId("decision"));
      const rows = form.locator("li");
      await expect(rows).toHaveCount(4);
      const list = await box(form.locator("ul"));
      for (let i = 0; i < 4; i++) {
        const row = await box(rows.nth(i));
        expect(row.y, `${label} row ${i}: inside the list`).toBeGreaterThanOrEqual(list.y - 0.5);
        expect(row.y + row.height, `${label} row ${i}: inside the list`).toBeLessThanOrEqual(
          list.y + list.height + 0.5,
        );
        expect(row.y + row.height, `${label} row ${i}: on screen`).toBeLessThanOrEqual(
          viewport.height,
        );
      }
      const scrolls = await form.evaluate((node) => {
        const list = node.querySelector("ul")!;
        const section = node.closest("section") ?? node;
        return {
          list: list.scrollHeight - list.clientHeight,
          section: section.scrollHeight - section.clientHeight,
        };
      });
      expect(scrolls.list, `${label}: the list scrolls`).toBeLessThanOrEqual(1);
      expect(scrolls.section, `${label}: the sheet scrolls`).toBeLessThanOrEqual(1);
      const confirm = form.getByRole("button", { name: "Confirm damage" });
      await expect(confirm).toBeInViewport({ ratio: 1 });
      expect(await onTop(page, confirm), `${label}: Confirm damage on top`).toBe(true);
    });

    test("a centred decision keeps the Menu behind it and Minimize restores the Menu", async ({
      page,
    }) => {
      await page.goto("/practice?scenario=decision-look-top");
      const sheet = page.getByTestId("decision");
      await expect(sheet).toHaveAttribute("data-layout", "top");
      await expect(sheet).toHaveAttribute("role", "dialog");
      await settle(sheet);
      const minimize = sheet.getByRole("button", { name: "Minimize" });
      const menu = page.getByTestId("match-menu-toggle");
      // While the modal is open the header (and its Menu) is inert behind it.
      await expect(page.getByTestId("match-header")).toHaveAttribute("inert", "");
      const menuBox = await menu.boundingBox();
      expect(menuBox, `${label}: Menu box`).not.toBeNull();
      expect(overlap(await box(minimize), menuBox!), `${label}: Minimize under Menu`).toBe(0);
      expect(await onTop(page, minimize), `${label}: Minimize on top`).toBe(true);
      await minimize.click();
      await expect(sheet).toHaveAttribute("data-collapsed", "true");
      await expect(page.getByTestId("match-header")).not.toHaveAttribute("inert", "");
      const visibleMenu = page.getByRole("button", { name: "Menu", exact: true });
      await expect(visibleMenu).toBeVisible();
      expect(await onTop(page, visibleMenu), `${label}: Menu on top`).toBe(true);
      await visibleMenu.click();
      await expect(visibleMenu).toHaveAttribute("aria-expanded", "true");
    });

    test("exhausted runes pile under a counter, the ready rune whole", async ({ page }) => {
      await page.goto("/dev/table?scenario=full-board&youRunes=REEE");
      const row = page.locator('section[aria-label="You: Runes"] ul');
      await expect(row.locator("li")).toHaveCount(4);
      // The row is laid out once it is measured: the counter shows then.
      await expect(row.locator("[data-rune-stack]")).toHaveText("×3");
      const ready = await box(row.locator("li").first());
      const next = await box(row.locator("li").nth(1));
      expect(next.x, `${label}: the ready rune whole`).toBeGreaterThanOrEqual(
        ready.x + ready.width - 0.5,
      );
    });

    test("five identical Recruits pile under one counter, the other units readable", async ({
      page,
    }) => {
      await page.goto("/dev/table?scenario=recruit-swarm");
      const row = page
        .locator('[data-area="battlefield"]')
        .nth(1)
        .locator('ul[aria-label^="Opponent\'s units"]');
      await expect(row.locator("> li")).toHaveCount(7);
      await expect(row.locator("[data-unit-stack]")).toHaveText("×5");
      await expect(row.locator("[data-unit-stack]")).toBeVisible();
      const slots = await Promise.all([0, 1, 2].map((i) => box(row.locator("> li").nth(i))));
      for (const [i, slot] of slots.slice(0, 2).entries()) {
        const shown = slots[i + 1]!.x - slot.x;
        expect(shown, `${label}: unit ${i} shows a strip`).toBeGreaterThanOrEqual(20);
      }
      const zone = await box(page.locator('[data-area="battlefield"]').nth(1));
      const last = await box(row.locator("> li").last());
      expect(last.x + last.width, `${label}: the pile inside`).toBeLessThanOrEqual(
        zone.x + zone.width + 1,
      );
    });

    test("the folded result sits in the action row, off the opponent's hand", async ({ page }) => {
      await page.goto("/practice?scenario=occupied-battlefield");
      await expect(page.getByTestId("match-table")).toBeVisible();
      await clickHeaderButton(page, "Concede");
      await page.getByRole("button", { name: "Concede game" }).click();
      await page.getByTestId("game-result").getByRole("button", { name: "View board" }).click();
      const chip = page.getByTestId("game-result-chip");
      await expect(chip).toBeVisible();
      await expect(chip).toHaveAttribute("data-anchored", "");
      await settle(chip);
      const c = await box(chip);
      const hand = await box(page.locator('section[aria-label="Opponent\'s hand"]'));
      expect(overlap(c, hand), `${label}: chip over the opponent's hand`).toBe(0);
      const slot = await box(page.locator("[data-chain-slot]"));
      expect(c.y, `${label}: chip in the action row`).toBeGreaterThanOrEqual(slot.y - 0.5);
      expect(c.y + c.height, `${label}: chip in the action row`).toBeLessThanOrEqual(
        slot.y + slot.height + 0.5,
      );
      for (const area of await page.locator('[data-area="battlefield"]').all()) {
        expect(overlap(c, await box(area)), `${label}: chip over a battlefield`).toBe(0);
      }
      await expect(page.locator('[data-testid="match-notice"][data-kind="result"]')).toBeHidden();
      expect(await onTop(page, chip), `${label}: chip on top`).toBe(true);
      await chip.click();
      await expect(page.getByTestId("game-result")).toBeVisible();
    });
  });
}
