import { expect, test, type Page } from "@playwright/test";
import { closeMenu, closeSetup, openMenu, openSetup, waitForBoard } from "./helpers";

// #1296: Auto resolve Off / On / Hold. The countdown lives on the main button, in every
// position, with the same size and place as Resolve; it stops behind a modal or a hidden
// tab and never schedules animation frames. The real match from the hand (Hold, respond with
// a Reaction, the Chain goes on) is in real-play/auto-resolve-hold-1296.spec.ts.

const MODE_KEY = "riftbound.autoResolveTriggers";
const POSITION_KEY = "riftbound.mainButtonPosition";
const POSITIONS = ["center", "side", "hand", "table", "classic"] as const;
type Position = (typeof POSITIONS)[number];

/** --color-surface-3 and --color-surface in the dark theme, the default. */
const HOLD_BACKGROUND = "rgb(36, 54, 63)";
const RESOLVING_BACKGROUND = "rgb(24, 37, 45)";

const action = (page: Page) => page.getByTestId("chain-action");
const chainCount = (page: Page) =>
  page.locator('section[aria-label="Chain"] h2').first().textContent();

async function store(page: Page, mode: string, position: Position): Promise<void> {
  await page.addInitScript(
    (values) => {
      for (const [key, value] of values) window.localStorage.setItem(key!, value!);
    },
    [
      [MODE_KEY, mode],
      [POSITION_KEY, position],
    ],
  );
}

async function open(page: Page): Promise<void> {
  await page.goto("/practice?scenario=main-phase&vs=bot&level=facil");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await waitForBoard(page);
}

/** Casts your own spell from the hand: it stays on the Chain with your Priority. */
async function castSpell(page: Page): Promise<void> {
  await page
    .getByRole("list", { name: "Cards in your hand" })
    .getByRole("button", { name: /^Select a-spell,/ })
    .first()
    .click();
  await page
    .getByRole("button", { name: /^Auto pay for a-spell$/ })
    .or(page.getByRole("button", { name: "Confirm play" }))
    .first()
    .click();
}

/** A hidden dialog stops the countdown, so a screen can be measured while it holds still. */
async function freeze(page: Page, frozen: boolean): Promise<void> {
  await page.evaluate((on) => {
    document.getElementById("e2e-freeze")?.remove();
    if (!on) return;
    const node = document.createElement("div");
    node.id = "e2e-freeze";
    node.setAttribute("role", "dialog");
    node.hidden = true;
    document.body.append(node);
  }, frozen);
}

/** The same change Setup makes; the init script would overwrite it on a new load. */
async function choose(page: Page, mode: "on" | "hold" | "off"): Promise<void> {
  await page.evaluate(
    ([key, value]) => {
      window.localStorage.setItem(key!, value!);
      window.dispatchEvent(new Event("riftbound-auto-resolve-triggers-change"));
    },
    [MODE_KEY, mode],
  );
}

const background = (page: Page) =>
  action(page).evaluate((element) => getComputedStyle(element).backgroundColor);

async function box(page: Page) {
  const found = await action(page).boundingBox();
  expect(found, "the main button is on screen").not.toBeNull();
  const { x, y, width, height } = found!;
  return [x, y, width, height].map(Math.round);
}

const VIEWPORTS = {
  desktop: [{ width: 1440, height: 900 }],
  mobile: [
    { width: 390, height: 844 },
    { width: 844, height: 390 },
  ],
} as const;

for (const position of POSITIONS) {
  test(`${position}: Resolving, Hold and Resolve share the same size and place`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    await store(page, "hold", position);
    // #1296: the approved colors, the same in every position that draws a button.
    const painted = position !== "table";
    for (const viewport of VIEWPORTS[testInfo.project.name as keyof typeof VIEWPORTS]) {
      await page.setViewportSize(viewport);
      await open(page);
      await freeze(page, true);
      await castSpell(page);
      const name = position === "table" ? "aria-label" : null;
      const expectName = async (value: string) =>
        name === null
          ? expect(action(page)).toHaveText(value)
          : expect(action(page)).toHaveAttribute(name, value);

      await expectName("Hold");
      await expect(action(page)).not.toHaveAttribute("data-locked", "true");
      await expect(page.getByTestId("auto-pass-timer").first()).toBeVisible();
      if (position === "table") {
        await expect(page.getByText(/Resolving a-spell · (click|tap) to hold/)).toBeVisible();
      }
      const hold = await box(page);
      // The time bar stays inside whatever draws it: the button, or the table pill.
      const contained = await page
        .getByTestId("auto-pass-timer")
        .first()
        .evaluate((timer) => {
          const inner = timer.getBoundingClientRect();
          const outer = timer.parentElement!.getBoundingClientRect();
          return inner.left >= outer.left && inner.right <= outer.right + 0.5;
        });
      expect(contained, `${viewport.width}: time bar inside its owner`).toBe(true);
      const barWidth = (await page.getByTestId("auto-pass-timer").first().boundingBox())!.width;
      if (painted) expect(barWidth).toBeLessThanOrEqual(hold[2]!);
      if (painted) await expect.poll(() => background(page)).toBe(HOLD_BACKGROUND);

      // With a modal open the table hotspot ignores the tap, so it is closed first.
      if (position === "table") await freeze(page, false);
      await action(page).click();
      await expectName("Resolve");
      await expect(page.getByTestId("auto-pass-timer")).toHaveCount(0);
      expect(await box(page), `${viewport.width}: Resolve where Hold was`).toEqual(hold);
      if (painted) await expect.poll(() => background(page)).not.toBe(HOLD_BACKGROUND);
      const resolveBackground = await background(page);

      // On: "Resolving" takes no click and sits in the same place.
      await open(page);
      await choose(page, "on");
      await freeze(page, true);
      await castSpell(page);
      await expectName("Resolving");
      await expect(action(page)).toHaveAttribute("aria-disabled", "true");
      expect(await box(page), `${viewport.width}: Resolving where Hold was`).toEqual(hold);
      if (painted) {
        await expect.poll(() => background(page)).toBe(RESOLVING_BACKGROUND);
        expect(RESOLVING_BACKGROUND).not.toBe(resolveBackground);
      }
      const size = await page.evaluate(() => ({
        x: document.documentElement.scrollWidth - window.innerWidth,
        y: document.documentElement.scrollHeight - window.innerHeight,
      }));
      expect(size.x).toBeLessThanOrEqual(0);
      expect(size.y).toBeLessThanOrEqual(0);
    }
  });
}

test("the Chain resolves after 2 seconds, and Hold leaves no animation frame pending", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = window.requestAnimationFrame.bind(window);
    let count = 0;
    Object.defineProperty(window, "__rafCount", { configurable: true, get: () => count });
    window.requestAnimationFrame = (callback) => {
      count += 1;
      return original(callback);
    };
  });
  const frames = () =>
    page.evaluate(() => (window as unknown as { __rafCount: number }).__rafCount);
  await store(page, "hold", "center");
  await open(page);

  await castSpell(page);
  await expect(action(page)).toHaveText("Hold");
  const started = Date.now();
  await expect(action(page)).not.toHaveText("Hold", { timeout: 6_000 });
  expect(Date.now() - started).toBeGreaterThanOrEqual(1_500);
  await expect(page.locator('section[aria-label="Chain"][data-empty="true"]')).toHaveCount(1);

  await open(page);
  await castSpell(page);
  await action(page).click();
  await expect(action(page)).toHaveText("Resolve");
  // Past the 500ms lock and every transition, the table is still.
  await page.waitForTimeout(2_500);
  const before = await frames();
  await page.waitForTimeout(1_200);
  expect(await frames()).toBe(before);
  expect(await chainCount(page)).toContain("1");
});

test("choosing a Reaction stops the Hold countdown until Cancel or Confirm play", async ({
  page,
}) => {
  await store(page, "hold", "center");
  await page.goto("/practice?scenario=spell-on-chain&vs=bot&level=facil");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await waitForBoard(page);
  await expect(action(page)).toHaveText("Hold");
  const reaction = page
    .getByRole("list", { name: "Cards in your hand" })
    .getByRole("button", { name: /^Select a-reaction,/ })
    .first();
  const confirm = page.getByRole("button", { name: "Confirm play" });

  await reaction.click();
  await expect(confirm).toBeVisible();
  await page.waitForTimeout(2_600);
  expect(await chainCount(page)).toContain("1");
  await expect(confirm).toBeVisible();

  await page.getByTestId("play-action").getByRole("button", { name: "Cancel" }).click();
  const resumed = Date.now();
  await expect(action(page)).not.toHaveText("Hold", { timeout: 6_000 });
  expect(Date.now() - resumed).toBeGreaterThanOrEqual(1_500);

  await page.goto("/practice?scenario=spell-on-chain&vs=bot&level=facil");
  await waitForBoard(page);
  await expect(action(page)).toHaveText("Hold");
  await reaction.click();
  await confirm.click();
  await expect.poll(() => chainCount(page)).toContain("2");
});

test("dragging a card from the hand stops the Hold countdown", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "drag and drop is a pointer gesture");
  await store(page, "hold", "center");
  await page.goto("/practice?scenario=spell-on-chain&vs=bot&level=facil");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await waitForBoard(page);
  await expect(action(page)).toHaveText("Hold");
  await page
    .getByRole("list", { name: "Cards in your hand" })
    .getByRole("button", { name: /^Select a-reaction,/ })
    .first()
    .evaluate((element) => {
      element.dispatchEvent(
        new DragEvent("dragstart", { bubbles: true, dataTransfer: new DataTransfer() }),
      );
    });
  await page.waitForTimeout(2_600);
  expect(await chainCount(page)).toContain("1");
  await expect(page.getByTestId("auto-pass-timer").first()).toHaveAttribute("data-paused", "true");
});

test("Setup and a hidden tab stop the countdown, which then starts over", async ({ page }) => {
  await store(page, "hold", "center");
  await open(page);
  await castSpell(page);
  await expect(action(page)).toHaveText("Hold");

  await openMenu(page);
  await openSetup(page);
  await expect(page.getByRole("radio", { name: "Hold" })).toBeChecked();
  await expect(page.getByTestId("auto-pass-timer").first()).toHaveAttribute("data-paused", "true");
  await page.waitForTimeout(2_600);
  expect(await chainCount(page)).toContain("1");
  await closeSetup(page);
  await closeMenu(page);
  await expect(action(page)).toHaveText("Hold");

  const visibility = (state: "hidden" | "visible") =>
    page.evaluate((value) => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => value,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    }, state);
  await visibility("hidden");
  await page.waitForTimeout(2_600);
  expect(await chainCount(page)).toContain("1");
  await visibility("visible");
  const resumed = Date.now();
  await expect(action(page)).toHaveText("End Turn", { timeout: 8_000 });
  expect(Date.now() - resumed).toBeGreaterThanOrEqual(1_500);
});

test("Undo during the countdown takes the spell back and nothing resolves", async ({ page }) => {
  await store(page, "hold", "center");
  await open(page);
  await castSpell(page);
  await expect(action(page)).toHaveText("Hold");
  await openMenu(page);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await closeMenu(page);
  await expect(action(page)).toHaveText("End Turn");
  await page.waitForTimeout(2_600);
  await expect(
    page
      .getByRole("list", { name: "Cards in your hand" })
      .getByRole("button", { name: /^Select a-spell,/ })
      .first(),
  ).toBeVisible();
  await expect(action(page)).toHaveText("End Turn");
});

test("H holds the Chain and reduced motion shows the time in steps", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop keys");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await store(page, "hold", "side");
  await open(page);
  await castSpell(page);
  await expect(action(page)).toHaveText("Hold");
  const timing = await page
    .getByTestId("auto-pass-timer")
    .evaluate((element) => getComputedStyle(element).animationTimingFunction);
  expect(timing).toContain("steps(4");
  await page.keyboard.press("h");
  await expect(action(page)).toHaveText("Resolve");
  await page.waitForTimeout(2_600);
  expect(await chainCount(page)).toContain("1");
});

test("the old unchecked preference reads as Off in Setup", async ({ page }) => {
  await store(page, "false", "center");
  await open(page);
  await openMenu(page);
  await openSetup(page);
  await expect(page.getByRole("radio", { name: "Off" })).toBeChecked();
  await expect(page.getByTestId("auto-resolve-control")).toContainText(
    "You resolve everything yourself.",
  );
});
