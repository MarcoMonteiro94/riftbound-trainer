import { expect, test, type Locator, type Page } from "@playwright/test";
import { STARTER_DECKS } from "../../src/lib/sim/cards";
import { openSetup } from "./helpers";

// #124: the practice mode plays the real starters (Annie × Garen) with their
// catalog rules text (symbols as icons) and the Incinerate scenario with the
// real cards. Both the desktop and the mobile project run every test.

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeEach(async ({ page }) => {
  // A 1x1 PNG answers the Next image optimizer, so no spec touches the network.
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

const table = (page: Page) => page.getByTestId("match-table");

function deckNames(id: string): Set<string> {
  const deck = STARTER_DECKS.find((candidate) => candidate.id === id)!;
  return new Set([deck.legend, deck.champion, ...deck.mainDeck.map((entry) => entry.name)]);
}

async function cardNames(list: Locator): Promise<string[]> {
  const cards = list.locator('[role="img"]');
  await expect(cards.first()).toBeVisible();
  return cards.evaluateAll((items) =>
    items.map((card) => card.getAttribute("aria-label")!.split(",")[0]!),
  );
}

/** A touch long press: a touch pointerdown held past the threshold (no mouse hover on phones). */
async function longPress(page: Page, selector: string) {
  await page.locator(selector).first().dispatchEvent("pointerdown", {
    pointerType: "touch",
    pointerId: 7,
    isPrimary: true,
    clientX: 20,
    clientY: 20,
  });
  await page.waitForTimeout(650);
}

test("/practice?seed=1 deals the Annie and Garen starters in the hands", async ({ page }) => {
  await page.goto("/practice?seed=1");
  await expect(table(page)).toBeVisible();
  const annie = deckNames("annie");
  const garen = deckNames("garen");
  // Player 1's opening hand shows Annie starter catalog names.
  const opening = page.getByRole("list", { name: "Opening hand" }).getByRole("button");
  await expect(opening).not.toHaveCount(0);
  const p1 = await opening.evaluateAll((items) =>
    items.map((button) => button.getAttribute("aria-label")!.split(",")[0]!),
  );
  expect(p1.length).toBeGreaterThan(0);
  for (const name of p1) expect(annie.has(name)).toBe(true);

  // Keep both hands on the same seed in hot-seat and reveal Player 2's: Garen cards.
  await openSetup(page);
  const controls = page.getByRole("region", { name: "Practice" });
  await page.getByRole("button", { name: "Keep hand" }).click();
  await controls.getByRole("button", { name: "Hot-seat" }).click();
  await page.getByRole("button", { name: "Abandon match" }).click();
  await expect(page).toHaveURL(/\/practice\?seed=1&vs=hotseat$/);
  await openSetup(page);
  while (await page.getByRole("button", { name: "Keep hand" }).isVisible()) {
    await page.getByRole("button", { name: "Keep hand" }).click();
  }
  const start = page.getByRole("button", { name: "Start game" });
  if (await start.isVisible()) await start.click();
  await controls.getByLabel("Reveal the opponent's hand and deck").check();
  const p2 = await cardNames(page.getByRole("list", { name: "Cards in the opponent's hand" }));
  expect(p2.length).toBeGreaterThan(0);
  for (const name of p2) expect(garen.has(name)).toBe(true);
});

test("a starter card shows its rules text with symbols, never raw :rb_ codes", async ({
  page,
  isMobile,
}) => {
  // Seed 6: p1's opening hand has Gust ("3 :rb_might:") and Pouty Poro (":rb_rune_rainbow:").
  await page.goto("/practice?seed=6");
  await expect(table(page)).toBeVisible();
  const gust = page.locator('button[aria-label^="Gust"] [role="img"]').first();
  await expect(gust).toBeVisible();
  if (isMobile) {
    await longPress(page, 'button[aria-label^="Gust"] [role="img"]');
  } else {
    await gust.hover();
  }
  const preview = page.getByTestId("card-preview");
  await expect(preview).toBeVisible();
  const rules = preview.getByTestId("card-text");
  await expect(rules).toContainText("Return a unit at a battlefield with 3");
  await expect(rules).not.toContainText(":rb_");
  await expect(rules.locator('[role="img"][aria-label="Might"]')).toHaveCount(1);
});

test("Incinerate: play the spell, choose the enemy unit at a battlefield, deal 2 damage", async ({
  page,
}) => {
  await page.goto("/practice?scenario=incinerate");
  await expect(table(page)).toBeVisible();
  const enemyField = page.getByRole("region", { name: "Battlefield Trifarian War Camp" });
  const enemy = enemyField.getByRole("img", { name: /^First Mate/ });
  await expect(enemy).toBeVisible();
  await expect(enemy).not.toHaveAttribute("data-damage");

  await page.getByRole("button", { name: /^Select Incinerate/ }).click();
  await expect(page.getByRole("status")).toHaveText("Play Incinerate?");
  await page.getByRole("button", { name: "Confirm play" }).click();

  // Both units at battlefields are legal targets: pick the enemy First Mate.
  await expect(page.getByRole("button", { name: /^Choose Pouty Poro/ })).toBeVisible();
  const choice = page.getByRole("button", { name: /^Choose First Mate/ });
  await choice.click();
  await expect(choice).toHaveAttribute("aria-pressed", "true");
  const decision = page.getByRole("region", { name: "Decision", exact: true });
  await decision.getByRole("button", { name: "Confirm" }).click();
  await expect(decision).toContainText("No decision pending.");

  const action = page.getByTestId("chain-action");
  await expect(action).toHaveText("Pass");
  await action.click();
  await action.click();

  await expect(enemyField.getByRole("img", { name: /^First Mate/ })).toHaveAttribute(
    "data-damage",
    "2",
  );
  await expect(enemyField.getByRole("img", { name: /^First Mate, .*2 damage/ })).toBeVisible();
});
