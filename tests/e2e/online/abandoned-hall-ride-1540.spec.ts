/**
 * #1540 (420.4.a): partida online real, os dois lados jogados pelo teste, sem estado injetado.
 * Seed 118, decks salvos fixos (Diana com Abandoned Hall + The Empyrean + 2 Ride The Wind na
 * mão inicial × Garen). O p1 joga The Empyrean na vez 4 e, na vez 5, move-o com Ride The Wind:
 * para dentro de Abandoned Hall, o gatilho do Hall dispara depois que a magia resolve e dá
 * +1 Might (8 -> 9); para fora do Hall, o gatilho dispara depois da magia e não acha unidade
 * aqui (Might continua 9, não 10).
 */

import postgres from "postgres";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { validateDeck, type DeckList } from "@/lib/sim/cards";
import {
  createRoom,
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

const DECK_IDS = [
  "f1540000-0000-4000-8000-000000000001",
  "f1540000-0000-4000-8000-000000000002",
] as const;

const P1_DECK: DeckList = {
  legend: "Diana - Scorn of the Moon",
  champion: "Diana - Lunari",
  mainDeck: [
    { name: "Hwei - Brooding Painter", count: 3 },
    { name: "Fizz - Trickster", count: 2 },
    { name: "Tideturner", count: 3 },
    { name: "Ravenbloom Student", count: 3 },
    { name: "Hard Bargain", count: 2 },
    { name: "Flash", count: 2 },
    { name: "Stupefy", count: 3 },
    { name: "Acceptable Losses", count: 2 },
    { name: "Ride The Wind", count: 3 },
    { name: "Moonfall", count: 2 },
    { name: "Star-Crossed", count: 2 },
    { name: "Gust", count: 2 },
    { name: "Retreat", count: 2 },
    { name: "Patched Porobot", count: 3 },
    { name: "Vex - Apathetic", count: 1 },
    { name: "The Empyrean", count: 3 },
    { name: "Siren's Song", count: 1 },
  ],
  runes: [
    { name: "Mind Rune", count: 6 },
    { name: "Chaos Rune", count: 6 },
  ],
  battlefields: ["Sandswept Tomb", "Ripper's Bay", "Abandoned Hall"],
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
  deck: DeckList,
): Promise<void> {
  await sql`delete from decks where id = ${id}`;
  await sql`
    insert into decks (id, owner_id, name, legend, champion, format, is_legal)
    values (${id}, ${ownerId}, ${`#1540 ${deck.legend}`}, ${deck.legend}, ${deck.champion}, 'standard', true)`;
  const rows = [
    ...deck.mainDeck.map((entry) => ({ ...entry, slot: "main" })),
    ...deck.runes.map((entry) => ({ ...entry, slot: "rune" })),
    ...deck.battlefields.map((name) => ({ name, count: 1, slot: "battlefield" })),
  ];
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
      await seedDeck(sql, DECK_IDS[0], E2E_PLAYER_ID, P1_DECK);
      await seedDeck(sql, DECK_IDS[1], E2E_EXTRA_ACCOUNTS[0]!.id, P2_DECK);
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
      await sql`delete from decks where id in (${DECK_IDS[0]}, ${DECK_IDS[1]})`;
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

const seqOf = (page: Page): Promise<string | null> =>
  page
    .getByTestId("match-table")
    .getAttribute("data-seq")
    .catch(() => null);

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

async function click(page: Page, name: string | RegExp, exact = false): Promise<void> {
  const locator = page.getByRole("button", { name, exact }).first();
  const before = await seqOf(page);
  try {
    await locator.click({ timeout: 10_000 });
  } catch (error) {
    const names = await page
      .getByRole("button")
      .evaluateAll((all) => all.map((b) => b.getAttribute("aria-label") ?? b.textContent));
    throw new Error(`no button ${String(name)}; on screen: ${names.join(" | ")}`, { cause: error });
  }
  if (before !== null) {
    await expect.poll(() => seqOf(page), { timeout: 10_000 }).not.toBe(before);
  }
  await page.waitForTimeout(120);
}

async function chainActionText(page: Page): Promise<string> {
  const action = page.getByTestId("chain-action");
  if ((await action.count().catch(() => 0)) === 0) return "";
  return ((await action.textContent({ timeout: 500 }).catch(() => "")) ?? "").trim();
}

async function clickAction(page: Page): Promise<"clicked" | "wait" | "none"> {
  const responsePass = page.getByTestId("response-pass");
  if (await responsePass.isVisible().catch(() => false)) {
    const enabled = await responsePass.isEnabled().catch(() => false);
    if (!enabled) return "wait";
    const before = await seqOf(page);
    await responsePass.click().catch(() => {});
    if (before !== null) {
      await expect
        .poll(() => seqOf(page), { timeout: 10_000 })
        .not.toBe(before)
        .catch(() => {});
    }
    await page.waitForTimeout(120);
    return "clicked";
  }
  const action = page.getByTestId("chain-action");
  const text = await chainActionText(page);
  if (text.startsWith("Respond")) {
    await action.click().catch(() => {});
    await page.waitForTimeout(120);
    return "wait";
  }
  if (!["Resolve", "Pass", "Pass Focus"].includes(text)) return "none";
  const enabled = await action.isEnabled().catch(() => false);
  const locked = (await action.getAttribute("data-locked").catch(() => null)) === "true";
  if (!enabled || locked) return "wait";
  const before = await seqOf(page);
  await action.click().catch(() => {});
  if (before !== null) {
    await expect
      .poll(() => seqOf(page), { timeout: 10_000 })
      .not.toBe(before)
      .catch(() => {});
  }
  await page.waitForTimeout(120);
  return "clicked";
}

async function passChain(p1: Page, p2: Page): Promise<void> {
  let idle = 0;
  for (let i = 0; i < 80; i += 1) {
    let clicked = false;
    let waiting = false;
    for (const page of [p1, p2]) {
      const result = await clickAction(page);
      if (result === "clicked") clicked = true;
      if (result === "wait") waiting = true;
    }
    if (clicked || waiting) {
      idle = 0;
      await p1.waitForTimeout(120);
      continue;
    }
    const decision = p1.getByTestId("decision");
    if (
      (await decision.isVisible().catch(() => false)) &&
      /Abandoned Hall:/.test((await decision.textContent().catch(() => "")) ?? "")
    )
      return;
    if (++idle >= 12) return;
    await p1.waitForTimeout(120);
  }
}

async function endTurn(page: Page, p1: Page, p2: Page): Promise<void> {
  await click(page, /^End Turn/);
  await passChain(p1, p2);
}

async function selectCard(page: Page, name: string): Promise<void> {
  const card = page
    .getByRole("list", { name: "Cards in your hand" })
    .getByRole("button", { name: new RegExp(`^Select ${escape(name)},`) })
    .first();
  await expect(card).toBeEnabled({ timeout: 10_000 });
  await card.click();
}

async function clickIfVisible(page: Page, name: string | RegExp, exact = false): Promise<boolean> {
  const button = page.getByRole("button", { name, exact }).first();
  if (!(await button.isVisible().catch(() => false))) return false;
  if (!(await button.isEnabled().catch(() => false))) return false;
  await button.click();
  await page.waitForTimeout(150);
  return true;
}

async function playEmpyrean(page: Page): Promise<void> {
  await selectCard(page, "The Empyrean");
  const here = page.getByRole("button", { name: "Play here: Your Base", exact: true });
  await expect(here).toBeVisible({ timeout: 10_000 });
  await here.click();
  const decision = page.getByTestId("decision");
  await expect(decision).toContainText("Show Off", { timeout: 10_000 });
  await decision.getByRole("button", { name: "No", exact: true }).click();
}

async function playRide(page: Page): Promise<void> {
  await selectCard(page, "Ride The Wind");
  for (let i = 0; i < 80; i += 1) {
    if (
      (await page
        .getByTestId("decision")
        .getByRole("group", { name: /choose where/ })
        .count()
        .catch(() => 0)) > 0
    )
      return;
    if (
      (await page
        .getByRole("button", { name: /^Move here: / })
        .count()
        .catch(() => 0)) > 0
    )
      return;
    if (await clickIfVisible(page, "Auto pay for Ride The Wind", true)) break;
    if (await clickIfVisible(page, "Confirm play", true)) break;
    await page.waitForTimeout(150);
  }
  await expect(page.getByRole("button", { name: /^Move here: / }).first()).toBeVisible({
    timeout: 10_000,
  });
}

const empyreanIn = (page: Page, region: string | RegExp, might: number) =>
  page
    .getByRole("region", { name: region })
    .getByRole("img", { name: new RegExp(`^The Empyrean, unit, cost 8, ${might} Might`) });

test("Abandoned Hall + Ride The Wind: into the Hall gets +1 after resolution; out of the Hall does not", async ({
  browser,
}, testInfo) => {
  test.setTimeout(240_000);
  const viewport = { width: 1440, height: 900 };
  const a = await context(browser, AUTH_STATE_PATH, viewport);
  const b = await context(browser, AUTH_STATE_PATHS[1]!, viewport);
  const p1 = await a.newPage();
  const p2 = await b.newPage();
  try {
    await p1.goto("/online?seed=118");
    await createRoom(p1, { name: "Player 1" });
    await expect(p1).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    const code = (await p1.getByTestId("online-room-code").textContent())!.trim();
    await p2.goto(`/online/room/${code}`);
    await expect(p2.getByTestId("online-lobby")).toBeVisible();
    await selectLobbyDeck(p1, `saved:${DECK_IDS[0]}`);
    await selectLobbyDeck(p2, `saved:${DECK_IDS[1]}`);
    await p1.getByTestId("online-ready").click();
    await p2.getByTestId("online-ready").click();
    await expect(p1.getByTestId("match-table")).toBeVisible();
    await expect(p2.getByTestId("match-table")).toBeVisible();
    await passSetup([
      { page: p1, toss: "first" },
      { page: p2, toss: "second" },
    ]);

    // Turns 1–3: pass to the fourth turn of p1, then play The Empyrean at the Base (8 -> 8 Might).
    for (let turn = 1; turn <= 3; turn += 1) {
      await endTurn(p1, p1, p2);
      await endTurn(p2, p1, p2);
    }
    await playEmpyrean(p1);
    await passChain(p1, p2);
    await expect(empyreanIn(p1, "Your Base", 8)).toBeVisible({ timeout: 10_000 });
    await endTurn(p1, p1, p2);
    await endTurn(p2, p1, p2);

    // Turn 5: Ride The Wind moves The Empyrean into Abandoned Hall. The spell resolves first
    // (420.4.a); the Hall's trigger then gives +1 Might (8 -> 9).
    await playRide(p1);
    await click(p1, "Move here: Abandoned Hall", true);
    await passChain(p1, p2);
    const hallDecision = p1.getByTestId("decision");
    await expect(hallDecision).toContainText("Abandoned Hall:", { timeout: 10_000 });
    await hallDecision.getByRole("button", { name: "Yes", exact: true }).click();
    await passChain(p1, p2);
    await expect(empyreanIn(p1, "Battlefield Abandoned Hall", 9)).toBeVisible({
      timeout: 10_000,
    });
    await expect(
      p1.getByRole("region", { name: "Your Base" }).getByRole("img", { name: /^The Empyrean,/ }),
    ).toHaveCount(0);
    await testInfo.attach("1540-into-hall.png", {
      body: await p1.screenshot({ fullPage: true }),
      contentType: "image/png",
    });
    await p1.screenshot({ path: testInfo.outputPath("1540-into-hall.png"), fullPage: true });

    // Second Ride The Wind moves it out to the Base. The trigger happens after the spell
    // resolves (420.4.a) and finds no unit here, so Might stays 9 (not 10).
    await playRide(p1);
    await click(p1, "Move here: Your Base", true);
    await passChain(p1, p2);
    const secondDecision = p1.getByTestId("decision");
    await expect(secondDecision).toContainText("Abandoned Hall:", { timeout: 10_000 });
    await secondDecision.getByRole("button", { name: "Yes", exact: true }).click();
    await passChain(p1, p2);
    await expect(empyreanIn(p1, "Your Base", 9)).toBeVisible({ timeout: 10_000 });
    await expect(empyreanIn(p1, "Your Base", 10)).toHaveCount(0);
    await testInfo.attach("1540-out-of-hall.png", {
      body: await p1.screenshot({ fullPage: true }),
      contentType: "image/png",
    });
    await p1.screenshot({ path: testInfo.outputPath("1540-out-of-hall.png"), fullPage: true });
  } finally {
    await a.close();
    await b.close();
  }
});
