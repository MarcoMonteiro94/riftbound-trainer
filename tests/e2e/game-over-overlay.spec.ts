import { expect, test, type Page } from "@playwright/test";
import { clickHeaderButton, closeSetup, openSetup } from "./helpers";

// #502 (spec §9, audit G4): the game ends over the final board. The board stays
// rendered and frozen, the result is a popover on top with one primary action and
// the others in an even row, it folds into a chip to show the whole board and opens
// again, Undo/Redo leave the header, and nothing scrolls in any viewport.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeEach(async ({ page }) => {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

const TABLE = '[data-testid="match-table"]';
const FIELD = '[data-area="field"]';

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 844, height: 390 },
  { width: 768, height: 1024 },
] as const;

async function concede(page: Page) {
  await page.goto("/practice?scenario=occupied-battlefield");
  await expect(page.locator(TABLE)).toBeVisible();
  await clickHeaderButton(page, "Concede");
  await page.getByRole("button", { name: "Concede game" }).click();
  await expect(page.getByTestId("game-result")).toBeVisible();
}

function noScroll(page: Page) {
  return page.evaluate(() => {
    const doc = document.scrollingElement!;
    return {
      height: doc.scrollHeight - window.innerHeight,
      width: doc.scrollWidth - window.innerWidth,
    };
  });
}

test("the result opens over the frozen final board, folds away and opens again", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewports are set per case");
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    await concede(page);
    const label = `${viewport.width}x${viewport.height}`;
    const result = page.getByTestId("game-result");

    // The final board is still there, frozen and inert under the result.
    const field = page.locator(FIELD);
    await expect(field, label).toHaveAttribute("data-frozen", "true");
    await expect(field, label).toHaveAttribute("inert", "");
    await expect(field.getByTestId("table"), label).toBeVisible();

    // Undo and Redo are gone from the header.
    const header = page.getByTestId("match-header");
    await expect(header.getByRole("button", { name: /^Undo/ }), label).toHaveCount(0);
    await expect(header.getByRole("button", { name: /^Redo/ }), label).toHaveCount(0);

    // #666: no Priority controls nor whose turn it is on the finished board.
    await expect(page.getByTestId("chain-action"), label).toHaveCount(0);
    await expect(page.getByTestId("phase-label"), label).toHaveCount(0);
    await expect(page.locator('[data-testid="match-notice"][data-kind="turn"]'), label).toHaveCount(
      0,
    );

    // The popover fits on screen, smaller than the board it covers.
    const box = (await result.boundingBox())!;
    const fieldBox = (await field.boundingBox())!;
    expect(box.y, label).toBeGreaterThanOrEqual(0);
    expect(box.x, label).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height, label).toBeLessThanOrEqual(viewport.height);
    expect(box.x + box.width, label).toBeLessThanOrEqual(viewport.width);
    expect(box.width * box.height, label).toBeLessThan(fieldBox.width * fieldBox.height);

    // Result, final score and turns, then New game and an even row of the rest (#666).
    await expect(result.getByRole("heading", { name: "Opponent wins" }), label).toBeVisible();
    await expect(result.getByLabel("Final score"), label).toContainText("Opponent");
    await expect(result.getByLabel("Match summary"), label).toContainText("Turns");
    const rematch = (await result.getByRole("button", { name: "New game" }).boundingBox())!;
    const row = result.getByTestId("result-secondary").locator("> *");
    await expect(row, label).toHaveText(["Replay same shuffle", "Change deck", "Back to Play"]);
    const cells = await row.evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      }),
    );
    // #499/#1287: "Replay same shuffle" takes its own row at any width, the other two share the row below.
    const even = cells.slice(1);
    expect(cells[0]!.y, label).toBeLessThan(cells[1]!.y);
    expect(cells[0]!.width, label).toBeGreaterThan(cells[1]!.width * 1.5);
    for (const cell of cells) {
      expect(Math.round(cell.height), label).toBeGreaterThanOrEqual(44);
      expect(cell.y, label).toBeGreaterThan(rematch.y);
    }
    for (const cell of even) {
      expect(Math.abs(cell.width - even[0]!.width), label).toBeLessThanOrEqual(1);
      expect(Math.abs(cell.y - even[0]!.y), label).toBeLessThanOrEqual(1);
    }
    const gaps = even.slice(1).map((cell, i) => cell.x - (even[i]!.x + even[i]!.width));
    for (const gap of gaps) expect(Math.abs(gap - gaps[0]!), label).toBeLessThanOrEqual(1);
    expect(await noScroll(page), label).toEqual({ height: 0, width: 0 });

    // Fold it: the whole board shows and takes the pointer; the chip opens it again.
    await result.getByRole("button", { name: "View board" }).click();
    await expect(result, label).toBeHidden();
    const chip = page.getByTestId("game-result-chip");
    await expect(chip, label).toBeVisible();
    await expect(chip, label).toBeFocused();
    await expect(chip, label).toContainText("Defeat");
    await expect(field, label).not.toHaveAttribute("inert", "");
    const chipBox = (await chip.boundingBox())!;
    expect(chipBox.y + chipBox.height, label).toBeLessThanOrEqual(viewport.height);
    expect(chipBox.height * chipBox.width, label).toBeLessThan(box.height * box.width);
    expect(await noScroll(page), label).toEqual({ height: 0, width: 0 });
    await chip.click();
    await expect(result, label).toBeVisible();
    await expect(result.getByRole("heading", { name: "Opponent wins" }), label).toBeFocused();

    // Escape folds it too.
    await page.keyboard.press("Escape");
    await expect(chip, label).toBeVisible();
    await chip.click();
    await expect(result, label).toBeVisible();
  }
});

test("the result enters in at most 250ms, and not at all with reduced motion", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "one viewport is enough");
  await concede(page);
  const motion = await page
    .getByTestId("game-result")
    .evaluate((el) => getComputedStyle(el).animationDuration);
  expect(parseFloat(motion) * (motion.endsWith("ms") ? 1 : 1000)).toBeLessThanOrEqual(250);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await concede(page);
  const reduced = await page
    .getByTestId("game-result")
    .evaluate((el) => getComputedStyle(el).animationName);
  expect(reduced).toBe("none");
});

const RESULT_VIEWPORTS = [
  { width: 360, height: 740 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
] as const;

test("the result buttons keep their text inside, and the card fits, at every width, theme and outcome", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewports are set per case");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/practice?seed=1&vs=hotseat");
  await expect(page.getByRole("heading", { name: /mulligan/i })).toBeVisible();
  await openSetup(page);
  const controls = page.getByRole("region", { name: "Practice" });
  await controls.getByLabel("Switch to the player who acts").uncheck();
  await controls.getByRole("button", { name: "Player 2" }).click();
  await closeSetup(page);
  await clickHeaderButton(page, "Concede");
  await page.getByRole("button", { name: "Concede game" }).click();
  const result = page.getByTestId("game-result");
  await expect(result.getByRole("heading", { name: "Opponent wins" })).toBeVisible();

  const checkResult = async (outcome: "win" | "loss") => {
    for (const viewport of RESULT_VIEWPORTS) {
      await page.setViewportSize(viewport);
      for (const theme of ["dark", "light"] as const) {
        await page.evaluate(
          (value) => document.documentElement.setAttribute("data-theme", value),
          theme,
        );
        const label = `${outcome} ${viewport.width}x${viewport.height} ${theme}`;
        const card = (await result.boundingBox())!;
        expect(card.x, label).toBeGreaterThanOrEqual(0);
        expect(card.y, label).toBeGreaterThanOrEqual(0);
        expect(card.x + card.width, label).toBeLessThanOrEqual(viewport.width);
        expect(card.y + card.height, label).toBeLessThanOrEqual(viewport.height);
        expect(await noScroll(page), label).toEqual({ height: 0, width: 0 });

        const buttons = await result.locator("button, a").evaluateAll((elements) =>
          elements.map((element) => {
            const style = getComputedStyle(element);
            const box = element.getBoundingClientRect();
            const range = document.createRange();
            range.selectNodeContents(element);
            const text = range.getBoundingClientRect();
            return {
              text: (element.textContent ?? "").trim(),
              scrollWidth: element.scrollWidth,
              clientWidth: element.clientWidth,
              box: { left: box.left, right: box.right, top: box.top, bottom: box.bottom },
              clearanceLeft: text.left - (box.left + parseFloat(style.borderLeftWidth)),
              clearanceRight: box.right - parseFloat(style.borderRightWidth) - text.right,
            };
          }),
        );
        expect(
          buttons.map((button) => button.text),
          label,
        ).toEqual(["View board", "New game", "Replay same shuffle", "Change deck", "Back to Play"]);
        for (const button of buttons) {
          expect(button.scrollWidth, `${label} ${button.text}`).toBeLessThanOrEqual(
            button.clientWidth,
          );
          expect(button.clearanceLeft, `${label} ${button.text}`).toBeGreaterThanOrEqual(8);
          expect(button.clearanceRight, `${label} ${button.text}`).toBeGreaterThanOrEqual(8);
          expect(button.box.left, `${label} ${button.text}`).toBeGreaterThanOrEqual(card.x);
          expect(button.box.right, `${label} ${button.text}`).toBeLessThanOrEqual(
            card.x + card.width,
          );
          expect(button.box.top, `${label} ${button.text}`).toBeGreaterThanOrEqual(card.y);
          expect(button.box.bottom, `${label} ${button.text}`).toBeLessThanOrEqual(
            card.y + card.height,
          );
        }
      }
    }
  };

  await checkResult("loss");

  await page.setViewportSize({ width: 1440, height: 900 });
  await result.getByRole("button", { name: "View board" }).click();
  await openSetup(page);
  await controls.getByRole("button", { name: "Player 1" }).click();
  await closeSetup(page);
  await page.getByTestId("game-result-chip").click();
  await expect(result.getByRole("heading", { name: "You win" })).toBeVisible();
  await checkResult("win");
});
