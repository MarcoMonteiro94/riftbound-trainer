/**
 * #1119: a escolha de deck no lobby precisa sobreviver ao reload da página
 * (`/online/room/<code>`) e ao reidratar a sala, e o Ready deve iniciar a
 * partida com o deck exibido. Dois browsers reais, seed 7 fixa, sem estado
 * injetado: A escolhe Garen, recarrega a página, B entra e ambos dão Ready;
 * depois do setup interativo, a mão inicial de A é só de cartas Garen.
 */

import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { STARTER_DECKS } from "../../../src/lib/sim/cards";
import {
  newAuthedContext,
  openPrivateRoom,
  selectLobbyDeck,
  startOnlineFixture,
  type OnlineFixture,
} from "./fixture";
import { passSetup } from "./setup";

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture();
});

test.afterAll(async () => {
  await fixture.stop();
});

const SEED = 7;
async function authedContext(browser: Browser, wsUrl: string): Promise<BrowserContext> {
  const context = await newAuthedContext(browser);
  await context.addInitScript((url: string) => {
    (window as Window & { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ = url;
  }, wsUrl);
  return context;
}

async function handNames(page: Page): Promise<string[]> {
  const labels = await page
    .getByRole("list", { name: "Cards in your hand" })
    .getByRole("button")
    .evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label") ?? ""));
  return labels.map((label) => label.replace(/^Select\s+/, "").replace(/,.*$/, ""));
}

test("lobby deck choice survives reload and starts the match with the displayed deck", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const contextA: BrowserContext = await authedContext(browser, fixture.wsUrl);
  const contextB: BrowserContext = await authedContext(browser, fixture.wsUrl);
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();

  await pageA.goto(`/online?seed=${SEED}`);
  await openPrivateRoom(pageA);
  await pageA.getByTestId("online-create-name").fill("Ana");
  await pageA.getByTestId("online-create").click();
  await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
  const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
  await expect(pageA.getByTestId("online-lobby-source")).toContainText(`Seed ${SEED}`);

  await selectLobbyDeck(pageA, "starter:garen");
  await expect(pageA.getByTestId("selected-deck-name")).toHaveText("Garen – Might of Demacia");
  await expect(pageA.getByTestId("online-lobby-deck-label")).toContainText(
    "Your deck: Garen – Might of Demacia",
  );
  await expect(pageA.getByTestId("online-seat-p1")).toContainText("Deck: Garen – Might of Demacia");
  await testInfo.attach("lobby-before-reload", {
    body: await pageA.screenshot(),
    contentType: "image/png",
  });

  // Reload the room page: the server still owns the Garen choice and the
  // lobby must display it instead of the p1 default starter (Annie).
  await pageA.reload();
  await expect(pageA.getByTestId("online-lobby")).toBeVisible();
  await expect(pageA.getByTestId("selected-deck-name")).toHaveText("Garen – Might of Demacia");
  await expect(pageA.getByTestId("online-lobby-deck-label")).toContainText(
    "Your deck: Garen – Might of Demacia",
  );
  await expect(pageA.getByTestId("online-seat-p1")).toContainText(
    "Deck: Garen – Might of Demacia · Garen - Might of Demacia · Garen - Commander",
  );
  await testInfo.attach("lobby-after-reload", {
    body: await pageA.screenshot(),
    contentType: "image/png",
  });

  await pageB.goto(`/online/room/${code}`);
  await expect(pageB.getByTestId("online-lobby")).toBeVisible();
  await selectLobbyDeck(pageB, "starter:annie");
  await expect(pageB.getByTestId("selected-deck-name")).toHaveText("Annie – Dark Child");

  await pageA.getByTestId("online-ready").click();
  await expect(pageB.getByTestId("online-lobby-status")).toContainText("Ana is ready");
  await pageB.getByTestId("online-ready").click();
  await expect(pageA.getByTestId("match-table")).toBeVisible();
  await expect(pageB.getByTestId("match-table")).toBeVisible();
  await passSetup(
    [
      { page: pageA, toss: "second" },
      { page: pageB, toss: "second" },
    ],
    { steps: 60 },
  );

  const garenDeck = STARTER_DECKS.find((deck) => deck.id === "garen")!;
  const garenNames = new Set(garenDeck.mainDeck.map((entry) => entry.name));
  const hand = await handNames(pageA);
  expect(hand.length).toBeGreaterThan(0);
  expect(hand.every((name) => garenNames.has(name))).toBe(true);
  await expect(pageA.getByTestId("match-source")).toContainText(`Room ${code} · Seed ${SEED}`);
  await testInfo.attach("garen-hand-after-setup", {
    body: await pageA.screenshot(),
    contentType: "image/png",
  });

  await contextA.close();
  await contextB.close();
});
