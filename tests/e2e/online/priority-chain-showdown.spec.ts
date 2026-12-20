/**
 * E2E online de prioridade, chain e showdown para dois humanos (F7 I6c):
 * dois contextos em decks (Annie × Garen) e seed (7) fixos jogam pela UI
 * real, sem estado injetado. Cobrem: decisão espera o decididor, os dois
 * passam Priority na Chain de um feitiço (Gust) e veem o status de cada lado,
 * Showdown com Focus/Pass Focus e frames WS sem ids/defIds ocultos.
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

// Seed 7 opening hands derived from the fixed starters (Annie/Garen); the
// played cards become public, the remaining hand cards never might.
const HIDDEN_FROM_P1 = [
  "Petty Officer",
  "Noxian Drummer",
  "Decisive Strike",
  "Recruit the Vanguard",
  "Daring Poro",
  "Crackshot Corsair",
];
// Gust is played and Tibbers is discarded (both become public); the rest of
// Annie's hidden names never might.
const HIDDEN_FROM_P2 = ["Sneaky Deckhand", "Pouty Poro", "Mystic Poro"];

interface FrameRecorder {
  readonly frames: string[];
}

function recordFrames(page: Page): FrameRecorder {
  const recorder: FrameRecorder = { frames: [] };
  page.on("websocket", (socket) => {
    socket.on("framereceived", (frame) => {
      const payload = frame.payload;
      recorder.frames.push(typeof payload === "string" ? payload : String(payload));
    });
  });
  return recorder;
}

interface FrameView {
  readonly cards?: Record<string, { defId?: string }>;
  readonly players?: Record<string, { hand?: string[] }>;
}

function expectNoLeak(recorder: FrameRecorder, forbidden: readonly string[], seat: "p1" | "p2") {
  expect(recorder.frames.length, `${seat} received WS frames`).toBeGreaterThan(0);
  for (const frame of recorder.frames) {
    for (const name of forbidden) {
      expect(frame, `${seat} frame leaked hidden card ${name}`).not.toContain(name);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(frame);
    } catch {
      continue;
    }
    if (typeof parsed !== "object" || parsed === null) continue;
    const record = parsed as Record<string, unknown>;
    expect(record, `${seat} frame leaked config`).not.toHaveProperty("config");
    expect(record, `${seat} frame leaked deckLists`).not.toHaveProperty("deckLists");
    const snapshot = record.snapshot as Record<string, unknown> | undefined;
    if (snapshot !== undefined) {
      expect(snapshot).not.toHaveProperty("config");
      expect(snapshot).not.toHaveProperty("deckLists");
    }
    const message = parsed as { snapshot?: { view?: FrameView }; view?: FrameView };
    const view = message.snapshot?.view ?? message.view;
    if (!view) continue;
    const other = seat === "p1" ? "p2" : "p1";
    for (const cardId of view.players?.[other]?.hand ?? []) {
      expect(view.cards?.[cardId]?.defId, `${seat} sees ${other} hand card def`).toBe("__hidden__");
    }
  }
}

async function hiddenOpponentInDom(page: Page, forbidden: readonly string[]): Promise<void> {
  const text = await page.evaluate(() => {
    const area = document.querySelector('[data-area="opponent"]');
    return area?.textContent ?? "";
  });
  for (const name of forbidden) {
    expect(text, `opponent area shows hidden ${name}`).not.toContain(name);
  }
}

const visible = (locator: Locator) => locator.isVisible().catch(() => false);

/** Plays the whole interactive setup over the real table, both humans. */
async function passInteractiveSetup(pageA: Page, pageB: Page): Promise<void> {
  for (let step = 0; step < 60; step += 1) {
    const inPlay = (page: Page) => visible(page.locator("header").getByText(/^Turn \d/));
    if ((await inPlay(pageA)) && (await inPlay(pageB))) return;
    for (const page of [pageA, pageB]) {
      const pick = page.getByTestId("battlefield-pick");
      if (await visible(pick)) {
        await pick.locator("[data-battlefield-index]").first().click();
      }
      const toss = page.getByTestId("turn-order-pick");
      if (await visible(toss)) {
        // Going second makes p1 the first player for seed 7.
        await toss.getByRole("button", { name: "Go second" }).click();
      }
      const mulligan = page.getByTestId("mulligan");
      if (await visible(mulligan)) {
        await mulligan.getByRole("button", { name: "Keep hand" }).click();
      }
      const ready = page.getByTestId("ready-to-start");
      if (await visible(ready)) {
        const start = ready.getByRole("button", { name: "Start game" });
        if (await visible(start)) await start.click();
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

/** Plays a card from the hand through the real UI (auto-pay or destination + confirm). */
async function playCardFromHand(page: Page, name: string): Promise<void> {
  const card = handCard(page, name);
  await expect(card).toBeEnabled();
  await card.click();
  await page.waitForTimeout(200);
  const here = page.getByRole("button", { name: /^Play here:/ });
  for (let index = 0; index < (await here.count()); index += 1) {
    const button = here.nth(index);
    if ((await button.isVisible().catch(() => false)) && (await button.isEnabled())) {
      await button.click();
      await page.waitForTimeout(150);
      break;
    }
  }
  const confirm = page.getByRole("button", { name: "Confirm play" });
  if ((await confirm.isVisible().catch(() => false)) && (await confirm.isEnabled())) {
    await confirm.click();
    return;
  }
  const autoPay = page.getByRole("button", { name: `Auto pay for ${name}` });
  if (await visible(autoPay)) await autoPay.click();
}

const shot = async (page: Page, name: string): Promise<void> => {
  await test.info().attach(name, { body: await page.screenshot(), contentType: "image/png" });
};

test("two contexts play a spell on the chain, wait on decisions and pass Focus in a Showdown", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const contextA: BrowserContext = await newAuthedContext(browser);
  const contextB: BrowserContext = await newAuthedContext(browser);
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  const framesA = recordFrames(pageA);
  const framesB = recordFrames(pageB);

  // A creates a room with fixed seed 7; B joins with the code and a name.
  await pageA.goto(`/online?seed=${SEED}`);
  await openPrivateRoom(pageA);
  await pageA.getByTestId("online-create-name").fill("Ana");
  await pageA.getByTestId("online-create").click();
  await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
  const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
  await expect(pageA.getByTestId("online-lobby")).toBeVisible();

  await pageB.goto("/online");
  await openPrivateRoom(pageB);
  await pageB.getByTestId("online-join-name").fill("Bia");
  await pageB.getByTestId("online-join-code").fill(code);
  await pageB.getByTestId("online-join").click();
  await expect(pageB).toHaveURL(new RegExp(`/online/room/${code}$`));
  await expect(pageB.getByTestId("online-lobby")).toBeVisible();

  // Fixed decks: Annie (p1) × Garen (p2).
  await selectLobbyDeck(pageA, "starter:annie");
  await expect(pageA.getByTestId("online-seat-p1")).toContainText("Annie – Dark Child");
  await selectLobbyDeck(pageB, "starter:garen");
  await expect(pageB.getByTestId("online-seat-p2")).toContainText("Garen – Might of Demacia");
  await pageA.getByTestId("online-ready").click();
  await expect(pageB.getByTestId("online-lobby-status")).toContainText("Ana is ready");
  await pageB.getByTestId("online-ready").click();
  await expect(pageA.getByTestId("match-table")).toBeVisible();
  await expect(pageB.getByTestId("match-table")).toBeVisible();
  await passInteractiveSetup(pageA, pageB);

  await expect(pageA.locator("header").getByText(/^Turn 1/)).toBeVisible();
  await expect(pageB.locator("header").getByText(/^Turn 1/)).toBeVisible();
  const noticeA = pageA.getByTestId("online-priority-notice");
  const noticeB = pageB.getByTestId("online-priority-notice");
  await expect(noticeA).toHaveAttribute("data-status", "turn");
  await expect(noticeA).toHaveAttribute("data-holder", "you");
  await expect(noticeA.getByTestId("online-priority-title")).toHaveText("Your Turn");
  await expect(noticeB).toHaveAttribute("data-holder", "opponent");
  await expect(noticeB.getByTestId("online-priority-title")).toHaveText("Waiting for Ana");
  await expect(noticeB.getByTestId("online-priority-detail")).toHaveText("Ana has the turn.");

  // Turn 1: p1 plays Traveling Merchant, then ends the turn.
  await playCardFromHand(pageA, "Traveling Merchant");
  await expect(pageB.getByRole("region", { name: "Ana's Base" })).toContainText(
    "Traveling Merchant",
  );
  await pageA.getByRole("button", { name: /^End Turn/ }).click();

  // Annie's end-of-turn trigger asks p1 to ready runes; p2 waits on the decider.
  await expect(pageA.getByTestId("decision")).toContainText(
    "Annie - Dark Child: ready up to 2 runes",
  );
  await expect(noticeB).toHaveAttribute("data-status", "decision");
  await expect(noticeB).toHaveAttribute("data-holder", "opponent");
  await expect(noticeB).toHaveAttribute("data-waiting", "true");
  await expect(noticeB.getByTestId("online-priority-title")).toHaveText("Waiting for Ana");
  await expect(noticeB.getByTestId("online-priority-detail")).toHaveText(
    "Ana has a decision to make.",
  );
  await shot(pageB, "1-decision-waits-for-Ana");

  // p1 readies one Fury Rune and confirms.
  const decisionA = pageA.getByTestId("decision");
  await pageA.getByRole("button", { name: "More: Fury Rune" }).click();
  await expect(decisionA.getByTestId("objects-counter")).toHaveText("1 of up to 2 chosen");
  await decisionA.getByRole("button", { name: "Confirm", exact: true }).click();

  // The trigger is on the Chain with Priority for p1; both pass Priority.
  await expect(noticeA).toHaveAttribute("data-status", "priority");
  await expect(noticeA).toHaveAttribute("data-holder", "you");
  await expect(noticeA.getByTestId("online-priority-title")).toHaveText("You have Priority");
  await expect(pageA.getByTestId("chain-action")).toHaveText("Resolve");
  await pageA.getByTestId("chain-action").click();
  await expect(noticeB).toHaveAttribute("data-status", "priority");
  await expect(noticeB).toHaveAttribute("data-holder", "you");
  await expect(noticeB.getByTestId("online-priority-title")).toHaveText("You have Priority");
  await expect(pageB.getByTestId("chain-action")).toHaveText("Resolve");
  await pageB.getByTestId("chain-action").click();

  // p2's first turn begins; p2 ends it so p1 reaches its second turn.
  await expect(noticeB).toHaveAttribute("data-status", "turn");
  await expect(noticeB).toHaveAttribute("data-holder", "you");
  await expect(noticeB.getByTestId("online-priority-title")).toHaveText("Your Turn");
  await pageB.getByRole("button", { name: /^End Turn/ }).click();
  await expect(pageA.locator("header").getByText(/^Turn 2/)).toBeVisible();

  // p1's second turn: move Traveling Merchant to Void Gate, opening a Showdown.
  await pageA
    .getByRole("button", { name: /^Move Traveling Merchant/ })
    .first()
    .click();
  await pageA.getByRole("button", { name: "Move here: Void Gate" }).click();
  await expect(pageA.getByTestId("battlefield-prompt")).toBeVisible();
  await expect(pageA.getByTestId("battlefield-prompt-focus")).toContainText("Focus: You");
  await expect(pageB.getByTestId("battlefield-prompt-focus")).toContainText("Focus: Ana");
  await expect(noticeA).toHaveAttribute("data-status", "priority");
  await expect(noticeA).toHaveAttribute("data-showdown", "true");
  await expect(noticeA.getByTestId("online-priority-detail")).toHaveText(
    "You have Priority on the Chain in the Showdown.",
  );
  await expect(noticeB).toHaveAttribute("data-holder", "opponent");

  // p1 answers the move trigger by playing Gust (a Reaction spell) from hand.
  await playCardFromHand(pageA, "Gust");
  await expect(pageA.getByTestId("chain-state")).toHaveText("Closed · Showdown");
  await expect(noticeA).toHaveAttribute("data-status", "priority");
  await expect(noticeA).toHaveAttribute("data-holder", "you");
  await expect(noticeB).toHaveAttribute("data-status", "priority");
  await expect(noticeB).toHaveAttribute("data-holder", "opponent");
  await expect(noticeB.getByTestId("online-priority-title")).toHaveText("Waiting for Ana");
  await expect(noticeB.getByTestId("online-priority-detail")).toHaveText(
    "Ana has Priority on the Chain in the Showdown.",
  );
  await expect(noticeB.getByTestId("online-priority-hint")).toHaveText(
    "You'll get Priority if Ana passes.",
  );
  await shot(pageA, "2-chain-priority-p1");
  await shot(pageB, "2-chain-waiting-p2");

  // Both pass Priority: Gust resolves first, returning Traveling Merchant.
  await expect(pageA.getByTestId("chain-action")).toHaveText("Resolve");
  await pageA.getByTestId("chain-action").click();
  await expect(noticeB).toHaveAttribute("data-holder", "you");
  await expect(noticeB.getByTestId("online-priority-title")).toHaveText("You have Priority");
  await expect(pageB.getByTestId("chain-action")).toHaveText("Resolve");
  await pageB.getByTestId("chain-action").click();

  // The remaining move trigger is still on the Chain; both pass Priority again.
  await expect(noticeA).toHaveAttribute("data-holder", "you");
  await expect(pageA.getByTestId("chain-action")).toHaveText("Resolve");
  await pageA.getByTestId("chain-action").click();
  await expect(noticeB).toHaveAttribute("data-holder", "you");
  await expect(pageB.getByTestId("chain-action")).toHaveText("Resolve");
  await pageB.getByTestId("chain-action").click();

  // Traveling Merchant's move trigger now asks p1 to discard; p2 waits again.
  await expect(pageA.getByTestId("decision")).toContainText("Discard 1 card.");
  // Gust returned Traveling Merchant to p1's hand before the trigger asks to discard.
  await expect(
    pageA
      .getByRole("list", { name: "Cards in your hand" })
      .getByRole("button", { name: /^Choose Traveling Merchant,/ }),
  ).toBeVisible();
  await expect(noticeB).toHaveAttribute("data-status", "decision");
  await expect(noticeB).toHaveAttribute("data-holder", "opponent");
  await expect(noticeB.getByTestId("online-priority-title")).toHaveText("Waiting for Ana");
  await pageA.getByTestId("decision").getByRole("button", { name: "Tibbers", exact: true }).click();
  await expect(decisionA.getByTestId("objects-counter")).toHaveText("1 of 1 chosen");
  await decisionA.getByRole("button", { name: "Confirm", exact: true }).click();

  // The Showdown stays open with Focus for p1; p2 waits for Focus.
  await expect(noticeA).toHaveAttribute("data-status", "focus");
  await expect(noticeA).toHaveAttribute("data-holder", "you");
  await expect(noticeA.getByTestId("online-priority-title")).toHaveText("You have Focus");
  await expect(noticeA.getByTestId("online-priority-detail")).toHaveText(
    "You have Focus in the Showdown.",
  );
  await expect(noticeB).toHaveAttribute("data-status", "focus");
  await expect(noticeB).toHaveAttribute("data-holder", "opponent");
  await expect(noticeB.getByTestId("online-priority-title")).toHaveText("Waiting for Ana");
  await expect(noticeB.getByTestId("online-priority-detail")).toHaveText(
    "Ana has Focus in the Showdown.",
  );
  await expect(noticeB.getByTestId("online-priority-hint")).toHaveText(
    "You'll get Focus if Ana passes.",
  );
  await shot(pageA, "3-showdown-focus-p1");

  // p1 passes Focus: p2 now holds Focus and sees it; p1 waits.
  await pageA.getByRole("button", { name: "Pass Focus" }).click();
  await expect(noticeB).toHaveAttribute("data-status", "focus");
  await expect(noticeB).toHaveAttribute("data-holder", "you");
  await expect(noticeB.getByTestId("online-priority-title")).toHaveText("You have Focus");
  await expect(noticeB.getByTestId("online-priority-detail")).toHaveText(
    "You have Focus in the Showdown.",
  );
  await expect(noticeA).toHaveAttribute("data-holder", "opponent");
  await expect(noticeA.getByTestId("online-priority-title")).toHaveText("Waiting for Bia");
  await expect(noticeA.getByTestId("online-priority-detail")).toHaveText(
    "Bia has Focus in the Showdown.",
  );
  await expect(noticeA.getByTestId("online-priority-hint")).toHaveText(
    "You'll get Focus if Bia passes.",
  );
  await shot(pageB, "4-showdown-focus-p2");

  // p2 passes Focus too: the Showdown closes and p1 is back on its turn.
  await pageB.getByRole("button", { name: "Pass Focus" }).click();
  await expect(pageA.getByTestId("battlefield-prompt")).toHaveCount(0);
  await expect(noticeA).toHaveAttribute("data-status", "turn");
  await expect(noticeA.getByTestId("online-priority-title")).toHaveText("Your Turn");

  // No hidden card, config or deck list leaked into either seat's frames/DOM.
  expectNoLeak(framesA, HIDDEN_FROM_P1, "p1");
  expectNoLeak(framesB, HIDDEN_FROM_P2, "p2");
  await hiddenOpponentInDom(pageA, HIDDEN_FROM_P1);
  await hiddenOpponentInDom(pageB, HIDDEN_FROM_P2);

  await contextA.close();
  await contextB.close();
});
