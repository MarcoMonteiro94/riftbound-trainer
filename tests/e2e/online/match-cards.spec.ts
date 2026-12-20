/**
 * E2E de cartas online (F7 I5, seção 14 de docs/online-architecture.md):
 * dois contextos com seed fixa (7), decks fixos escolhidos no lobby
 * (Annie p1 × Garen p2), setup interativo completo e uma carta jogada da mão
 * pela UI real. O outro contexto vê a carta na Chain e depois na Base, a mão
 * do oponente continua oculta, o `data-seq` avança e os frames WS de cada
 * assento nunca carregam cartas ocultas, config ou deckLists.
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
const PLAYED = "Traveling Merchant";

// Seed 7 opening hands derived from the fixed starters (Annie/Garen); the
// played card becomes public, the remaining hand cards never might.
const HIDDEN_FROM_P1 = [
  "Petty Officer",
  "Noxian Drummer",
  "Decisive Strike",
  "Recruit the Vanguard",
  "Daring Poro",
  "Crackshot Corsair",
];
const HIDDEN_FROM_P2 = ["Gust", "Sneaky Deckhand", "Tibbers", "Pouty Poro", "Mystic Poro"];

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

test("two contexts play from the hand with fixed decks/seed and hide the opponent's hand", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const contextA: BrowserContext = await newAuthedContext(browser);
  const contextB: BrowserContext = await newAuthedContext(browser);
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  const framesA = recordFrames(pageA);
  const framesB = recordFrames(pageB);

  // A creates a room with a fixed seed and explicitly selects Annie in the lobby.
  await pageA.goto(`/online?seed=${SEED}`);
  await openPrivateRoom(pageA);
  await pageA.getByTestId("online-create-name").fill("Ana");
  await pageA.getByTestId("online-create").click();
  await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
  const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
  await expect(pageA.getByTestId("online-lobby-source")).toContainText(`Seed ${SEED}`);
  await selectLobbyDeck(pageA, "starter:annie");
  await expect(pageA.getByTestId("online-seat-p1")).toContainText("Annie – Dark Child");

  // B joins by code and selects Garen.
  await pageB.goto(`/online/room/${code}`);
  await expect(pageB.getByTestId("online-lobby")).toBeVisible();
  await selectLobbyDeck(pageB, "starter:garen");
  await expect(pageB.getByTestId("online-seat-p2")).toContainText("Garen – Might of Demacia");
  // Each seat sees only the public deck summary of the opponent.
  await expect(pageA.getByTestId("online-seat-p2")).toContainText("Garen - Commander");
  await expect(pageB.getByTestId("online-seat-p1")).toContainText("Annie - Fiery");

  await pageA.getByTestId("online-ready").click();
  await expect(pageB.getByTestId("online-lobby-status")).toContainText("Ana is ready");
  await pageB.getByTestId("online-ready").click();

  await expect(pageA.getByTestId("match-table")).toBeVisible();
  await expect(pageB.getByTestId("match-table")).toBeVisible();
  await passInteractiveSetup(pageA, pageB);

  await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seat", "p1");
  await expect(pageB.getByTestId("match-table")).toHaveAttribute("data-seat", "p2");
  await expect(pageA.getByTestId("match-source")).toContainText(`Room ${code} · Seed ${SEED}`);
  await hiddenOpponentInDom(pageA, HIDDEN_FROM_P1);
  await hiddenOpponentInDom(pageB, HIDDEN_FROM_P2);
  await testInfo.attach("lobby-and-setup", {
    body: await pageA.screenshot(),
    contentType: "image/png",
  });

  // p1 plays Traveling Merchant from the hand (cost 2): the unit enters p1's Base.
  const seqBefore = Number(await pageA.getByTestId("match-table").getAttribute("data-seq"));
  await playCardFromHand(pageA, PLAYED);
  await expect(pageB.getByRole("region", { name: "Ana's Base" })).toContainText(PLAYED);
  await expect(pageA.getByRole("region", { name: "Your Base" })).toContainText(PLAYED);
  await expect(pageB.getByTestId("match-table")).not.toHaveAttribute("data-seq", String(seqBefore));
  await expect(pageA.getByTestId("match-table")).not.toHaveAttribute("data-seq", String(seqBefore));
  const seqAfterPlay = Number(await pageB.getByTestId("match-table").getAttribute("data-seq"));
  expect(seqAfterPlay).toBeGreaterThan(seqBefore);
  // The opponent's hand is still hidden after the card is played.
  await hiddenOpponentInDom(pageA, HIDDEN_FROM_P1);
  await hiddenOpponentInDom(pageB, HIDDEN_FROM_P2);
  // The turn log shows the play on both seats.
  await expect(pageA.getByTestId("turn-log")).toContainText(PLAYED);
  await expect(pageB.getByTestId("turn-log")).toContainText(PLAYED);
  await testInfo.attach("card-on-base", {
    body: await pageB.screenshot(),
    contentType: "image/png",
  });

  // Neither seat's WS frames leaked hidden cards, config or deck lists.
  expectNoLeak(framesA, HIDDEN_FROM_P1, "p1");
  expectNoLeak(framesB, HIDDEN_FROM_P2, "p2");

  await contextA.close();
  await contextB.close();
});
