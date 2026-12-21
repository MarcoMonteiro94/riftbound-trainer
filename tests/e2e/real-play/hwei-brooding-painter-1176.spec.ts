import { expect, type Page } from "@playwright/test";
import {
  endTurn,
  escapeRe,
  playFromHand,
  regionCards,
  startMatch,
} from "../../../scripts/play/driver";
import { openMenu } from "../helpers";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const issue = "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/1176";

// Hwei - Brooding Painter: "When I move, draw 1, then discard 1. Then, by the discarded card's
// type: Spell — Draw 1. Gear — Ready up to 2 runes. Unit — Give me +3 Might this turn." The rune
// choice belongs to the Gear branch only and happens while the ability resolves (#1176).
const DECKS: Record<string, string> = { card: "hwei" };

async function runeCounts(page: Page): Promise<{ ready: number; exhausted: number; text: string }> {
  const text = (await page.getByRole("region", { name: "You: Runes", exact: true }).innerText())
    .replace(/\s+/g, " ")
    .trim();
  const match = /(\d+)\s+ready\s*·\s*(\d+)\s+exhausted/i.exec(text);
  if (match === null) throw new Error(`No rune counter in ${text}`);
  return { ready: Number(match[1]), exhausted: Number(match[2]), text };
}

async function toHweiTurn4(page: Page, seed: number): Promise<void> {
  await startMatch(page, { deck: DECKS.card!, seed });
  await endTurn(page);
  await endTurn(page);
  await playFromHand(page, "Hwei - Brooding Painter");
  await endTurn(page);
}

async function moveHwei(page: Page): Promise<void> {
  await page
    .getByRole("button", { name: /^Move Hwei - Brooding Painter/ })
    .first()
    .click();
  await page
    .getByRole("button", { name: /^Move here: / })
    .first()
    .click();
}

async function confirmForecaster(page: Page): Promise<void> {
  const decision = page.getByTestId("decision");
  await expect(decision).toContainText(/Forecaster: recycle the top card/);
  await decision.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(decision).toContainText("No decision pending.");
}

async function discardCard(page: Page, name: string): Promise<void> {
  const decision = page.getByTestId("decision");
  await expect(decision).toContainText("Hwei - Brooding Painter: discard 1 card");
  await expect(decision).not.toContainText("ready up to 2 runes");
  const inPanel = decision.getByRole("button", {
    name: new RegExp(`^${escapeRe(name)}(\\b| #\\d)`),
  });
  const inHand = page.getByRole("button", { name: new RegExp(`^Choose ${escapeRe(name)},`) });
  await ((await inPanel.count()) > 0 ? inPanel.first() : inHand.first()).click();
  await expect(decision).toContainText("1 of 1 chosen");
  await decision.getByRole("button", { name: "Confirm", exact: true }).click();
}

async function passShowdownIfNeeded(page: Page): Promise<void> {
  const pass = page.getByRole("button", { name: "Pass Focus" });
  if (!(await pass.isVisible().catch(() => false))) return;
  await pass.click();
  await expect(page.getByTestId("match-header")).toBeVisible({ timeout: 15_000 });
}

async function hweiAbilityTargetedLines(page: Page): Promise<string[]> {
  await passShowdownIfNeeded(page);
  await openMenu(page);
  const toggle = page.getByRole("button", { name: "Log", exact: true });
  if (await toggle.isVisible().catch(() => false)) await toggle.click();
  const log = page.getByTestId("turn-log");
  await expect(log).toBeVisible();
  for (let attempt = 0; attempt < 5; attempt++) {
    const earlier = page.getByRole("button", { name: "Show earlier turns" });
    if (!(await earlier.isVisible().catch(() => false))) break;
    await earlier.click().catch(() => {});
    await page.waitForTimeout(100);
  }
  return (await log.innerText())
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => /Hwei - Brooding Painter/i.test(line) && /targeted/i.test(line));
}

test("discarding a Spell does not ask for runes, does not ready them and never targets them", async ({
  page,
  proof,
}) => {
  test.info().annotations.push({ type: "issue", description: issue });
  const seed = 8;
  proof.seed = seed;
  await toHweiTurn4(page, seed);
  // Icevale Archer (2) spends two runes, leaving them exhausted for the move.
  await playFromHand(page, "Icevale Archer");
  const before = await runeCounts(page);
  expect(before.exhausted).toBeGreaterThan(0);
  expect((await regionCards(page, "Your Base")).find((l) => l.startsWith("Hwei"))).toContain(
    "5 Might",
  );
  await proof.shot("1-before-move-spell");

  await moveHwei(page);
  await discardCard(page, "Retreat");
  const decision = page.getByTestId("decision");
  await expect(decision).toContainText("No decision pending.");
  await expect(decision).not.toContainText("ready up to 2 runes");
  const after = await runeCounts(page);
  proof.note(
    `Spell branch: runes before ${before.ready} ready/${before.exhausted} exhausted -> after ${after.ready} ready/${after.exhausted} exhausted`,
  );
  expect(after.ready).toBe(before.ready);
  expect(after.exhausted).toBe(before.exhausted);
  const targeted = await hweiAbilityTargetedLines(page);
  proof.note(`Targeted log lines: ${targeted.length}`);
  expect(targeted).toEqual([]);
  await proof.shot("2-after-spell-move");
});

test("discarding a Unit gives +3 Might, does not ask for runes and does not ready them", async ({
  page,
  proof,
}) => {
  test.info().annotations.push({ type: "issue", description: issue });
  const seed = 4;
  proof.seed = seed;
  await toHweiTurn4(page, seed);
  await playFromHand(page, "Forecaster");
  await confirmForecaster(page);
  const before = await runeCounts(page);
  expect(before.exhausted).toBeGreaterThan(0);
  const hweiBefore = (await regionCards(page, "Your Base")).find((l) =>
    l.startsWith("Hwei - Brooding Painter"),
  );
  expect(hweiBefore).toContain("5 Might");
  await proof.shot("1-before-move-unit");

  await moveHwei(page);
  await discardCard(page, "Keeper of Masks");
  const decision = page.getByTestId("decision");
  await expect(decision).toContainText("No decision pending.");
  await expect(decision).not.toContainText("ready up to 2 runes");
  const battlefield = page.getByRole("region", { name: /^Battlefield / }).first();
  await expect(battlefield.getByRole("img", { name: /^Hwei - Brooding Painter/ })).toBeVisible();
  const hweiLabel = await battlefield
    .getByRole("img", { name: /^Hwei - Brooding Painter/ })
    .getAttribute("aria-label");
  const after = await runeCounts(page);
  proof.note(
    `Unit branch: Hwei ${hweiBefore} -> ${hweiLabel}; runes ${before.ready}/${before.exhausted} -> ${after.ready}/${after.exhausted}`,
  );
  expect(hweiLabel).toContain("8 Might");
  expect(after.ready).toBe(before.ready);
  expect(after.exhausted).toBe(before.exhausted);
  const targeted = await hweiAbilityTargetedLines(page);
  proof.note(`Targeted log lines: ${targeted.length}`);
  expect(targeted).toEqual([]);
  await proof.shot("2-after-unit-move");
});

test("discarding a Gear asks for exhausted runes only after the discard and readies up to 2", async ({
  page,
  proof,
}) => {
  test.info().annotations.push({ type: "issue", description: issue });
  const seed = 6;
  proof.seed = seed;
  await toHweiTurn4(page, seed);
  await playFromHand(page, "Forecaster");
  await confirmForecaster(page);
  const before = await runeCounts(page);
  expect(before.exhausted).toBe(2);
  await proof.shot("1-before-move-gear");

  await moveHwei(page);
  await discardCard(page, "Sprite Fountain");
  const decision = page.getByTestId("decision");
  await expect(decision).toContainText("Hwei - Brooding Painter: ready up to 2 runes");
  await proof.shot("2-rune-decision");
  await expect(decision).not.toContainText("discard 1 card");
  const more = page.getByRole("button", { name: "More: Order Rune" });
  if (await more.isVisible().catch(() => false)) {
    await more.click();
    await more.click();
  } else {
    const onTable = page.getByRole("button", { name: /^Choose Order Rune, exhausted/ });
    await onTable.nth(0).click();
    await onTable.nth(1).click();
  }
  await expect(decision).toContainText("2 of up to 2 chosen");
  await decision.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(decision).toContainText("No decision pending.");
  await expect.poll(async () => (await runeCounts(page)).exhausted).toBe(before.exhausted - 2);
  const after = await runeCounts(page);
  proof.note(
    `Gear branch: runes before ${before.ready} ready/${before.exhausted} exhausted -> after ${after.ready} ready/${after.exhausted} exhausted`,
  );
  expect(after.ready).toBe(before.ready + 2);
  expect(after.exhausted).toBe(0);
  const targeted = await hweiAbilityTargetedLines(page);
  proof.note(`Targeted log lines: ${targeted.length}`);
  expect(targeted).toEqual([]);
  await proof.shot("3-after-gear-move");
});
