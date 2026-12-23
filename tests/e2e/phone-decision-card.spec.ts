import { expect, test, type Page } from "@playwright/test";
import { expectDecisionCentred } from "./support/decision-center";

// #534: on a phone a decision on the table never hides what it is about.
// Choosing objects is the #533 bar (question, count, List, Confirm) that
// covers no candidate and leaves them tappable; assigning
// damage keeps the units at the battlefield in sight. Confirm is always in
// view without scrolling, and the bot strip never covers the decision.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeEach(async ({ page }) => {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 844, height: 390 },
] as const;

const TABLE = '[data-testid="match-table"]';
const DECISION = '[data-testid="decision"]';
const decision = (page: Page) => page.getByTestId("decision");
const tip = (page: Page) => page.getByTestId("onboarding-tip");

async function open(page: Page, url: string) {
  await page.goto(url);
  await expect(page.locator(TABLE)).toBeVisible();
  await expect(decision(page)).toBeVisible();
  // Tips can chain one after another; dismiss whatever is showing, a bounded number of times.
  for (let i = 0; i < 5; i++) {
    const dismiss = tip(page).getByRole("button", { name: "Dismiss tip" }).first();
    if (!(await dismiss.isVisible())) break;
    await dismiss.click({ timeout: 2_000 }).catch(() => undefined);
    await page.waitForTimeout(100);
  }
  await page.waitForTimeout(150);
}

type Layout = {
  scroll: string | null;
  /** Board zones the decision draws over. */
  zones: string[];
  /** Candidates and battlefield cards whose centre is under the decision. */
  covered: string[];
};

async function layout(page: Page): Promise<Layout> {
  return page.evaluate((selector) => {
    const d = document.querySelector(selector)!;
    const db = d.getBoundingClientRect();
    const meets = (b: DOMRect) =>
      Math.min(b.right, db.right) - Math.max(b.left, db.left) > 0.5 &&
      Math.min(b.bottom, db.bottom) - Math.max(b.top, db.top) > 0.5;
    const zones = [
      ...document.querySelectorAll(
        [
          '[data-testid="table"] [data-area="battlefield"]',
          '[data-testid="table"] [data-area="you"] section[aria-label]',
          '[data-testid="table"] [data-area="opponent"] section[aria-label]',
          '[data-testid="bot-status"]',
        ].join(", "),
      ),
    ]
      .filter((el) => el.getClientRects().length > 0 && meets(el.getBoundingClientRect()))
      .map(
        (el) =>
          el.getAttribute("aria-label") ??
          el.getAttribute("data-testid") ??
          el.getAttribute("data-area")!,
      );
    const covered = [
      ...document.querySelectorAll('[data-area="battlefield"] [data-card-id], button[data-pick]'),
    ]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return top === null || d.contains(top);
      })
      .map((el) => el.getAttribute("aria-label") ?? el.getAttribute("data-card-id") ?? "?");
    const root = document.documentElement;
    return {
      scroll:
        root.scrollHeight > innerHeight || root.scrollWidth > innerWidth
          ? `${root.scrollWidth}x${root.scrollHeight}`
          : null,
      zones,
      covered,
    };
  }, DECISION);
}

/** `selector` sits inside the viewport and every clipping ancestor, and is on top at its centre. */
async function reachable(page: Page, selector: string) {
  return page.locator(selector).evaluate((el) => {
    const b = el.getBoundingClientRect();
    let inView = b.top >= 0 && b.left >= 0 && b.bottom <= innerHeight && b.right <= innerWidth;
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const style = getComputedStyle(p);
      if (style.overflowX === "visible" && style.overflowY === "visible") continue;
      const pb = p.getBoundingClientRect();
      if (b.top < pb.top - 0.5 || b.bottom > pb.bottom + 0.5) inView = false;
    }
    const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    return {
      inView,
      hit: top !== null && (top === el || el.contains(top)),
      box: `${Math.round(b.left)},${Math.round(b.top)} ${Math.round(b.width)}x${Math.round(b.height)}`,
    };
  });
}

async function clickCentre(page: Page, selector: string) {
  const box = (await page.locator(selector).boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

for (const viewport of VIEWPORTS) {
  const phone = viewport.width < 900;
  const size = `${viewport.width}x${viewport.height}`;

  test(`choose objects keeps the candidates in reach, open or minimized, at ${size}`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "every viewport runs in the desktop project");
    test.setTimeout(90_000);
    await page.setViewportSize(viewport);
    for (const mode of ["", "&vs=bot&level=mestre"]) {
      const label = `${size}${mode ? " bot" : ""}`;
      await open(page, `/practice?scenario=decision-choose-objects${mode}`);
      const card = decision(page);
      await expect(card, label).toHaveAttribute("role", "dialog");
      const landscape = viewport.width === 844 && viewport.height === 390;
      if (landscape) {
        // #1309: targets on both sides fold the bar to one row at the bottom.
        await expect(card, label).toHaveAttribute("data-target-bar", "compact");
        const bar = (await card.boundingBox())!;
        expect(bar.y + bar.height, `${label}: compact bar at the bottom`).toBeGreaterThanOrEqual(
          viewport.height - 1,
        );
        expect(bar.height, `${label}: compact bar height`).toBeLessThanOrEqual(52);
      } else if (phone) {
        await expectDecisionCentred(page, label);
      } else {
        // #1451: no desktop o painel sai do centro para descobrir os candidatos.
        await expect
          .poll(async () => (await layout(page)).covered, {
            message: `${label}: candidates under the open dialog`,
          })
          .toEqual([]);
        const panel = (await card.boundingBox())!;
        const field = (await page.locator('[data-area="field"]').boundingBox())!;
        expect(panel.x, `${label}: inside the field`).toBeGreaterThanOrEqual(field.x);
        expect(panel.y, `${label}: inside the field`).toBeGreaterThanOrEqual(field.y);
        expect(panel.x + panel.width, label).toBeLessThanOrEqual(field.x + field.width);
        expect(panel.y + panel.height, label).toBeLessThanOrEqual(field.y + field.height);
        const first = page.locator("button[data-pick]").first();
        await clickCentre(page, "button[data-pick] >> nth=0");
        await expect(first, label).toHaveAttribute("aria-pressed", "true");
        // Desfaz a escolha: o resto do teste parte do zero.
        await clickCentre(page, "button[data-pick] >> nth=0");
        await expect(first, label).toHaveAttribute("aria-pressed", "false");
      }
      const toggle = card.locator("form button[aria-controls]");
      const confirm = `${DECISION} button[type="submit"]`;
      if (!phone) {
        await expect(toggle, label).toBeHidden();
        continue;
      }
      await expect(toggle, label).toBeVisible();
      // The list opens on demand and closes again; Confirm stays reachable.
      await expect(card.locator("form > ul"), label).toBeHidden();
      await toggle.click();
      await expect(toggle, label).toHaveAttribute("aria-expanded", "true");
      const items = card.locator("form > ul button");
      await expect(items.first(), label).toBeVisible();
      expect(await items.count(), label).toBeGreaterThanOrEqual(4);
      const item = await reachable(page, `${DECISION} form > ul li:first-child button`);
      expect(item.inView && item.hit, `${label}: list item ${item.box}`).toBe(true);
      const withList = await reachable(page, confirm);
      expect(
        withList.inView && withList.hit,
        `${label}: Confirm with the list ${withList.box}`,
      ).toBe(true);
      await toggle.click();
      await expect(card.locator("form > ul"), label).toBeHidden();

      // The centred dialog may cover candidates; Minimize is the clear path to
      // tap the table, then Show decision brings the counter/Confirm back.
      await card.getByRole("button", { name: "Minimize" }).click();
      await expect(card, label).toHaveAttribute("data-collapsed", "true");
      const before = await layout(page);
      expect(before.scroll, `${label}: page scroll`).toBeNull();
      expect(before.covered, `${label}: candidates under the minimized bar`).toEqual([]);
      const candidate = page.locator("button[data-pick]").first();
      await clickCentre(page, "button[data-pick] >> nth=0");
      await expect(candidate, label).toHaveAttribute("aria-pressed", "true");
      await page.getByRole("button", { name: "Show decision" }).click();
      await expect(card, label).toHaveAttribute("role", "dialog");
      await expect(card.getByTestId("objects-counter"), label).toContainText("1 of");
      const ok = await reachable(page, confirm);
      expect(ok.inView, `${label}: Confirm ${ok.box}`).toBe(true);
      expect(ok.hit, `${label}: Confirm covered`).toBe(true);
      await clickCentre(page, confirm);
      await expect(page.locator(TABLE), label).not.toHaveAttribute("data-decision", "pending");
    }
  });

  test(`assigning damage is centred and Minimize exposes the units at ${size}`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "every viewport runs in the desktop project");
    test.setTimeout(90_000);
    await page.setViewportSize(viewport);
    for (const mode of ["", "&vs=bot&level=mestre"]) {
      const label = `${size}${mode ? " bot" : ""}`;
      await open(page, `/practice?scenario=assign-damage${mode}`);
      const sheet = decision(page);
      await expect(sheet, label).toHaveAttribute("role", "dialog");
      if (phone) await expect(sheet, label).toHaveAttribute("data-table-prompt", "true");
      await expectDecisionCentred(page, label);
      const confirm = `${DECISION} button[type="submit"]`;
      await expect(page.locator(confirm), label).toHaveText("Confirm damage");
      const ok = await reachable(page, confirm);
      expect(ok.inView, `${label}: Confirm damage ${ok.box}`).toBe(true);
      expect(ok.hit, `${label}: Confirm damage covered`).toBe(true);
      // Minimizing gives the battlefield units back, with no scroll.
      await sheet.getByRole("button", { name: "Minimize" }).click();
      await expect(sheet, label).toHaveAttribute("data-collapsed", "true");
      const report = await layout(page);
      expect(report.scroll, `${label}: page scroll`).toBeNull();
      expect(report.covered, `${label}: battlefield units under the minimized bar`).toEqual([]);
      expect(report.zones, `${label}: bot strip under the minimized bar`).not.toContain(
        "bot-status",
      );
    }
  });
}
