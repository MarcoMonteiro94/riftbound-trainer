import { expect, type Page } from "@playwright/test";
import {
  endTurn,
  handLabels,
  playFromHand,
  regionCards,
  startMatch,
} from "../../../scripts/play/driver";
import { loadMetaTemplate, PASSIVE_BOT_DECK } from "./decks";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);
test.setTimeout(120_000);

// #1401 (E3): Sandswept Tomb — "Each spell that chooses one or more units here that are
// friendly to it costs [A] less." Ride The Wind costs [2][chaos]; with a friendly unit at the
// Tomb the cost is [2], so its auto-pay must not recycle a Rune for the [chaos] the discount
// dispensed with. Seed 142 + meta-diana: Sandswept Tomb is the battlefield on the board,
// Ravenbloom Student and Ride The Wind are in the opening hand.
const SEED = 142;
const DECK = loadMetaTemplate("meta-diana");

const runesRegion = (page: Page) => page.getByRole("region", { name: "You: Runes" });

async function runesText(page: Page): Promise<string> {
  const heading = runesRegion(page).getByRole("heading");
  return ((await heading.textContent()) ?? "").replace(/\s+/g, " ").trim();
}

function counts(text: string): { ready: number; exhausted: number; total: number } {
  const match = /(\d+)\s+ready\D+(\d+)\s+exhausted/i.exec(text);
  if (match === null) throw new Error(`Unreadable runes counter: ${text}`);
  const ready = Number(match[1]);
  const exhausted = Number(match[2]);
  return { ready, exhausted, total: ready + exhausted };
}

test("Sandswept Tomb discounts Ride The Wind without recycling a Rune", async ({ page, proof }) => {
  proof.seed = SEED;
  await startMatch(page, {
    deck: DECK,
    opponent: PASSIVE_BOT_DECK,
    seed: SEED,
    skipAnimation: true,
  });

  await expect(
    page.getByRole("region", { name: /Sandswept Tomb/ }).first(),
    "Sandswept Tomb is on the table for seed 142",
  ).toBeVisible();
  const opening = await handLabels(page);
  expect(opening.some((label) => label.startsWith("Select Ravenbloom Student,"))).toBe(true);
  expect(opening.some((label) => label.startsWith("Select Ride The Wind,"))).toBe(true);

  // Turn 1: a friendly unit enters the Base.
  await playFromHand(page, "Ravenbloom Student");
  await endTurn(page);

  // Turn 2: move it to Sandswept Tomb.
  await page
    .getByRole("button", { name: /^Move Ravenbloom Student/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Move here: Sandswept Tomb" }).click();
  const passFocus = page.getByRole("button", { name: "Pass Focus" });
  if (await passFocus.isVisible({ timeout: 1_500 }).catch(() => false)) await passFocus.click();
  await expect
    .poll(async () =>
      (await regionCards(page, /Sandswept Tomb/)).some((label) =>
        label.startsWith("Ravenbloom Student"),
      ),
    )
    .toBe(true);

  const beforeText = await runesText(page);
  const before = counts(beforeText);
  proof.note(`Runes before Ride The Wind: ${beforeText}`);
  await proof.shot("1-before-ride-the-wind");

  await playFromHand(page, "Ride The Wind");
  // #1418: the destination is asked while the spell is played; answering closes the Decision
  // sheet, which hides the board from the accessibility tree while it is open.
  await page
    .getByRole("button", { name: /^Show decision/ })
    .first()
    .click();
  const decision = page.getByTestId("decision");
  await expect(decision).toBeVisible();
  await expect(decision).toContainText("choose where Ravenbloom Student moves");
  await decision.getByRole("button", { name: "Base", exact: true }).click();
  await expect.poll(async () => (await runesText(page).catch(() => "")) !== beforeText).toBe(true);

  const afterText = await runesText(page);
  const after = counts(afterText);
  proof.note(
    `Runes before ${before.ready} ready / ${before.exhausted} exhausted (${before.total} in Base); ` +
      `after ${after.ready} ready / ${after.exhausted} exhausted (${after.total} in Base)`,
  );
  proof.note(`Runes counter after Ride The Wind: ${afterText}`);
  await proof.shot("2-after-ride-the-wind");

  await proof.check("Runes after the discounted Ride The Wind", runesRegion(page), {
    expected:
      `${before.total} Runes in Base (${before.ready - 2} ready, ${before.exhausted + 2} exhausted): ` +
      "the [chaos] Power is discounted, no Rune recycled",
    observed: afterText,
    pad: 30,
  });

  expect(after.total).toBe(before.total);
  expect(after.ready).toBe(before.ready - 2);
  expect(after.exhausted).toBe(before.exhausted + 2);
});
