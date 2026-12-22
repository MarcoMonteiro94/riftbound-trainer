import { expect, test, type Page } from "@playwright/test";
import { openPlay } from "./support/play";

// #1126: on phones the /play#saved-decks target sat behind the 54px sticky topbar. Since
// #1301 the link ("Change deck" on the game result, or a typed URL) opens the "Choose your
// deck" window: its heading and the "New deck" CTA must be on screen and hit-testable,
// above the topbar, from the URL hash, the button and the keyboard.

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

const CASES = {
  mobile: [
    { width: 390, height: 844 },
    { width: 360, height: 740 },
  ],
  desktop: [{ width: 1440, height: 900 }],
} as const;

type Case = { readonly width: number; readonly height: number };

const casesForProject = (): readonly Case[] =>
  CASES[test.info().project.name as keyof typeof CASES] ?? CASES.mobile;

test.beforeEach(async ({ page }) => {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

async function setTheme(page: Page, theme: "dark" | "light") {
  await page.evaluate((next) => {
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem("riftbound.theme", next);
    } catch {
      // Storage blocked: the attribute still pins the theme.
    }
  }, theme);
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
}

async function measureDeckWindow(page: Page) {
  const deckWindow = page.getByTestId("deck-window");
  await expect(deckWindow).toBeVisible();
  const newDeck = deckWindow.getByRole("link", { name: "New deck", exact: true });
  await newDeck.scrollIntoViewIfNeeded();
  const measure = (element: Element) => {
    const rect = element.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return {
      top: rect.top,
      bottom: rect.bottom,
      height: rect.height,
      hit: hit !== null && (hit === element || element.contains(hit)),
      viewport: innerHeight,
    };
  };
  return {
    heading: await deckWindow.getByRole("heading", { level: 2 }).evaluate(measure),
    newDeck: await newDeck.evaluate(measure),
    overflow: await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  };
}

async function expectDeckWindowOnScreen(page: Page) {
  await expect(page.getByTestId("deck-window")).toBeVisible();
  // The sheet slides in: measure once it stopped moving.
  await page.waitForTimeout(250);
  const { heading, newDeck, overflow } = await measureDeckWindow(page);
  expect(overflow, "no horizontal overflow").toBeLessThanOrEqual(0);
  await expect(page.getByRole("dialog", { name: "Choose your deck" })).toBeVisible();
  for (const [name, box] of [
    ["heading", heading],
    ["New deck", newDeck],
  ] as const) {
    expect(box.top, `${name} top on screen`).toBeGreaterThanOrEqual(0);
    expect(box.bottom, `${name} bottom on screen`).toBeLessThanOrEqual(box.viewport);
    expect(box.hit, `elementFromPoint at ${name} center hits it`).toBe(true);
  }
  expect(newDeck.height, "New deck link keeps a 44px touch target").toBeGreaterThanOrEqual(44);
}

test("Change deck opens the deck window with New deck on screen", async ({ page }) => {
  for (const viewport of casesForProject()) {
    for (const theme of ["dark", "light"] as const) {
      await test.step(`${viewport.width}x${viewport.height} ${theme}`, async () => {
        await page.setViewportSize(viewport);
        await page.goto("about:blank");
        await openPlay(page);
        await setTheme(page, theme);

        const changeDeck = page
          .getByTestId("play-you")
          .getByRole("button", { name: "Change deck", exact: true });
        const target = await changeDeck.boundingBox();
        expect(target, "Change deck bounding box").not.toBeNull();
        expect(target!.height, "Change deck keeps a 44px touch target").toBeGreaterThanOrEqual(44);

        await changeDeck.click();
        await expectDeckWindowOnScreen(page);
      });
    }
  }
});

test("Change deck works from the keyboard and Escape gives the focus back", async ({ page }) => {
  for (const viewport of casesForProject()) {
    await test.step(`${viewport.width}x${viewport.height}`, async () => {
      await page.setViewportSize(viewport);
      await page.goto("about:blank");
      await openPlay(page);

      const changeDeck = page
        .getByTestId("play-you")
        .getByRole("button", { name: "Change deck", exact: true });
      await changeDeck.focus();
      await expect(changeDeck).toBeFocused();
      await page.keyboard.press("Enter");
      await expectDeckWindowOnScreen(page);

      const newDeck = page.getByRole("link", { name: "New deck", exact: true });
      await expect(newDeck).toHaveAttribute("href", "/decks/new");
      await newDeck.focus();
      await expect(newDeck).toBeFocused();

      await page.keyboard.press("Escape");
      await expect(page.getByTestId("deck-window")).toHaveCount(0);
      await expect(changeDeck).toBeFocused();
    });
  }
});

test("Direct /play#saved-decks opens the deck window and closing drops the hash", async ({
  page,
}) => {
  for (const viewport of casesForProject()) {
    await test.step(`${viewport.width}x${viewport.height}`, async () => {
      await page.setViewportSize(viewport);
      await page.goto("about:blank");
      await page.goto("/play#saved-decks");
      await expectDeckWindowOnScreen(page);
      await page
        .getByTestId("deck-window")
        .getByRole("button", { name: "Close", exact: true })
        .click();
      await expect(page.getByTestId("deck-window")).toHaveCount(0);
      await expect.poll(() => page.evaluate(() => location.hash)).toBe("");
    });
  }
});
