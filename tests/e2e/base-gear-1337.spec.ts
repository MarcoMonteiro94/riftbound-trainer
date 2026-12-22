import { expect, test, type Locator, type Page } from "@playwright/test";
import { setOverlayTheme } from "./support/overlay-matrix";
import { waitForBoard } from "./helpers";

// #1337: every card button in the Base uses the table's own transparent button style,
// never the browser's default grey button background, in every Gear state
// (selectable, selected, read-only, exhausted), at the four viewports and both themes.
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 2560, height: 1300 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
] as const;
const THEMES = ["dark", "light"] as const;

interface ButtonLook {
  readonly label: string;
  readonly backgroundColor: string;
  readonly backgroundImage: string;
  readonly borderStyle: string;
  readonly pressed: string | null;
}

function baseButtons(page: Page): Locator {
  return page.locator('[aria-label="Your Base"] button');
}

async function looks(page: Page): Promise<ButtonLook[]> {
  return baseButtons(page).evaluateAll((els) =>
    els.map((el) => {
      const style = getComputedStyle(el);
      return {
        label: el.getAttribute("aria-label") ?? el.textContent?.trim() ?? "",
        backgroundColor: style.backgroundColor,
        backgroundImage: style.backgroundImage,
        borderStyle: style.borderTopStyle,
        pressed: el.getAttribute("aria-pressed"),
      };
    }),
  );
}

function expectTransparent(buttons: readonly ButtonLook[], where: string, state: string) {
  expect(buttons.length, `${where} ${state}: Base has card buttons`).toBeGreaterThanOrEqual(4);
  for (const button of buttons) {
    expect(button.backgroundColor, `${where} ${state}: ${button.label} background`).toBe(
      "rgba(0, 0, 0, 0)",
    );
    expect(button.backgroundImage, `${where} ${state}: ${button.label} background image`).toBe(
      "none",
    );
    expect(button.borderStyle, `${where} ${state}: ${button.label} border`).not.toBe("outset");
  }
}

test.describe("Base Gear buttons have no browser background (#1337)", () => {
  test.skip(({ isMobile }) => isMobile, "the desktop project sets all four viewports");
  test.setTimeout(180_000);

  test("selectable, read-only and exhausted Base Gears stay transparent in both themes and four viewports", async ({
    page,
  }) => {
    await page.goto("/practice?scenario=base-gear-1337");
    await expect(page.getByTestId("match-table")).toBeVisible();
    await expect(page.locator('[aria-label="Your Base"]')).toBeVisible();

    for (const viewport of VIEWPORTS) {
      for (const theme of THEMES) {
        const where = `${viewport.width}x${viewport.height} ${theme}`;
        await page.setViewportSize(viewport);
        await setOverlayTheme(page, theme);
        await waitForBoard(page);

        const before = await looks(page);
        const labels = before.map((button) => button.label).join(" | ");
        expect(labels, `${where}: selectable Gear`).toContain("Selectable Gear");
        expect(labels, `${where}: read-only Gear`).toContain("Read Only Gear");
        expect(labels, `${where}: exhausted Gear`).toContain("Exhausted Gear");
        expect(
          before.some((button) => button.label.includes("Exhausted Gear")),
          `${where}: exhausted Gear is a button`,
        ).toBe(true);
        expectTransparent(before, where, "selectable/read-only/exhausted");

        // A selected Gear (gold ring) keeps the same transparent background.
        const gearButtons = baseButtons(page).filter({
          has: page.locator('[data-card-type="gear"]'),
        });
        const select = baseButtons(page)
          .filter({
            has: page.locator('[data-card-type="gear"]'),
          })
          .and(page.locator('[aria-label^="Select Selectable Gear"]'));
        await expect(select, `${where}: one selectable Gear`).toHaveCount(1);
        await select.click();
        await expect(select, `${where}: Gear selected`).toHaveAttribute("aria-pressed", "true");
        const selected = await looks(page);
        expectTransparent(selected, where, "selected");
        expect(
          selected.find((button) => button.label.includes("Selectable Gear"))?.pressed,
          `${where}: selected state recorded`,
        ).toBe("true");
        expect(gearButtons).toHaveCount(3);
        // Click again so the next viewport/theme starts unselected.
        await select.click();
        await expect(select).toHaveAttribute("aria-pressed", "false");
      }
    }
  });
});
