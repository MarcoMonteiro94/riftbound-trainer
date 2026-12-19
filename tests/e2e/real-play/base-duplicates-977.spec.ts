import { expect, type Page } from "@playwright/test";
import {
  chainAction,
  playFromHand,
  regionCards,
  startMatch,
  turnNumber,
} from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 169;

type Box = { x: number; y: number; width: number; height: number };

function overlap(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** Ends the turn, answering Annie's end-of-turn rune prompt (0 runes) and the chain it opens. */
async function endTurnWithRunePrompt(page: Page): Promise<void> {
  const before = await turnNumber(page);
  await chainAction(page).click();
  const header = page.locator("header");
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    const decision = page.getByTestId("decision");
    const confirm = decision.getByRole("button", { name: "Confirm", exact: true });
    if (
      (await confirm.isVisible().catch(() => false)) &&
      (await confirm.isEnabled().catch(() => false))
    ) {
      await confirm.click().catch(() => {});
      await page.waitForTimeout(120);
      continue;
    }
    const mine = await header
      .getByText(/Your turn · Main/)
      .isVisible()
      .catch(() => false);
    const action = chainAction(page);
    const text = (await action.textContent().catch(() => "")) ?? "";
    if (mine && (await turnNumber(page)) > before && text === "End Turn") return;
    if (
      !mine &&
      text !== "" &&
      text !== "End Turn" &&
      (await action.isEnabled().catch(() => false))
    ) {
      await action.click().catch(() => {});
    }
    await page.waitForTimeout(100);
  }
  throw new Error("The bot never handed the turn back.");
}

// #977: seed 169 on the Annie starter draws Pouty Poro ×3 in the first three turns and
// Traveling Merchant on the fourth. Playing them into the Base used to pile identical copies
// behind a "×N" counter as soon as the row had 4+ cards, even with room to spare; each copy
// now keeps its own slot (wide row / wrap) with its name, art and target readable.
test("duplicate units in the Base stay separate and readable in a real match", async ({
  page,
  proof,
}) => {
  test.setTimeout(120_000);
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/977",
  });
  proof.seed = SEED;
  await startMatch(page, { deck: "annie", seed: SEED, skipAnimation: true });

  const plays = ["Pouty Poro", "Pouty Poro", "Pouty Poro", "Traveling Merchant"] as const;
  for (const [index, name] of plays.entries()) {
    await playFromHand(page, name);
    if (index < plays.length - 1) await endTurnWithRunePrompt(page);
  }

  // Clicking End Turn opens Annie's end-of-turn rune choice; while a decision is open the
  // Base cards are not tappable, so before #977 the four copies piled behind a "×N" counter.
  await chainAction(page).click();
  await expect(page.getByTestId("decision")).toContainText(
    "Annie - Dark Child: ready up to 2 runes",
  );

  const base = page.locator('[data-testid="match-table"] [aria-label="Your Base"]');
  await expect(base.locator("ul")).toHaveAttribute("data-wide", "rows");
  await expect(base.locator("[data-unit-stack]")).toHaveCount(0);
  await expect(base.locator("li[data-stacked]")).toHaveCount(0);
  await expect(base.locator("li")).toHaveCount(4);
  const labels = await regionCards(page, "Your Base");
  expect(labels.filter((label) => label.startsWith("Pouty Poro"))).toHaveLength(3);
  expect(labels.filter((label) => label.startsWith("Traveling Merchant"))).toHaveLength(1);
  proof.note(`Base after four plays: ${labels.join(" | ")}`);
  await expect(base.getByRole("img", { name: /^Pouty Poro/ })).toHaveCount(3);
  await expect(base.getByRole("img", { name: /^Traveling Merchant/ })).toHaveCount(1);

  const boxes = (await base.locator("li").evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    }),
  )) as Box[];
  expect(boxes).toHaveLength(4);
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      expect(overlap(boxes[i]!, boxes[j]!), `Base copies ${i} and ${j} do not overlap`).toBe(false);
    }
  }
  const scroll = await page.evaluate(() => ({
    sh: document.documentElement.scrollHeight,
    sw: document.documentElement.scrollWidth,
    ih: innerHeight,
    iw: innerWidth,
  }));
  expect(scroll.sh, "no vertical scroll").toBeLessThanOrEqual(scroll.ih);
  expect(scroll.sw, "no horizontal scroll").toBeLessThanOrEqual(scroll.iw);
  await proof.shot("1-base-with-duplicate-units");
});
