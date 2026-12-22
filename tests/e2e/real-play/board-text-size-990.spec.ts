import { expect, type Locator, type Page } from "@playwright/test";
import { answer, playFromHand, regionCards, startMatch } from "../../../scripts/play/driver";
import { openSetup } from "../helpers";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 6;

// #990: the board text size slider scales the Might badge from the hand-played
// unit on a real match, persists after reload and leaves the pile counters alone.
// Seed 6 + akali opens with Entrenched Boar, played from the hand into the Base.

const badgeOf = (page: Page): Locator =>
  page.getByRole("region", { name: "Your Base" }).locator("[data-might]").first();

interface BadgeMetrics {
  readonly fontSize: number;
  readonly width: number;
  readonly height: number;
  readonly text: string;
  readonly insideCard: boolean;
  readonly noClip: boolean;
  readonly scale: string;
}

async function badgeMetrics(page: Page): Promise<BadgeMetrics> {
  return badgeOf(page).evaluate((node) => {
    const style = getComputedStyle(node);
    const box = node.getBoundingClientRect();
    const card = node.closest('[role="img"]')!.getBoundingClientRect();
    const table = document.querySelector<HTMLElement>('[data-testid="table"]')!;
    return {
      fontSize: parseFloat(style.fontSize),
      width: box.width,
      height: box.height,
      text: node.textContent?.trim() ?? "",
      insideCard:
        box.left >= card.left - 1 &&
        box.right <= card.right + 1 &&
        box.top >= card.top - 1 &&
        box.bottom <= card.bottom + 1,
      noClip:
        node.scrollWidth <= node.clientWidth + 1 && node.scrollHeight <= node.clientHeight + 1,
      scale: table.style.getPropertyValue("--board-text-scale"),
    };
  });
}

async function pileMetrics(page: Page) {
  return page.locator('[data-testid="table"] [data-testid="pile-count"]').evaluateAll((nodes) =>
    nodes.map((node) => {
      const box = node.getBoundingClientRect();
      return {
        text: node.textContent?.trim() ?? "",
        fontSize: parseFloat(getComputedStyle(node).fontSize),
        width: Math.round(box.width * 10) / 10,
        height: Math.round(box.height * 10) / 10,
      };
    }),
  );
}

/** Every visible Might badge on the board stays inside its card and unclipped. */
async function clippingViolations(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-testid="table"] [data-might]')].flatMap(
      (node) => {
        const box = node.getBoundingClientRect();
        if (box.width === 0 || box.height === 0) return [];
        const card = node.closest('[role="img"]')!.getBoundingClientRect();
        const inside =
          box.left >= card.left - 1 &&
          box.right <= card.right + 1 &&
          box.top >= card.top - 1 &&
          box.bottom <= card.bottom + 1;
        const noClip =
          node.scrollWidth <= node.clientWidth + 1 && node.scrollHeight <= node.clientHeight + 1;
        return inside && noClip
          ? []
          : [`${node.textContent?.trim()}: inside=${inside} noClip=${noClip}`];
      },
    ),
  );
}

async function expectNoPageScroll(page: Page, at: string) {
  const metrics = await page.evaluate(() => ({
    sh: document.documentElement.scrollHeight,
    sw: document.documentElement.scrollWidth,
    ih: innerHeight,
    iw: innerWidth,
  }));
  expect(metrics.sh, `${at}: vertical scroll`).toBe(metrics.ih);
  expect(metrics.sw, `${at}: horizontal scroll`).toBe(metrics.iw);
}

test("#990: the Display text size slider grows the board Might, persists and keeps piles intact", async ({
  page,
  proof,
}, testInfo) => {
  proof.seed = SEED;
  await startMatch(page, { deck: "akali", seed: SEED, skipAnimation: true });
  await playFromHand(page, "Entrenched Boar");
  await answer(page, true);
  await expect
    .poll(async () => (await regionCards(page, "Your Base")).join(" | "))
    .toContain("Entrenched Boar");
  await expect(badgeOf(page)).toBeVisible();

  const before = await badgeMetrics(page);
  const pilesBefore = await pileMetrics(page);
  expect(pilesBefore.length, "pile counters visible").toBeGreaterThanOrEqual(2);
  proof.note(
    `Default ${before.scale}: Might ${before.text} badge ${before.fontSize}px (${before.width.toFixed(1)}x${before.height.toFixed(1)})`,
  );
  expect(before.scale).toBe("1.3");
  expect(before.fontSize).toBeCloseTo(13);
  expect(before.insideCard).toBe(true);
  expect(before.noClip).toBe(true);
  await proof.shot("1-board-might-default-130");

  await openSetup(page);
  const slider = page.getByTestId("board-text-scale");
  await expect(slider).toBeVisible();
  // Keyboard focus ring: Tab from the drawer's Close button reaches the slider with focus-visible
  // (after the Main button radio group added in #1294).
  await page.getByRole("button", { name: "Close setup" }).focus();
  for (let i = 0; i < 4; i += 1) {
    if (await slider.evaluate((node) => node === document.activeElement)) break;
    await page.keyboard.press("Tab");
  }
  await expect(slider).toBeFocused();
  const focusRing = await slider.evaluate((node) => {
    const style = getComputedStyle(node);
    return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
  });
  expect(focusRing.style).toBe("solid");
  expect(focusRing.width).toBeGreaterThanOrEqual(2);
  await expect(slider).toHaveValue("130");
  await expect(slider).toHaveAttribute("aria-valuetext", "130%");
  await expect(slider).toHaveAttribute("min", "100");
  await expect(slider).toHaveAttribute("max", "160");
  await expect(page.getByTestId("board-text-scale-value")).toHaveText("130%");
  const inputBox = (await slider.boundingBox())!;
  expect(inputBox.height, "range touch target").toBeGreaterThanOrEqual(44);

  // Keyboard: Home reaches the minimum and End the maximum, live on the board.
  await slider.focus();
  await expect(slider).toBeFocused();
  await page.keyboard.press("Home");
  await expect(slider).toHaveValue("100");
  await expect(slider).toHaveAttribute("aria-valuetext", "100%");
  await expect(page.getByTestId("board-text-scale-value")).toHaveText("100%");
  // #1041: while Setup is open the board is inert; close it to read the live change.
  await page.getByRole("button", { name: "Close setup" }).click();
  await expect(page.getByTestId("practice-setup")).toHaveCount(0);
  expect((await badgeMetrics(page)).fontSize).toBeCloseTo(10);

  await openSetup(page);
  const openedSlider = page.getByTestId("board-text-scale");
  await expect(openedSlider).toHaveValue("100");
  await openedSlider.focus();
  await page.keyboard.press("End");
  await expect(openedSlider).toHaveValue("160");
  await expect(openedSlider).toHaveAttribute("aria-valuetext", "160%");
  await expect(page.getByTestId("board-text-scale-value")).toHaveText("160%");
  expect(await page.evaluate(() => localStorage.getItem("riftbound.boardTextScale"))).toBe("160");
  await page.getByRole("button", { name: "Close setup" }).click();
  await expect(page.getByTestId("practice-setup")).toHaveCount(0);

  const after = await badgeMetrics(page);
  const pilesAfter = await pileMetrics(page);
  proof.note(
    `Max ${after.scale}: Might ${after.text} badge ${after.fontSize}px (${after.width.toFixed(1)}x${after.height.toFixed(1)})`,
  );
  expect(after.fontSize).toBeCloseTo(16);
  expect(after.fontSize).toBeGreaterThan(before.fontSize);
  expect(after.width).toBeGreaterThan(before.width);
  expect(after.height).toBeGreaterThan(before.height);
  expect(after.text).toBe(before.text);
  expect(after.insideCard, "badge stays inside its card").toBe(true);
  expect(after.noClip, "badge text is not clipped").toBe(true);
  expect(pilesAfter, "pile counters keep their computed size").toEqual(pilesBefore);
  expect(await clippingViolations(page), "all visible badges fit their cards").toEqual([]);
  await expectNoPageScroll(page, `${testInfo.project.name} max ${after.scale}`);
  await proof.shot("2-board-might-max-160");

  // Reload: the match resumes and the stored size is applied before touching anything.
  await page.reload();
  await expect(page.getByTestId("match-table")).toBeVisible();
  await expect(page.getByRole("region", { name: "Your Base" }).locator("[data-might]")).toHaveCount(
    1,
  );
  await expect.poll(async () => (await badgeMetrics(page)).fontSize).toBeCloseTo(16);
  const reloaded = await badgeMetrics(page);
  proof.note(`After reload: ${reloaded.scale}, Might badge ${reloaded.fontSize}px`);
  expect(reloaded.scale).toBe("1.6");
  await openSetup(page);
  await expect(page.getByTestId("board-text-scale")).toHaveValue("160");
  await expect(page.getByTestId("board-text-scale")).toHaveAttribute("aria-valuetext", "160%");
  await page.getByRole("button", { name: "Close setup" }).click();

  // Layout at the max across the requested viewports (worst case for clipping/scroll).
  const viewports =
    testInfo.project.name === "desktop"
      ? [
          { width: 1440, height: 900 },
          { width: 1920, height: 1080 },
        ]
      : [
          { width: 390, height: 844 },
          { width: 360, height: 740 },
          { width: 844, height: 390 },
        ];
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    const at = `${viewport.width}x${viewport.height}`;
    await expect(page.getByTestId("table")).toBeVisible();
    await page.waitForTimeout(200);
    const metrics = await badgeMetrics(page);
    expect(metrics.insideCard, `${at}: badge inside card`).toBe(true);
    expect(metrics.noClip, `${at}: badge not clipped`).toBe(true);
    expect(await clippingViolations(page), `${at}: all badges fit`).toEqual([]);
    await expectNoPageScroll(page, `${at} max`);
  }
});
