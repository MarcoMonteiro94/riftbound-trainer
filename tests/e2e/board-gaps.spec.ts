import { expect, test, type Locator, type Page } from "@playwright/test";
import { useClassicMainButton } from "./helpers";

test.beforeEach(async ({ page }) => {
  await useClassicMainButton(page);
});

// #594 (audit 3): who starts sits inside the field on desktop, the bands touch the
// battlefields at 1440, the owner of the top chain item sees Resolve, and the
// landscape action column shows the phase under End Turn; none of it scrolls.
type Box = { x: number; y: number; width: number; height: number };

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

async function box(locator: Locator): Promise<Box> {
  const found = await locator.boundingBox();
  expect(found).not.toBeNull();
  return found!;
}

const overlaps = (a: Box, b: Box) =>
  Math.min(a.x + a.width, b.x + b.width) > Math.max(a.x, b.x) &&
  Math.min(a.y + a.height, b.y + b.height) > Math.max(a.y, b.y);

test.describe("board gaps from audit 3 (#594)", () => {
  test.skip(({ isMobile }) => isMobile, "each case sets its own viewport");

  test("1440x900: who starts is two 1110x240 panels inside the field", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/practice?seed=1&vs=hotseat");
    await page.getByRole("button", { name: "Keep hand" }).click();
    await page.getByRole("button", { name: "Keep hand" }).click();
    const ready = page.getByTestId("ready-to-start");
    await expect(ready).toBeVisible();
    const field = await box(page.locator('[data-area="field"]'));
    const panel = await box(page.locator('[data-area="panel"]'));
    for (const side of ["opponent", "you"] as const) {
      const starter = await box(ready.locator(`[data-side="${side}"]`).first());
      expect(Math.round(starter.width), `${side}: width`).toBe(1110);
      expect(Math.round(starter.height), `${side}: height`).toBe(240);
      expect(starter.x, `${side}: inside the field`).toBeGreaterThanOrEqual(field.x);
      expect(starter.x + starter.width, `${side}: inside the field`).toBeLessThanOrEqual(
        field.x + field.width,
      );
      expect(overlaps(starter, panel), `${side}: clear of the side panel`).toBe(false);
    }
    // The side panel stays visible beside the overlay.
    const layer = await box(ready);
    expect(layer.x + layer.width).toBeLessThanOrEqual(panel.x);
    // A tip never covers who starts.
    const tip = page.getByTestId("onboarding-tip");
    if (await tip.isVisible()) {
      const tipBox = await box(tip);
      for (const label of await ready.getByTestId("starter-label").all()) {
        expect(overlaps(tipBox, await box(label)), "tip over a starter title").toBe(false);
      }
    }
    await expectNoPageScroll(page, "1440x900 ready");
  });

  test("1440x900: battlefields are full rectangles that both bands touch", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/practice?scenario=occupied-battlefield");
    const battlefields = await box(page.getByRole("region", { name: "Battlefields" }));
    // Spec §3: 291px tall at y=304-595.
    expect(Math.abs(battlefields.y - 304)).toBeLessThanOrEqual(8);
    expect(Math.round(battlefields.height)).toBe(291);
    const opponentRow = await box(page.locator('[data-area="opponent"] > :first-child'));
    const yourRow = await box(page.locator('[data-area="you"] > :first-child'));
    const above = battlefields.y - (opponentRow.y + opponentRow.height);
    const below = yourRow.y - (battlefields.y + battlefields.height);
    expect(above, "gap above the battlefields").toBeLessThanOrEqual(8);
    expect(above).toBeGreaterThanOrEqual(0);
    expect(below, "gap below the battlefields").toBeLessThanOrEqual(8);
    expect(below).toBeGreaterThanOrEqual(0);
    // The opponent's hand stays at the top edge.
    const opponentHand = await box(page.locator('[data-area="opponent"] > :last-child'));
    expect(opponentHand.y).toBeLessThan(opponentRow.y);
    for (const battlefield of await page.locator('[data-area="battlefield"]').all()) {
      const sides = await battlefield.evaluate((el) => {
        const style = getComputedStyle(el);
        return (["top", "right", "bottom", "left"] as const).filter(
          (side) =>
            parseFloat(style.getPropertyValue(`border-${side}-width`)) > 0 &&
            style.getPropertyValue(`border-${side}-color`) !== "rgba(0, 0, 0, 0)",
        );
      });
      expect(sides).toEqual(["top", "right", "bottom", "left"]);
    }
    await expectNoPageScroll(page, "1440x900 board");
  });

  test("390x844: the owner of the top chain item sees Resolve", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/practice?scenario=spell-on-chain");
    const action = page
      .getByRole("region", { name: "Chain", exact: true })
      .getByTestId("chain-action");
    await expect(action).toHaveText("Resolve");
    await expectNoPageScroll(page, "390x844 chain");
    await action.click();
    // Hot-seat: Priority goes to Player 2, whose pass now resolves the spell.
    await expect(page.getByTestId("active-seat")).toHaveText("Player 2");
    await expect(page.getByTestId("chain-action")).toHaveText("Resolve");
    await page.getByTestId("chain-action").click();
    await expect(page.getByRole("button", { name: "End Turn" })).toBeVisible();
    await expectNoPageScroll(page, "390x844 resolved");
  });

  test("844x390: the phase shows under End Turn without scroll", async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto("/practice?scenario=occupied-battlefield");
    const phase = page.getByTestId("phase-label");
    await expect(phase).toBeVisible();
    await expect(phase).toContainText(/main phase/i);
    const label = await box(phase);
    const endTurn = await box(page.getByRole("button", { name: "End Turn" }));
    const plate = await box(page.getByTestId("player-plate-you"));
    expect(label.y, "under End Turn").toBeGreaterThanOrEqual(endTurn.y + endTurn.height);
    expect(label.y + label.height, "above the plate").toBeLessThanOrEqual(plate.y);
    expect(label.height).toBeGreaterThanOrEqual(24);
    expect(
      await phase.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      "phase label cut short",
    ).toBe(true);
    await expectNoPageScroll(page, "844x390 board");
  });

  test("844x390: with the chain open the phase stays whole, clear of the chain card", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto("/practice?scenario=chain-stack");
    const phase = page.getByTestId("phase-label");
    await expect(phase).toBeVisible();
    await expect(phase).toContainText(/main phase/i);
    const chain = page.getByRole("region", { name: "Chain", exact: true });
    await expect(chain.getByTestId("chain-action")).toBeVisible();
    const label = await box(phase);
    const card = await box(chain);
    const intersects =
      label.x < card.x + card.width &&
      card.x < label.x + label.width &&
      label.y < card.y + card.height &&
      card.y < label.y + label.height;
    expect(
      intersects,
      `phase ${JSON.stringify(label)} under the chain ${JSON.stringify(card)}`,
    ).toBe(false);
    // Nothing paints over it: its corners and centre hit the label itself.
    const covered = await phase.evaluate((el) => {
      // It ignores the pointer (it is a label); let hit testing see it here.
      el.style.pointerEvents = "auto";
      const r = el.getBoundingClientRect();
      const points: [number, number][] = [
        [r.left + 4, r.top + 4],
        [r.right - 4, r.top + 4],
        [r.left + r.width / 2, r.top + r.height / 2],
        [r.left + 4, r.bottom - 4],
        [r.right - 4, r.bottom - 4],
      ];
      const hidden = points.filter(
        ([x, y]) => !el.contains(document.elementFromPoint(x, y)),
      ).length;
      el.style.pointerEvents = "";
      return hidden;
    });
    expect(covered, "points of the phase covered").toBe(0);
    expect(
      await phase.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      "phase label cut short",
    ).toBe(true);
    const plate = await box(page.getByTestId("player-plate-you"));
    expect(label.y + label.height, "above the plate").toBeLessThanOrEqual(plate.y);
    await expectNoPageScroll(page, "844x390 chain");
  });
});
