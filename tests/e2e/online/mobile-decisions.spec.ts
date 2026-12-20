/**
 * E2E online mobile (#928): no celular a mesa online não pode ficar sob o shell
 * do workspace. O mobile tab bar (64px, z-index 25) cobria a folha de decisão e
 * o botão Confirm; aqui um contexto de 390x844 joga a partir da mão (Annie ×
 * Garen, seed 7) e responde à decisão de fim de turno da Annie tocando Confirm.
 */

import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import {
  newAuthedContext,
  startOnlineFixture,
  type OnlineFixture,
  openPrivateRoom,
  selectLobbyDeck,
} from "./fixture";

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture();
});

test.afterAll(async () => {
  await fixture.stop();
});

test.use({
  video: "on",
  trace: "on",
  screenshot: "on",
});

const SEED = 7;
const MOBILE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

const visible = (locator: Locator) => locator.isVisible().catch(() => false);

async function passInteractiveSetup(pageA: Page, pageB: Page): Promise<void> {
  for (let step = 0; step < 60; step += 1) {
    const inPlay = (page: Page) =>
      page
        .getByTestId("match-header")
        .getByText(/^Turn \d/)
        .isVisible()
        .catch(() => false);
    if ((await inPlay(pageA)) && (await inPlay(pageB))) return;
    for (const page of [pageA, pageB]) {
      const pick = page.getByTestId("battlefield-pick");
      if (await visible(pick)) {
        await pick.locator("[data-battlefield-index]").first().tap();
      }
      const toss = page.getByTestId("turn-order-pick");
      if (await visible(toss)) {
        await toss.getByRole("button", { name: "Go second" }).tap();
      }
      const mulligan = page.getByTestId("mulligan");
      if (await visible(mulligan)) {
        await mulligan.getByRole("button", { name: "Keep hand" }).tap();
      }
      const ready = page.getByTestId("ready-to-start");
      if (await visible(ready)) {
        const start = ready.getByRole("button", { name: "Start game" });
        if (await visible(start)) await start.tap();
      }
    }
    await pageA.waitForTimeout(120);
  }
  throw new Error("Interactive setup did not finish");
}

const handCard = (page: Page, name: string) =>
  page
    .getByRole("list", { name: "Cards in your hand" })
    .getByRole("button", { name: new RegExp(`^Select ${name},`) })
    .first();

/** Joga uma carta da mão tocando na tela do celular. */
async function playCardFromHand(page: Page, name: string): Promise<void> {
  const card = handCard(page, name);
  await expect(card).toBeEnabled();
  await card.tap();
  await page.waitForTimeout(200);
  const here = page.getByRole("button", { name: /^Play here:/ });
  for (let index = 0; index < (await here.count()); index += 1) {
    const button = here.nth(index);
    if ((await button.isVisible().catch(() => false)) && (await button.isEnabled())) {
      await button.tap();
      await page.waitForTimeout(150);
      break;
    }
  }
  const confirm = page.getByRole("button", { name: "Confirm play" });
  if ((await confirm.isVisible().catch(() => false)) && (await confirm.isEnabled())) {
    await confirm.tap();
    return;
  }
  const autoPay = page.getByRole("button", { name: `Auto pay for ${name}` });
  if (await visible(autoPay)) await autoPay.tap();
}

test("a phone in an online match answers a decision on the table, not on the tab bar", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const contextA: BrowserContext = await newAuthedContext(browser, {
    ...MOBILE,
    deviceScaleFactor: 2,
  });
  const contextB: BrowserContext = await newAuthedContext(browser, {
    ...MOBILE,
    deviceScaleFactor: 2,
  });
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();

  await pageA.goto(`/online?seed=${SEED}`);
  await openPrivateRoom(pageA);
  await pageA.getByTestId("online-create-name").fill("Ana");
  await pageA.getByTestId("online-create").tap();
  await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
  const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
  await expect(pageA.getByTestId("online-lobby")).toBeVisible();

  await pageB.goto(`/online/room/${code}`);
  await expect(pageB.getByTestId("online-lobby")).toBeVisible();

  // Fixed starters: Annie (p1) × Garen (p2), seed 7.
  await selectLobbyDeck(pageA, "starter:annie");
  await selectLobbyDeck(pageB, "starter:garen");
  await pageA.getByTestId("online-ready").tap();
  await pageB.getByTestId("online-ready").tap();
  await expect(pageA.getByTestId("match-table")).toBeVisible();
  await expect(pageB.getByTestId("match-table")).toBeVisible();
  await passInteractiveSetup(pageA, pageB);

  // The match table owns the viewport: the workspace chrome is out of the way.
  await expect(pageA.getByTestId("mobile-tab-bar")).toBeHidden();
  await expect(pageA.getByTestId("site-header")).toBeHidden();

  // p1 plays Traveling Merchant (cost 2) and ends the turn: Annie's trigger asks
  // p1 to ready up to 2 runes.
  await playCardFromHand(pageA, "Traveling Merchant");
  await expect(pageB.getByRole("region", { name: "Ana's Base" })).toContainText(
    "Traveling Merchant",
  );
  await pageA.getByTestId("chain-action").tap();

  const decisionA = pageA.getByTestId("decision");
  await expect(decisionA).toContainText("Annie - Dark Child: ready up to 2 runes");
  await expect(decisionA).toHaveAttribute("data-modal", "true");
  await testInfo.attach("decision-on-mobile", {
    body: await pageA.screenshot(),
    contentType: "image/png",
  });

  // The bottom of the sheet (Confirm) must be hit by the player, not by the shell tab bar.
  const confirm = decisionA.getByRole("button", { name: "Confirm", exact: true });
  await expect(confirm).toBeVisible();
  const hit = await confirm.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const at = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return { tag: at?.tagName ?? null, text: at?.textContent?.trim() ?? null };
  });
  expect(hit).toEqual({ tag: "BUTTON", text: "Confirm" });

  // Choose 1 rune from the list and confirm with a tap.
  await decisionA.getByRole("button", { name: "List", exact: true }).tap();
  await decisionA.getByRole("button", { name: "More: Fury Rune" }).tap();
  await expect(decisionA.getByTestId("objects-counter")).toHaveText("1 of up to 2 chosen");
  await confirm.tap();

  // The trigger goes on the Chain with Priority for p1.
  await expect(pageA.getByTestId("online-priority-notice")).toHaveAttribute(
    "data-status",
    "priority",
  );
  await expect(pageA.getByTestId("chain-action")).toHaveText("Resolve");

  await contextA.close();
  await contextB.close();
});

/** #959: seed 9, Annie × Annie. Both pick the first battlefield; p1 goes first. */
async function passSeed9Setup(pageA: Page, pageB: Page): Promise<void> {
  for (let step = 0; step < 80; step += 1) {
    const inPlay = (page: Page) =>
      page
        .getByTestId("match-header")
        .getByText(/^Turn \d/)
        .isVisible()
        .catch(() => false);
    if ((await inPlay(pageA)) && (await inPlay(pageB))) return;
    for (const [page, mobile] of [
      [pageA, true],
      [pageB, false],
    ] as const) {
      const pick = page.getByTestId("battlefield-pick");
      if (await visible(pick)) {
        const first = pick.locator("[data-battlefield-index]").first();
        if (mobile) await first.tap();
        else await first.click();
      }
      const toss = page.getByTestId("turn-order-pick");
      if (await visible(toss)) {
        const choice = toss.getByRole("button", {
          name: page === pageA ? "Go first" : "Go second",
        });
        if (mobile) await choice.tap();
        else await choice.click();
      }
      const mulligan = page.getByTestId("mulligan");
      if (await visible(mulligan)) {
        const keep = mulligan.getByRole("button", { name: "Keep hand" });
        if (mobile) await keep.tap();
        else await keep.click();
      }
      const ready = page.getByTestId("ready-to-start");
      if (await visible(ready)) {
        const start = ready.getByRole("button", { name: "Start game" });
        if (await visible(start)) {
          if (mobile) await start.tap();
          else await start.click();
        }
      }
    }
    await pageA.waitForTimeout(120);
  }
  throw new Error("Seed 9 interactive setup did not finish");
}

/** The first enabled "+" rune stepper in the open decision (mobile). */
async function pickRune(decision: Locator): Promise<void> {
  const list = decision.getByRole("button", { name: "List", exact: true });
  if (await visible(list)) await list.tap();
  const more = decision.getByRole("button", { name: /^More: .* Rune$/ });
  for (let index = 0; index < (await more.count()); index += 1) {
    const button = more.nth(index);
    if (await button.isEnabled()) {
      await button.tap();
      return;
    }
  }
  throw new Error("No enabled rune to ready in the decision");
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 360, height: 740 },
] as const) {
  const label = `${viewport.width}x${viewport.height}`;
  test(`#959: a hand discard on a portrait phone (${label}) keeps every hand pick reachable and resolves`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(180_000);
    // Instâncias locais próprias: p1 mobile no viewport do caso, p2 desktop 1440x900.
    const contextA: BrowserContext = await newAuthedContext(browser, {
      viewport: { width: viewport.width, height: viewport.height },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
    });
    const contextB: BrowserContext = await newAuthedContext(browser, {
      viewport: { width: 1440, height: 900 },
    });
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();

    await pageA.goto("/online?seed=9");
    await openPrivateRoom(pageA);
    await pageA.getByTestId("online-create-name").fill("Ana");
    await pageA.getByTestId("online-create").tap();
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
    await expect(pageA.getByTestId("online-lobby")).toBeVisible();

    await pageB.goto(`/online/room/${code}`);
    await expect(pageB.getByTestId("online-lobby")).toBeVisible();

    // Seed 9, Annie × Annie.
    await selectLobbyDeck(pageA, "starter:annie");
    await selectLobbyDeck(pageB, "starter:annie");
    await pageA.getByTestId("online-ready").tap();
    await pageB.getByTestId("online-ready").click();
    await expect(pageA.getByTestId("match-table")).toBeVisible();
    await expect(pageB.getByTestId("match-table")).toBeVisible();
    await passSeed9Setup(pageA, pageB);

    // Turn 1: p1 plays Traveling Merchant and ends the turn; Annie asks to ready runes.
    await playCardFromHand(pageA, "Traveling Merchant");
    await expect(pageB.getByRole("region", { name: "Ana's Base" })).toContainText(
      "Traveling Merchant",
    );
    await pageA.getByTestId("chain-action").tap();
    const decisionA = pageA.getByTestId("decision");
    await expect(decisionA).toContainText("Annie - Dark Child: ready up to 2 runes");
    await pickRune(decisionA);
    await expect(decisionA.getByTestId("objects-counter")).toHaveText("1 of up to 2 chosen");
    await decisionA.getByRole("button", { name: "Confirm", exact: true }).tap();

    // Both resolve the trigger on the Chain; p2 takes Turn 1 and ends it.
    await expect(pageA.getByTestId("chain-action")).toHaveText("Resolve");
    await pageA.getByTestId("chain-action").tap();
    await expect(pageB.getByTestId("chain-action")).toHaveText("Resolve");
    await pageB.getByTestId("chain-action").click();
    await expect(pageB.getByTestId("chain-action")).toHaveText("End Turn");
    await pageB.getByTestId("chain-action").click();
    // p2's own end-of-turn trigger goes on the Chain; pass/resolve until p1's Turn 2.
    for (let step = 0; step < 20; step += 1) {
      const turnTwo = await pageA
        .getByTestId("match-header")
        .getByText(/^Turn 2/)
        .isVisible()
        .catch(() => false);
      if (turnTwo) break;
      for (const [page, mobile] of [
        [pageA, true],
        [pageB, false],
      ] as const) {
        const action = page.getByTestId("chain-action");
        if (!(await visible(action))) continue;
        const text = (await action.textContent())?.trim();
        if (text !== "Resolve" && text !== "Pass" && text !== "Pass Focus") continue;
        if (!(await action.isEnabled().catch(() => false))) continue;
        if (mobile) await action.tap();
        else await action.click();
      }
      await pageA.waitForTimeout(150);
    }
    await expect(pageA.getByTestId("match-header").getByText(/^Turn 2/)).toBeVisible();

    // Turn 2: p1 moves Traveling Merchant to Void Gate; both resolve the move trigger.
    await pageA
      .getByRole("button", { name: /^Move Traveling Merchant/ })
      .first()
      .tap();
    await pageA.getByRole("button", { name: "Move here: Void Gate" }).first().tap();
    await expect(pageA.getByTestId("chain-action")).toHaveText("Resolve");
    await pageA.getByTestId("chain-action").tap();
    // #992: p2 has a legal response to p1's move trigger, so the Respond dialog
    // opens; passing inside the dialog is the only way to let it resolve.
    await expect(pageB.getByTestId("response-dialog")).toBeVisible();
    await expect(pageB.getByTestId("chain-action")).toHaveText("Respond…");
    await pageB.getByTestId("response-pass").click();
    await expect(pageB.getByTestId("response-dialog")).toHaveCount(0);

    // The discard decision opens on p1.
    await expect(decisionA).toContainText("Traveling Merchant: discard 1 card");
    await expect(decisionA).toHaveAttribute("data-from-hand", "true");

    const geo = await pageA.evaluate(() => {
      const sheet = document.querySelector<HTMLElement>('[data-testid="decision"]')!;
      const hand = document.querySelector<HTMLElement>('[data-area="hand"]')!;
      const sr = sheet.getBoundingClientRect();
      const hr = hand.getBoundingClientRect();
      const picks = [
        ...document.querySelectorAll<HTMLElement>('[data-area="hand"] [data-pick]'),
      ].map((element) => {
        const rect = element.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const hit = document.elementFromPoint(cx, cy);
        return {
          id: element.getAttribute("data-pick-id"),
          top: rect.top,
          bottom: rect.bottom,
          label: element.getAttribute("aria-label"),
          hitSelf: hit === element || (hit !== null && element.contains(hit)),
          hitText: hit?.textContent?.trim().slice(0, 40) ?? null,
        };
      });
      return {
        sheet: { top: sr.top, bottom: sr.bottom, left: sr.left, right: sr.right },
        hand: { top: hr.top, bottom: hr.bottom },
        picks,
      };
    });

    // The sheet does not cover the hand, and every candidate is hit at its centre.
    expect(
      geo.sheet.bottom <= geo.hand.top || geo.sheet.top >= geo.hand.bottom,
      `${label}: decision sheet overlaps the hand ${JSON.stringify(geo)}`,
    ).toBe(true);
    expect(geo.picks.length, `${label}: hand candidates`).toBeGreaterThan(0);
    const handIds = await pageA.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('[data-area="hand"] [data-card-id]')].map(
        (element) => element.getAttribute("data-card-id"),
      ),
    );
    for (const pick of geo.picks) {
      expect(pick.hitSelf, `${label}: ${pick.label} centre hit by ${pick.hitText}`).toBe(true);
    }
    await testInfo.attach(`discard-decision-${label}`, {
      body: await pageA.screenshot(),
      contentType: "image/png",
    });

    // Tap the first candidate in the hand: the counter and Confirm react.
    await pageA.locator('[data-area="hand"] [data-pick]').first().tap();
    await expect(decisionA.getByTestId("objects-counter")).toHaveText("1 of 1 chosen");
    const confirm = decisionA.getByRole("button", { name: "Confirm", exact: true });
    await expect(confirm).toBeEnabled();
    const confirmHit = await confirm.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return hit !== null && (hit === element || element.contains(hit));
    });
    expect(confirmHit, `${label}: Confirm reachable`).toBe(true);

    const seqBefore = Number(await pageA.getByTestId("match-table").getAttribute("data-seq"));
    const discarded = geo.picks[0]!.id;
    await expect(decisionA.getByTestId("objects-counter")).toHaveText("1 of 1 chosen");
    await confirm.tap();

    // The trigger resolves: the ring advances to Showdown Focus, the discarded card
    // leaves the hand and a drawn card arrives.
    await expect(pageA.getByTestId("online-priority-notice")).not.toHaveAttribute(
      "data-status",
      "decision",
    );
    await expect
      .poll(async () => Number(await pageA.getByTestId("match-table").getAttribute("data-seq")))
      .toBeGreaterThan(seqBefore);
    const after = await pageA.evaluate(() => ({
      ids: [...document.querySelectorAll<HTMLElement>('[data-area="hand"] [data-card-id]')].map(
        (element) => element.getAttribute("data-card-id"),
      ),
      status: document
        .querySelector('[data-testid="online-priority-notice"]')
        ?.getAttribute("data-status"),
    }));
    expect(after.status, `${label}: Showdown/chain advanced`).not.toBe("decision");
    expect(discarded, `${label}: discarded card id`).not.toBeNull();
    expect(after.ids, `${label}: discarded card left the hand`).not.toContain(discarded);
    expect(after.ids.length, `${label}: hand drew after discarding`).toBe(handIds.length);
    expect(
      after.ids.some((id) => !handIds.includes(id)),
      `${label}: a new card was drawn`,
    ).toBe(true);
    await testInfo.attach(`discard-resolved-${label}`, {
      body: await pageA.screenshot(),
      contentType: "image/png",
    });

    await contextA.close();
    await contextB.close();
  });
}
