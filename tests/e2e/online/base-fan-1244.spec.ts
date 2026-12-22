/**
 * #1244: reprodução em partida online real (seed 7, decks salvos Annie Salva × Garen Salvo,
 * sem estado injetado) do Base com 3 cartas: 1 Traveling Merchant pronta + 2 exaustas.
 * O centro da unidade pronta precisa retornar o próprio botão Move (elementFromPoint), o
 * clique abre os destinos de movimento, e o documento não ganha scroll.
 */

import postgres from "postgres";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { validateDeck, type DeckList } from "@/lib/sim/cards";
import {
  newAuthedContext,
  selectLobbyDeck,
  startOnlineFixture,
  type OnlineFixture,
} from "./fixture";
import { passSetup } from "./setup";
import {
  AUTH_STATE_PATH,
  AUTH_STATE_PATHS,
  E2E_EXTRA_ACCOUNTS,
  E2E_PLAYER_ID,
} from "../support/auth-state";

let fixture: OnlineFixture;

const P1_DECK_ID = "f1244000-0000-4000-8000-000000000001";
const P2_DECK_ID = "f1244000-0000-4000-8000-000000000002";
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
      await seedDeck(sql, P1_DECK_ID, E2E_PLAYER_ID, "Annie Salva", P1_DECK);
      await seedDeck(sql, P2_DECK_ID, E2E_EXTRA_ACCOUNTS[0]!.id, "Garen Salvo", P2_DECK);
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

test.use({ video: "on-first-retry", trace: "on-first-retry", screenshot: "only-on-failure" });

async function context(
  browser: Browser,
  storageState: string,
  viewport: { width: number; height: number },
): Promise<BrowserContext> {
  const created = await newAuthedContext(browser, { storageState, viewport });
  await created.addInitScript(
    ({ wsUrl }) => {
      (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
        wsUrl;
    },
    { wsUrl: fixture.wsUrl },
  );
  return created;
}

type Act = string | { readonly select: string; readonly follow: string };

async function clickName(page: Page, name: string) {
  const locator = page.getByRole("button", { name, exact: true }).first();
  await expect(locator).toBeVisible({ timeout: 10_000 });
  await expect(locator).toBeEnabled({ timeout: 5_000 });
  await locator.click({ timeout: 8_000 });
  await page.waitForTimeout(120);
}

/**
 * Selection is local to a view: if a delayed WS state lands between choosing a card
 * and its destination/Confirm, the UI drops the selection and the follow-up button
 * never appears. Wait for the follow-up and re-select while the state is still
 * settling instead of just extending the timeout.
 */
async function clickSelectThen(page: Page, select: string, follow: string) {
  const selectedButton = () => page.getByRole("button", { name: select, exact: true }).first();
  const followButton = () => page.getByRole("button", { name: follow, exact: true }).first();
  const deadline = Date.now() + 20_000;
  let lastError: unknown = null;
  while (Date.now() < deadline) {
    try {
      const first = selectedButton();
      await expect(first).toBeVisible({ timeout: 5_000 });
      if ((await first.getAttribute("aria-pressed")) !== "true") {
        await expect(first).toBeEnabled({ timeout: 5_000 });
        await first.click({ timeout: 5_000 });
      }
      const next = followButton();
      await expect(next).toBeVisible({ timeout: 2_000 });
      await expect(next).toBeEnabled({ timeout: 2_000 });
      await next.click({ timeout: 5_000 });
      await page.waitForTimeout(120);
      return;
    } catch (error) {
      lastError = error;
      await page.waitForTimeout(150);
    }
  }
  throw lastError ?? new Error(`Never reached ${follow} after selecting ${select}`);
}

test("ready Base unit center hits its own Move button in a real online match", async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const a = await context(browser, AUTH_STATE_PATH, { width: 1440, height: 900 });
  const b = await context(browser, AUTH_STATE_PATHS[1]!, { width: 1440, height: 900 });
  const p1 = await a.newPage();
  const p2 = await b.newPage();
  try {
    await p1.goto("/online?seed=7");
    await p1.getByTestId("open-private").click();
    await p1.getByTestId("online-create-name").fill("Player 1");
    await p1.getByTestId("online-create").click();
    await expect(p1).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    const code = (await p1.getByTestId("online-room-code").textContent())!.trim();
    await p2.goto(`/online/room/${code}`);
    await expect(p2.getByTestId("online-lobby")).toBeVisible();
    await selectLobbyDeck(p1, `saved:${P1_DECK_ID}`);
    await selectLobbyDeck(p2, `saved:${P2_DECK_ID}`);
    await p1.getByTestId("online-ready").click();
    await p2.getByTestId("online-ready").click();
    await expect(p1.getByTestId("match-table")).toBeVisible();
    await expect(p2.getByTestId("match-table")).toBeVisible();
    await passSetup([
      { page: p1, toss: "first" },
      { page: p2, toss: "second" },
    ]);

    const acts: Array<[Page, Act]> = [
      [
        p1,
        {
          select: "Select Traveling Merchant, unit, cost 2, 2 Might, ready, playable",
          follow: "Confirm play",
        },
      ],
      [p1, "End Turn"],
      [p1, "Choose Fury Rune, exhausted"],
      [p1, "More: Chaos Rune"],
      [p1, "Confirm"],
      [p1, "Resolve"],
      [p2, "Resolve"],
      [
        p2,
        {
          select: "Select Faithful Manufactor, unit, cost 3, 2 Might, ready, playable",
          follow: "Play here: Your Base",
        },
      ],
      [p2, "Resolve"],
      [p1, "Pass — let Faithful Manufactor resolve"],
      [p2, "End Turn"],
      [
        p1,
        {
          select: "Select Traveling Merchant, unit, cost 2, 2 Might, ready, playable",
          follow: "Confirm play",
        },
      ],
      [
        p1,
        {
          select: "Move Traveling Merchant, unit, cost 2, 2 Might, ready",
          follow: "Move here: Grove of the God-Willow",
        },
      ],
      [p1, "Resolve"],
      [p2, "Resolve"],
      [p1, { select: "Choose Incinerate, spell, cost 2, ready, Action", follow: "Confirm" }],
      [p1, "Pass Focus"],
      [p2, "Pass Focus"],
      [p1, "End Turn"],
      [p1, "Confirm"],
      [p1, "Resolve"],
      [p2, "Resolve"],
      [
        p2,
        {
          select: "Move Faithful Manufactor, unit, cost 3, 2 Might, ready",
          follow: "Move here: Grove of the God-Willow",
        },
      ],
      [p2, "Pass Focus"],
      [p1, "Pass Focus"],
      [
        p2,
        {
          select: "Select Vanguard Sergeant, unit, cost 4, 4 Might, ready, playable",
          follow: "Confirm play",
        },
      ],
      [
        p2,
        {
          select: "Move Recruit, unit, cost 0, 1 Might, ready",
          follow: "Move here: Altar to Unity",
        },
      ],
      [p2, "Pass Focus"],
      [p1, "Pass Focus"],
      [p2, "End Turn"],
      [p1, "Move Traveling Merchant, unit, cost 2, 2 Might, ready"],
      [
        p1,
        {
          select: "Select Morbid Return, spell, cost 2, ready, Action, playable",
          follow: "Confirm play",
        },
      ],
      [p1, "Resolve"],
      [p2, "Resolve"],
      [
        p1,
        {
          select: "Select Traveling Merchant, unit, cost 2, 2 Might, ready, playable",
          follow: "Confirm play",
        },
      ],
      [
        p1,
        {
          select: "Select Mystic Poro, unit, cost 2, 2 Might, ready, Vision, playable",
          follow: "Play here: Your Base",
        },
      ],
      [p1, "Resolve"],
      [p2, "Resolve"],
      [p1, { select: "Sneaky Deckhand", follow: "Confirm" }],
    ];
    for (const [page, act] of acts) {
      if (typeof act === "string") await clickName(page, act);
      else await clickSelectThen(page, act.select, act.follow);
    }

    const info = await p1.evaluate(() => {
      const base = [...document.querySelectorAll("section")].find(
        (section) => section.getAttribute("aria-label") === "Your Base",
      );
      const buttons = base ? [...base.querySelectorAll("li > button")] : [];
      const ready = buttons.find((button) =>
        button.getAttribute("aria-label")?.startsWith("Move Traveling Merchant"),
      );
      if (base === undefined || ready === undefined) return null;
      const rect = ready.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const top = document.elementFromPoint(x, y);
      const hit = top?.closest("button") ?? null;
      return {
        readyLabel: ready.getAttribute("aria-label"),
        hitLabel: hit?.getAttribute("aria-label") ?? null,
        self: hit === ready || ready.contains(top),
        buttonCount: buttons.length,
        baseText: base.textContent ?? "",
        scroll: {
          sh: document.documentElement.scrollHeight,
          sw: document.documentElement.scrollWidth,
          ih: innerHeight,
          iw: innerWidth,
        },
      };
    });
    expect(info, "Your Base has the ready Traveling Merchant").not.toBeNull();
    expect(info!.buttonCount).toBe(3);
    expect(info!.readyLabel).toBe("Move Traveling Merchant, unit, cost 2, 2 Might, ready");
    expect(info!.hitLabel).toBe(info!.readyLabel);
    expect(info!.self).toBe(true);
    expect(info!.scroll.sh).toBeLessThanOrEqual(info!.scroll.ih);
    expect(info!.scroll.sw).toBeLessThanOrEqual(info!.scroll.iw);
    await testInfo.attach("base-fan-ready-center", {
      body: JSON.stringify(info, null, 2),
      contentType: "application/json",
    });
    await testInfo.attach("base-fan-online", {
      body: await p1.screenshot(),
      contentType: "image/png",
    });

    // The action is reachable: clicking the ready card enters Move mode with destinations.
    await p1.getByRole("button", { name: info!.readyLabel!, exact: true }).click();
    await expect(p1.getByRole("button", { name: /^Move here:/ }).first()).toBeVisible();
  } finally {
    await a.close();
    await b.close();
  }
});
