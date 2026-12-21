import { expect, test, type Locator, type Page } from "@playwright/test";

// #537: each decision sits on what it decides. The chain's Pass/Resolve is on
// the chain panel (desktop) or the chain card (phones); Pass Focus is on the
// showdown prompt beside the contested battlefield (a strip on phones), which
// also shows who holds Focus; a conquest shows its point at the same place;
// desktop combat damage sits beside the contested battlefield. All in the
// five viewports, with no page scroll.
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 844, height: 390 },
] as const;

const action = (page: Page) => page.getByTestId("chain-action");
const prompt = (page: Page) => page.getByTestId("battlefield-prompt");
const chain = (page: Page) => page.getByRole("region", { name: "Chain", exact: true });

async function expectNoPageScroll(page: Page, label: string) {
  const size = await page.evaluate(() => ({
    sh: document.scrollingElement!.scrollHeight,
    sw: document.scrollingElement!.scrollWidth,
    h: window.innerHeight,
    w: window.innerWidth,
  }));
  expect(size.sh, `${label}: vertical page scroll`).toBeLessThanOrEqual(size.h);
  expect(size.sw, `${label}: horizontal page scroll`).toBeLessThanOrEqual(size.w);
}

async function expectInViewport(page: Page, locator: Locator, label: string) {
  const box = (await locator.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(box, `${label}: on screen`).not.toBeNull();
  expect(box.x, `${label}: left edge`).toBeGreaterThanOrEqual(-1);
  expect(box.y, `${label}: top edge`).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width, `${label}: right edge`).toBeLessThanOrEqual(viewport.width + 1);
  expect(box.y + box.height, `${label}: bottom edge`).toBeLessThanOrEqual(viewport.height + 1);
}

const isPhone = (viewport: { width: number; height: number }) =>
  viewport.width < 900 || viewport.height <= 500;

test.describe("decisions beside the battlefield or the chain (#537)", () => {
  test.skip(({ isMobile }) => isMobile, "one pass sets each viewport itself");
  test.setTimeout(180_000);

  test("Resolve sits on the chain and resolves it (#594: the owner sees Resolve too)", async ({
    page,
  }) => {
    for (const viewport of VIEWPORTS) {
      const label = `${viewport.width}x${viewport.height}`;
      await page.setViewportSize(viewport);
      await page.goto("/practice?scenario=spell-on-chain");
      await expect(action(page)).toHaveCount(1);
      // On the chain itself, not in the action column.
      await expect(chain(page).getByTestId("chain-action")).toHaveText("Resolve");
      await expect(page.getByTestId("chain-dock").first()).toHaveAttribute("data-moved", "chain");
      await expectInViewport(page, action(page), `${label} pass`);
      await expectNoPageScroll(page, label);
      if (isPhone(viewport)) {
        expect((await action(page).boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
      }
      await action(page).click();
      // Hot-seat: p2 now holds Priority; p1 already passed, so this pass resolves the spell.
      await expect(page.getByTestId("active-seat")).toHaveText("Player 2");
      await expect(chain(page).getByTestId("chain-action")).toHaveText("Resolve");
      await expectInViewport(page, action(page), `${label} resolve`);
      await action(page).click();
      // The chain is empty: the action goes back to the column as End Turn.
      await expect(action(page)).toHaveAttribute("data-place", "column");
      await expectNoPageScroll(page, `${label} resolved`);
    }
  });

  test("a Showdown shows the fight, Focus and Pass Focus beside its battlefield", async ({
    page,
  }) => {
    for (const viewport of VIEWPORTS) {
      const label = `${viewport.width}x${viewport.height}`;
      await page.setViewportSize(viewport);
      await page.goto("/practice?scenario=showdown");
      await expect(prompt(page)).toHaveAttribute("data-mode", "showdown");
      await expect(prompt(page)).toBeVisible();
      await expect(prompt(page).getByTestId("battlefield-prompt-focus")).toHaveText("Focus: You");
      await expect(prompt(page).getByTestId("chain-action")).toHaveText("Pass Focus");
      await expect(action(page)).toHaveCount(1);
      await expectInViewport(page, prompt(page), `${label} prompt`);
      await expectNoPageScroll(page, label);
      // The prompt never covers the units fighting at the battlefield.
      const box = (await prompt(page).boundingBox())!;
      const units = page.locator(
        `[data-battlefield-id="${await prompt(page).getAttribute("data-battlefield")}"] [role="img"]`,
      );
      for (const unit of await units.all()) {
        const u = (await unit.boundingBox())!;
        const overlap =
          box.x < u.x + u.width &&
          box.x + box.width > u.x &&
          box.y < u.y + u.height &&
          box.y + box.height > u.y;
        expect(overlap, `${label}: prompt covers a unit`).toBe(false);
      }
    }
  });

  test("a conquest shows its point where the showdown was decided", async ({ page }) => {
    for (const viewport of VIEWPORTS) {
      const label = `${viewport.width}x${viewport.height}`;
      await page.setViewportSize(viewport);
      await page.goto("/practice?scenario=showdown");
      await action(page).click();
      await expect(page.getByTestId("active-seat")).toHaveText("Player 2");
      await expect(prompt(page).getByTestId("battlefield-prompt-focus")).toHaveText("Focus: You");
      await action(page).click();
      // Nobody defends: p1 conquers the battlefield and scores.
      await expect(prompt(page)).toHaveAttribute("data-mode", "conquest");
      await expect(page.getByTestId("conquest-note")).toContainText(/conquered a-bf-2\s*\+1/);
      await expectInViewport(page, prompt(page), `${label} conquest`);
      await expectNoPageScroll(page, `${label} conquest`);
      // It steps aside on its own.
      await expect(prompt(page)).toHaveCount(0, { timeout: 5_000 });
    }
  });

  test("combat damage is assigned in a centred decision in every viewport", async ({ page }) => {
    for (const viewport of VIEWPORTS) {
      const label = `${viewport.width}x${viewport.height}`;
      await page.setViewportSize(viewport);
      await page.goto("/practice?scenario=assign-damage");
      const sheet = page.getByTestId("decision");
      await expect(sheet).toHaveAttribute("role", "dialog");
      await expect(sheet).toHaveAttribute("aria-modal", "true");
      await expect(sheet).toHaveAttribute("data-layout", "prompt");
      await expectInViewport(page, sheet.getByRole("button", { name: /Confirm/ }), label);
      await expectNoPageScroll(page, label);
      const box = (await sheet.boundingBox())!;
      expect(
        Math.abs(box.x + box.width / 2 - viewport.width / 2),
        `${label}: centred x`,
      ).toBeLessThanOrEqual(1.5);
      expect(
        Math.abs(box.y + box.height / 2 - viewport.height / 2),
        `${label}: centred y`,
      ).toBeLessThanOrEqual(1.5);
      // Minimize gives the board back when the panel sits over the units.
      await sheet.getByRole("button", { name: "Minimize" }).click();
      await expect(page.getByTestId("decision")).toHaveAttribute("data-collapsed", "true");
      await expect(page.locator('[data-testid="match-table"]')).not.toHaveAttribute("inert", "");
      await page.getByRole("button", { name: "Show decision" }).click();
      await expect(page.getByTestId("decision")).toHaveAttribute("role", "dialog");
    }
  });
});
