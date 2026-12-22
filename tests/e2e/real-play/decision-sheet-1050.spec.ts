import { expect, type Page } from "@playwright/test";
import {
  chooseTarget,
  endTurn,
  handCard,
  passChain,
  playFromHand,
  regionCards,
  startMatch,
  turnNumber,
} from "../../../scripts/play/driver";
import {
  DECISION_THEMES,
  DECISION_VIEWPORTS,
  expectSheetContained,
  setTheme,
} from "../decision-sheet-layout";
import { ORDER_TRIGGERS_DECK, PUNCH_COMBAT_DECK } from "./decks";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const decision = (page: Page) => page.getByTestId("decision");
const chainAction = (page: Page) => page.getByTestId("chain-action");

/** Clicks a control at the centre of its box, like a finger on the real screen. */
async function clickCentre(page: Page, locator: ReturnType<Page["locator"]>): Promise<void> {
  const box = await locator.boundingBox();
  expect(box, "control bounding box").not.toBeNull();
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
}

async function isHit(locator: ReturnType<Page["locator"]>): Promise<boolean> {
  return locator.evaluate((node) => {
    const r = node.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return hit !== null && (hit === node || node.contains(hit));
  });
}

/** Resolves the small Chain/decision steps until the requested long orderItems list opens. */
async function settleUntilLongOrder(page: Page, minimum: number): Promise<number> {
  const sheet = decision(page);
  const action = chainAction(page);
  for (let step = 0; step < 60; step++) {
    if (await sheet.isVisible().catch(() => false)) {
      const text = (await sheet.innerText().catch(() => "")) ?? "";
      if (text.includes("Put the items in order.")) {
        const items = sheet.getByRole("list", { name: "Items in order" }).getByRole("listitem");
        const count = await items.count();
        if (minimum > 0 && count >= minimum) return count;
        const confirmOrder = sheet.getByRole("button", { name: "Confirm order" });
        if (await confirmOrder.isVisible().catch(() => false)) {
          await confirmOrder.click();
          await page.waitForTimeout(150);
          continue;
        }
      }
      let answered = false;
      for (const name of ["Yes", "No"] as const) {
        const answer = sheet.getByRole("button", { name, exact: true });
        if (await answer.isVisible().catch(() => false)) {
          await answer.click();
          await page.waitForTimeout(120);
          answered = true;
          break;
        }
      }
      if (answered) continue;
      const confirm = sheet.getByRole("button", { name: "Confirm", exact: true });
      if (
        (await confirm.isVisible().catch(() => false)) &&
        (await confirm.isEnabled().catch(() => false))
      ) {
        await confirm.click();
        await page.waitForTimeout(120);
        continue;
      }
    }
    const label = ((await action.textContent().catch(() => "")) ?? "").trim();
    if (
      label !== "" &&
      label !== "End Turn" &&
      (await action.isVisible().catch(() => false)) &&
      (await action.isEnabled().catch(() => false))
    ) {
      await action.click();
      await page.waitForTimeout(150);
      continue;
    }
    await page.waitForTimeout(120);
  }
  return 0;
}

async function passToCombatDamage(page: Page): Promise<void> {
  const auto = page.getByRole("button", { name: "Auto-assign", exact: true });
  const passFocus = page.getByRole("button", { name: "Pass Focus", exact: true });
  const sheet = decision(page);
  const action = chainAction(page);
  for (let step = 0; step < 80; step++) {
    if (await auto.isVisible().catch(() => false)) return;
    if (
      (await passFocus.isVisible().catch(() => false)) &&
      (await passFocus.isEnabled().catch(() => false))
    ) {
      await passFocus.click();
      await page.waitForTimeout(120);
      continue;
    }
    let answered = false;
    for (const name of ["No", "Yes"] as const) {
      const answer = sheet.getByRole("button", { name, exact: true });
      if (await answer.isVisible().catch(() => false)) {
        await answer.click();
        await page.waitForTimeout(120);
        answered = true;
        break;
      }
    }
    if (answered) continue;
    const label = (await action.textContent().catch(() => "")) ?? "";
    if (
      label !== "" &&
      label !== "End Turn" &&
      (await action.isVisible().catch(() => false)) &&
      (await action.isEnabled().catch(() => false))
    ) {
      await action.click();
      await page.waitForTimeout(150);
      continue;
    }
    await page.waitForTimeout(120);
  }
}

test("Combat damage of 12 at Bandle Scouts' Academy stays inside the sheet and resolves", async ({
  page,
  proof,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "the path runs once and measures every viewport");
  test.setTimeout(180_000);
  proof.seed = 5;
  await startMatch(page, { deck: PUNCH_COMBAT_DECK, seed: 5, skipAnimation: true });
  const base = page.getByRole("region", { name: "Your Base" });
  const garenInBase = base.getByRole("img", { name: /^Garen - Rugged/ });

  // Turn 1-3: play Garen - Rugged as soon as the runes pay its cost 6.
  let played = false;
  for (let step = 0; step < 6 && !played; step++) {
    const card = handCard(page, "Garen - Rugged");
    if (
      (await card.isVisible().catch(() => false)) &&
      (await card.isEnabled().catch(() => false))
    ) {
      await card.click();
      const confirm = page.getByRole("button", { name: "Confirm play" });
      if (await confirm.isVisible().catch(() => false)) await confirm.click();
      const autoPay = page.getByRole("button", { name: /Auto pay/ });
      if (await autoPay.isVisible().catch(() => false)) await autoPay.click();
      played = await garenInBase.waitFor({ state: "visible", timeout: 3_000 }).then(
        () => true,
        () => false,
      );
    }
    if (!played) await endTurn(page);
  }
  expect(played, "Garen - Rugged in the Base").toBe(true);

  // End turns until the bot holds Bandle Scouts' Academy with two units and Garen is ready.
  let ready = false;
  for (let step = 0; step < 8; step++) {
    const defenders = (await regionCards(page, "Battlefield Bandle Scouts' Academy")).filter(
      (label) => /^(Vanguard Attendant|Daring Poro)/.test(label),
    );
    const canMove = await page
      .getByRole("button", { name: /^Move Garen - Rugged/ })
      .first()
      .isVisible()
      .catch(() => false);
    if (defenders.length >= 2 && canMove) {
      ready = true;
      break;
    }
    await endTurn(page);
    await page.waitForTimeout(200);
  }
  expect(ready, "Garen ready to attack Bandle Scouts' Academy").toBe(true);
  const beforeAttack = await regionCards(page, "Battlefield Bandle Scouts' Academy");
  proof.note(`Before the attack — Bandle Scouts' Academy: ${beforeAttack.join(" | ")}`);

  await page
    .getByRole("button", { name: /^Move Garen - Rugged/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Move here: Bandle Scouts' Academy" }).click();
  await playFromHand(page, "Punch First");
  await expect(decision(page)).toContainText(/choose a target/i);
  await chooseTarget(page, "Garen - Rugged");
  await passChain(page);
  await expect
    .poll(async () => (await regionCards(page, "Battlefield Bandle Scouts' Academy")).join(" | "))
    .toContain("Garen - Rugged");
  const afterPunch = await regionCards(page, "Battlefield Bandle Scouts' Academy");
  proof.note(`After Punch First — Bandle Scouts' Academy: ${afterPunch.join(" | ")}`);
  expect(afterPunch.join(" | ")).toContain("12 Might");

  await passToCombatDamage(page);
  const form = page.getByRole("form", { name: "Assign combat damage" });
  await expect(form).toBeVisible();
  await expect(decision(page)).toContainText(
    "Assign 12 damage among the enemy units at Bandle Scouts' Academy.",
  );
  await expect(form.locator("li")).toHaveCount(2);
  await expect(form.locator("li").filter({ hasText: "Vanguard Attendant" })).toContainText(
    "Lethal 5",
  );
  await expect(form.locator("li").filter({ hasText: "Daring Poro" })).toContainText("Lethal 2");
  proof.note(
    `Combat damage prompt: ${(await decision(page).innerText()).replace(/\s+/g, " ").trim()}`,
  );

  for (const viewport of DECISION_VIEWPORTS) {
    const size = `${viewport.width}x${viewport.height}`;
    await page.setViewportSize(viewport);
    for (const theme of DECISION_THEMES) {
      await setTheme(page, theme);
      await expectSheetContained(page, {
        labels: ["Auto-assign", "Confirm damage"],
        label: `${size} combat damage ${theme}`,
      });
    }
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await setTheme(page, "dark");
  await expectSheetContained(page, {
    labels: ["Auto-assign", "Confirm damage"],
    label: "390x844 combat damage before Auto-assign",
  });
  await proof.shot("1-combat-damage-sheet-390x844");
  const auto = form.getByTestId("auto-assign");
  expect(await isHit(auto)).toBe(true);
  await clickCentre(page, auto);
  await expect(form.getByTestId("damage-assigned")).toHaveText("Assigned 12 of 12");
  await expect(form.getByTestId("damage-problem")).toHaveText("Ready to confirm.");
  const amounts = await form
    .locator('input[type="number"]')
    .evaluateAll((els) => els.map((el) => Number((el as HTMLInputElement).value)));
  expect(amounts.reduce((sum, value) => sum + value, 0)).toBe(12);
  proof.note(`Auto-assign amounts: ${amounts.join(" + ")} = 12`);
  await proof.shot("2-combat-damage-auto-assigned-390x844");

  const confirm = form.getByRole("button", { name: "Confirm damage" });
  await expect(confirm).toBeEnabled();
  expect(await isHit(confirm)).toBe(true);
  const seqBefore = Number(await page.getByTestId("match-table").getAttribute("data-seq"));
  await clickCentre(page, confirm);
  await expect(form).toHaveCount(0);
  await expect
    .poll(async () => Number(await page.getByTestId("match-table").getAttribute("data-seq")))
    .toBeGreaterThan(seqBefore);
  await expect(decision(page)).not.toContainText("Assign 12 damage among");
  const afterConfirm = await regionCards(page, "Battlefield Bandle Scouts' Academy");
  proof.note(`After Confirm damage — Bandle Scouts' Academy: ${afterConfirm.join(" | ")}`);
  await proof.shot("3-combat-damage-after-confirm-390x844");
});

async function playCard(page: Page, name: string): Promise<void> {
  const card = handCard(page, name);
  await expect(card).toBeEnabled();
  await card.click();
  const confirm = page.getByRole("button", { name: "Confirm play" });
  if (await confirm.isVisible().catch(() => false)) await confirm.click();
  const autoPay = page.getByRole("button", { name: new RegExp(`Auto pay for ${name}`) });
  if (await autoPay.isVisible().catch(() => false)) await autoPay.click();
  await page.waitForTimeout(200);
}

test("a five-trigger orderItems list keeps its header, scroll and Confirm inside the sheet", async ({
  page,
  proof,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "the path runs once and measures every viewport");
  test.setTimeout(180_000);
  proof.seed = 300;
  await startMatch(page, { deck: ORDER_TRIGGERS_DECK, seed: 300, skipAnimation: true });

  // Turn 1: Blood Rose (gear). Turn 2: two Cithrias. Turn 3: Reluctant Leader.
  await playCard(page, "Blood Rose");
  expect(await settleUntilLongOrder(page, 0)).toBe(0);
  await endTurn(page);

  await playCard(page, "Cithria of Cloudfield");
  await settleUntilLongOrder(page, 0);
  await playCard(page, "Cithria of Cloudfield");
  await settleUntilLongOrder(page, 0);
  await endTurn(page);

  await playCard(page, "Reluctant Leader");
  await settleUntilLongOrder(page, 0);
  await endTurn(page);

  expect(await turnNumber(page)).toBeGreaterThanOrEqual(4);
  await playCard(page, "First Mate");
  const count = await settleUntilLongOrder(page, 4);
  expect(count, "five simultaneous triggers on First Mate").toBeGreaterThanOrEqual(5);
  const sheet = decision(page);
  await expect(sheet).toContainText("Put the items in order.");
  const list = sheet.getByRole("list", { name: "Items in order" });
  const rows = list.getByRole("listitem");
  await expect(rows).toHaveCount(5);
  proof.note(
    `Order items (${count}): ${(await rows.allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim()).join(" | ")}`,
  );

  for (const viewport of DECISION_VIEWPORTS) {
    const size = `${viewport.width}x${viewport.height}`;
    await page.setViewportSize(viewport);
    for (const theme of DECISION_THEMES) {
      await setTheme(page, theme);
      const layout = await expectSheetContained(page, {
        labels: ["Confirm order"],
        label: `${size} orderItems ${theme}`,
      });
      // The list scrolls inside the sheet; the head and Confirm stay put at both ends.
      const scroll = await list.evaluate((node) => ({
        top: node.scrollTop,
        max: node.scrollHeight - node.clientHeight,
      }));
      if (scroll.max > 1) {
        await list.evaluate((node) => {
          node.scrollTop = node.scrollHeight;
        });
        await page.waitForTimeout(60);
        const confirm = sheet.getByRole("button", { name: "Confirm order" });
        expect(layout.buttons[0]?.inView, `${size} ${theme}: footer in viewport`).toBe(true);
        expect(await isHit(confirm), `${size} ${theme}: Confirm order hit at list end`).toBe(true);
        const lastVisible = await rows.last().evaluate((row) => {
          const listEl = row.closest("ol")!;
          const r = row.getBoundingClientRect();
          const l = listEl.getBoundingClientRect();
          return r.top >= l.top - 1 && r.bottom <= l.bottom + 1;
        });
        expect(lastVisible, `${size} ${theme}: last item reachable inside list`).toBe(true);
        await setTheme(page, "dark");
        await expectSheetContained(page, {
          labels: ["Confirm order"],
          label: `${size} orderItems scrolled to end`,
        });
        await list.evaluate((node) => {
          node.scrollTop = 0;
        });
      }
    }
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await setTheme(page, "dark");
  await expectSheetContained(page, {
    labels: ["Confirm order"],
    label: "390x844 orderItems before reorder",
  });
  await proof.shot("4-order-items-top-390x844");
  await list.evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  await proof.shot("5-order-items-end-390x844");
  await list.evaluate((node) => {
    node.scrollTop = 0;
  });
  const rowName = (text: string) =>
    text
      .replace(/^\d+\s+/, "")
      .replace(/\s+/g, " ")
      .trim();
  const before = (await rows.allInnerTexts()).map(rowName);
  const firstMove = rows.first().getByRole("button", { name: / down$/ });
  expect(await firstMove.isVisible().catch(() => false)).toBe(true);
  await firstMove.click();
  await expect.poll(async () => rowName(await rows.first().innerText())).not.toBe(before[0]);
  const after = (await rows.allInnerTexts()).map(rowName);
  expect(after[0]).toBe(before[1]);
  expect(after[1]).toBe(before[0]);
  proof.note(
    `Reordered first trigger: "${before[0]?.slice(0, 45)}" -> "${after[0]?.slice(0, 45)}"`,
  );

  const confirmOrder = sheet.getByRole("button", { name: "Confirm order" });
  expect(await isHit(confirmOrder)).toBe(true);
  const seqBefore = Number(await page.getByTestId("match-table").getAttribute("data-seq"));
  await clickCentre(page, confirmOrder);
  await expect(decision(page)).not.toContainText("Put the items in order.");
  await expect
    .poll(async () => Number(await page.getByTestId("match-table").getAttribute("data-seq")))
    .toBeGreaterThan(seqBefore);
  await proof.shot("6-order-items-after-confirm-390x844");
});
