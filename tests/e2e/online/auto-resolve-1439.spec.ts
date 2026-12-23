/**
 * #1439: Auto resolve numa partida online real com duas contas, jogando da mão (seed 7,
 * decks salvos, sem estado injetado). p1 fica em On: o próprio item sai sozinho e o do
 * oponente sempre espera. p2 escolhe Off, On ou Hold no Setup e joga Faithful Manufactor,
 * cujo item é dele. Conta os `passPriority` que cada navegador mandou pelo WebSocket.
 */

import postgres from "postgres";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { validateDeck, type DeckList } from "@/lib/sim/cards";
import {
  newAuthedContext,
  selectLobbyDeck,
  startOnlineFixture,
  type OnlineFixture,
  createRoom,
} from "./fixture";
import { passSetup } from "./setup";
import { chooseAutoResolve } from "../helpers";
import {
  AUTH_STATE_PATH,
  AUTH_STATE_PATHS,
  E2E_EXTRA_ACCOUNTS,
  E2E_PLAYER_ID,
} from "../support/auth-state";

let fixture: OnlineFixture;

// Um par de decks por processo: o beforeAll/afterAll de um não apaga os do outro.
const WORKER = String(Number(process.env.TEST_PARALLEL_INDEX ?? 0) || 0).padStart(4, "0");
const P1_DECK_ID = `f1439000-${WORKER}-4000-8000-000000000001`;
const P2_DECK_ID = `f1439000-${WORKER}-4000-8000-000000000002`;
const P1_DECK: DeckList = {
  legend: "Annie - Dark Child",
  champion: "Annie - Fiery",
  mainDeck: [
    { name: "Annie - Fiery", count: 1 },
    { name: "Annie - Stubborn", count: 2 },
    { name: "Pouty Poro", count: 3 },
    { name: "Mystic Poro", count: 3 },
    { name: "Traveling Merchant", count: 3 },
    { name: "Sneaky Deckhand", count: 3 },
    { name: "Maddened Marauder", count: 3 },
    { name: "Sai Scout", count: 3 },
    { name: "Tibbers", count: 2 },
    { name: "Gust", count: 3 },
    { name: "Incinerate", count: 3 },
    { name: "Flash", count: 2 },
    { name: "Morbid Return", count: 3 },
    { name: "Disintegrate", count: 3 },
    { name: "Firestorm", count: 3 },
  ],
  runes: [
    { name: "Fury Rune", count: 6 },
    { name: "Chaos Rune", count: 6 },
  ],
  battlefields: ["Void Gate", "Windswept Hillock", "Grove of the God-Willow"],
};
const P2_DECK: DeckList = {
  legend: "Garen - Might of Demacia",
  champion: "Garen - Commander",
  mainDeck: [
    { name: "Garen - Rugged", count: 2 },
    { name: "Garen - Commander", count: 1 },
    { name: "Daring Poro", count: 3 },
    { name: "Crackshot Corsair", count: 3 },
    { name: "First Mate", count: 3 },
    { name: "Faithful Manufactor", count: 3 },
    { name: "Noxian Drummer", count: 3 },
    { name: "Vanguard Sergeant", count: 3 },
    { name: "Dune Drake", count: 2 },
    { name: "Petty Officer", count: 3 },
    { name: "Vanguard Attendant", count: 3 },
    { name: "Confront", count: 3 },
    { name: "Back to Back", count: 3 },
    { name: "Decisive Strike", count: 2 },
    { name: "Recruit the Vanguard", count: 3 },
  ],
  runes: [
    { name: "Body Rune", count: 6 },
    { name: "Order Rune", count: 6 },
  ],
  battlefields: ["Trifarian War Camp", "Altar to Unity", "Navori Fighting Pit"],
};

async function seedDeck(
  sql: postgres.Sql,
  id: string,
  ownerId: string,
  name: string,
  deck: DeckList,
): Promise<void> {
  await sql`delete from decks where id = ${id}`;
  await sql`
    insert into decks (id, owner_id, name, legend, champion, format, is_legal)
    values (${id}, ${ownerId}, ${name}, ${deck.legend}, ${deck.champion}, 'standard', true)`;
  const rows: { name: string; slot: string; count: number }[] = [];
  const add = (slot: string, name: string, count: number) => {
    const found = rows.find((row) => row.slot === slot && row.name === name);
    if (found) found.count += count;
    else rows.push({ name, slot, count });
  };
  for (const entry of deck.mainDeck) add("main", entry.name, entry.count);
  for (const entry of deck.runes) add("rune", entry.name, entry.count);
  for (const name of deck.battlefields) add("battlefield", name, 1);
  for (const row of rows) {
    await sql`
      insert into deck_cards (deck_id, card_name, slot, count)
      values (${id}, ${row.name}, ${row.slot}, ${row.count})`;
  }
}

const dbUrl = () => {
  const url = process.env.DATABASE_URL;
  return url === undefined || url === "" ? null : url;
};

test.skip(dbUrl() === null, "needs DATABASE_URL for the fixed saved decks (CI online job)");

test.beforeAll(async () => {
  fixture = await startOnlineFixture();
  expect(validateDeck(P1_DECK)).toEqual([]);
  expect(validateDeck(P2_DECK)).toEqual([]);
  const url = dbUrl();
  if (url !== null) {
    const sql = postgres(url, { max: 1 });
    try {
      await seedDeck(sql, P1_DECK_ID, E2E_PLAYER_ID, "Annie Auto", P1_DECK);
      await seedDeck(sql, P2_DECK_ID, E2E_EXTRA_ACCOUNTS[0]!.id, "Garen Auto", P2_DECK);
    } finally {
      await sql.end();
    }
  }
});

test.afterAll(async () => {
  const url = dbUrl();
  if (url !== null) {
    const sql = postgres(url, { max: 1 });
    try {
      await sql`delete from decks where id in (${P1_DECK_ID}, ${P2_DECK_ID})`;
    } finally {
      await sql.end();
    }
  }
  await fixture?.stop();
});

async function context(
  browser: Browser,
  storageState: string,
  viewport: { width: number; height: number },
): Promise<BrowserContext> {
  const mobile = viewport.width < 900;
  const created = await newAuthedContext(browser, {
    storageState,
    viewport,
    appAutoResolve: true,
    ...(mobile ? { isMobile: true, hasTouch: true } : {}),
  });
  await created.addInitScript(
    ({ wsUrl }) => {
      (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
        wsUrl;
    },
    { wsUrl: fixture.wsUrl },
  );
  return created;
}

/** Quantos `passPriority` o navegador já mandou para o servidor. */
function countPasses(page: Page): () => number {
  let sent = 0;
  page.on("websocket", (socket) =>
    socket.on("framesent", (frame) => {
      if (String(frame.payload).includes('"type":"passPriority"')) sent += 1;
    }),
  );
  return () => sent;
}

/** Uma falha não pode gastar o teste inteiro. */
const CLICK = { timeout: 8_000 };

const action = (page: Page) => page.getByTestId("chain-action");

async function clickName(page: Page, name: string | RegExp) {
  const locator = page.getByRole("button", { name, exact: true }).first();
  await expect(locator).toBeVisible({ timeout: 15_000 });
  await locator.click({ timeout: 8_000 });
}

/** "Hold pressed": o Hold é apertado durante a contagem (tecla H no desktop, botão no celular). */
const SCENES = ["Off", "On", "Hold", "Hold pressed"] as const;
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
] as const;

for (const viewport of VIEWPORTS) {
  for (const scene of SCENES) {
    const mode = scene === "Hold pressed" ? "Hold" : scene;
    test(`Auto resolve ${scene} in a real online match at ${viewport.width}x${viewport.height}`, async ({
      browser,
    }, testInfo) => {
      test.setTimeout(180_000);
      const a = await context(browser, AUTH_STATE_PATH, viewport);
      const b = await context(browser, AUTH_STATE_PATHS[1]!, viewport);
      const p1 = await a.newPage();
      const p2 = await b.newPage();
      const p1Passes = countPasses(p1);
      const p2Passes = countPasses(p2);
      const shot = async (name: string, page: Page) =>
        testInfo.attach(name, {
          body: await page.screenshot({ path: testInfo.outputPath(`${name}.png`) }),
          contentType: "image/png",
        });
      try {
        await p1.goto("/online?seed=7");
        await createRoom(p1, { name: "Player 1" });
        await expect(p1).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
        const code = (await p1.getByTestId("online-room-code").textContent())!.trim();
        await p2.goto(`/online/room/${code}`);
        await expect(p2.getByTestId("online-lobby")).toBeVisible();
        await selectLobbyDeck(p1, `saved:${P1_DECK_ID}`);
        await selectLobbyDeck(p2, `saved:${P2_DECK_ID}`);
        await p1.getByTestId("online-ready").click(CLICK);
        await p2.getByTestId("online-ready").click(CLICK);
        await expect(p1.getByTestId("match-table")).toBeVisible();
        await expect(p2.getByTestId("match-table")).toBeVisible();
        await passSetup([
          { page: p1, toss: "first" },
          { page: p2, toss: "second" },
        ]);
        // The choice is made in the match Setup and saved on this device.
        await chooseAutoResolve(p2, mode);
        // "On" is the default: nothing is written until the player changes it.
        expect(
          await p2.evaluate(() => localStorage.getItem("riftbound.autoResolveTriggers") ?? "on"),
        ).toBe(mode.toLowerCase());

        // p1's own end-of-turn trigger (Annie) leaves by itself; for p2 it is the
        // opponent's item, so it waits even though p2 has nothing to answer with.
        await clickName(p1, "End Turn");
        await expect(action(p2)).toHaveText(/Resolve/);
        await expect.poll(p1Passes).toBe(1);
        await p2.waitForTimeout(2_500);
        expect(p2Passes()).toBe(0);
        await shot("p2-waits-for-opponent-item", p2);
        await action(p2).click(CLICK);
        await expect.poll(p2Passes).toBe(1);

        // p2 plays from the hand: the item on the Chain is their own.
        await clickName(p2, /^Select Faithful Manufactor,.*, playable/);
        // Lido antes do clique: a contagem começa dentro dele.
        const playedAt = Date.now();
        await clickName(p2, "Play here: Your Base");
        if (scene === "Off") {
          await expect(action(p2)).toHaveText(/Resolve/);
          await p2.waitForTimeout(2_500);
          expect(p2Passes()).toBe(1);
          await shot("p2-own-item-waits", p2);
          await action(p2).click(CLICK);
        } else if (scene === "Hold") {
          await expect(action(p2)).toHaveAttribute("data-kind", "hold");
          await expect(action(p2)).toHaveText(/^Hold/);
          await shot("p2-hold-counting", p2);
          expect(p2Passes()).toBe(1);
          await expect.poll(p2Passes).toBe(2);
          expect(Date.now() - playedAt).toBeGreaterThanOrEqual(2_000);
        } else if (scene === "Hold pressed") {
          await expect(action(p2)).toHaveAttribute("data-kind", "hold");
          if (viewport.width < 900) await action(p2).tap(CLICK);
          else await p2.keyboard.press("h");
          await expect(action(p2)).toHaveText(/^Resolve/);
          await p2.waitForTimeout(3_000);
          expect(p2Passes()).toBe(1);
          await shot("p2-held", p2);
          await action(p2).click(CLICK);
        }
        await expect.poll(p2Passes).toBe(2);
        // p1 (On) now faces the opponent's item and is never passed automatically.
        await expect(action(p1)).toHaveText(/Respond|Resolve|Pass/);
        await p1.waitForTimeout(2_500);
        expect(p1Passes()).toBe(1);
        expect(p2Passes()).toBe(2);
        await shot("p1-opponent-item-waits", p1);
      } finally {
        await a.close();
        await b.close();
      }
    });
  }
}
