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
import { passSetup } from "./setup";

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture();
});

test.afterAll(async () => {
  await fixture.stop();
});

test.use({
  video: "on-first-retry",
  trace: "on-first-retry",
  screenshot: "only-on-failure",
});

const SEED = 7;
const MOBILE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

const visible = (locator: Locator) => locator.isVisible().catch(() => false);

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
  await passSetup(
    [
      { page: pageA, mobile: true, toss: "second" },
      { page: pageB, mobile: true, toss: "second" },
    ],
    { steps: 60 },
  );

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
    await passSetup(
      [
        { page: pageA, mobile: true, toss: "first" },
        { page: pageB, mobile: false, toss: "second" },
      ],
      { steps: 80, message: "Seed 9 interactive setup did not finish" },
    );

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
      for (const page of [pageA, pageB]) {
        // Lê o rótulo e clica no mesmo round-trip: sob carga o botão podia virar
        // End Turn entre a leitura e o clique e encerrar o turno errado (#1226).
        await page.evaluate(() => {
          const button = document.querySelector<HTMLButtonElement>('[data-testid="chain-action"]');
          if (button === null || button.disabled) return;
          const text = button.textContent?.trim() ?? "";
          if (text === "Resolve" || text === "Pass" || text === "Pass Focus") button.click();
        });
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
