/**
 * #1422: em partida online real (seed 22, decks salvos Sett × Annie, sem estado
 * injetado), a Disintegrate do p2 mata o Pit Rookie com buff do p1 no
 * battlefield. O controlador paga o Sett - The Boss, a unidade volta à Base
 * exausta e o p2 (dono da Disintegrate) não compra: a mão dele continua com o
 * mesmo número de cartas, contado com a Disintegrate já fora da mão.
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
  "f1422000-0000-4000-8000-000000000001",
  "f1422000-0000-4000-8000-000000000002",
] as const;

const counts = (entries: readonly (readonly [string, number])[]) =>
  entries.map(([name, count]) => ({ name, count }));

const SETT: DeckList = {
  legend: "Sett - The Boss",
  champion: "Sett - Kingpin",
  mainDeck: counts([
    ["Rengar - Trophy Hunter", 2],
    ["Kayle - Justified", 2],
    ["Fiora - Victorious", 3],
    ["Irresistible Faefolk", 3],
    ["Nidalee - Cat Form", 1],
    ["Vi - Peacekeeper", 2],
    ["Trifarian Captain", 3],
    ["Ruin Runner", 2],
    ["First Mate", 3],
    ["Pit Rookie", 3],
    ["Kinkou Initiate", 1],
    ["Showstopper", 3],
    ["Rampage", 2],
    ["Call to Glory", 3],
    ["Punch First", 3],
    ["Pillaged Armory", 3],
  ]),
  runes: counts([
    ["Body Rune", 6],
    ["Order Rune", 6],
  ]),
  battlefields: ["Monastery of Hirana", "Amateur Recital", "Valley of Idols"],
};

const ANNIE: DeckList = {
  legend: "Annie - Dark Child",
  champion: "Annie - Fiery",
  mainDeck: counts([
    ["Annie - Fiery", 1],
    ["Annie - Stubborn", 2],
    ["Pouty Poro", 3],
    ["Mystic Poro", 3],
    ["Traveling Merchant", 3],
    ["Sneaky Deckhand", 3],
    ["Maddened Marauder", 3],
    ["Sai Scout", 3],
    ["Tibbers", 2],
    ["Gust", 3],
    ["Incinerate", 3],
    ["Flash", 2],
    ["Morbid Return", 3],
    ["Disintegrate", 3],
    ["Firestorm", 3],
  ]),
  runes: counts([
    ["Fury Rune", 6],
    ["Chaos Rune", 6],
  ]),
  battlefields: ["Void Gate", "Windswept Hillock", "Grove of the God-Willow"],
};

async function seedDeck(sql: postgres.Sql, id: string, ownerId: string, deck: DeckList) {
  await sql`delete from decks where id = ${id}`;
  await sql`
    insert into decks (id, owner_id, name, legend, champion, format, is_legal)
    values (${id}, ${ownerId}, ${`#1422 ${deck.legend}`}, ${deck.legend}, ${deck.champion}, 'standard', true)`;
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
  expect(validateDeck(SETT)).toEqual([]);
  expect(validateDeck(ANNIE)).toEqual([]);
  const url = dbUrl();
  if (url !== null) {
    const sql = postgres(url, { max: 1 });
    try {
      await seedDeck(sql, DECK_IDS[0], E2E_PLAYER_ID, SETT);
      await seedDeck(sql, DECK_IDS[1], E2E_EXTRA_ACCOUNTS[0]!.id, ANNIE);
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

const QUESTION = "Pay 1 Body or Order Power to save Pit Rookie with Sett - The Boss?";

const handCount = (page: Page): Promise<number> =>
  page
    .getByRole("list", { name: "Cards in your hand" })
    .getByRole("button", { name: /^Select / })
    .count();

const seqOf = (page: Page): Promise<string | null> =>
  page
    .getByTestId("match-table")
    .getAttribute("data-seq")
    .catch(() => null);

async function click(page: Page, name: string | RegExp, exact = false, waitSeq = true) {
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
  if (waitSeq && before !== null) {
    await expect.poll(() => seqOf(page), { timeout: 10_000 }).not.toBe(before);
  }
  await page.waitForTimeout(100);
}

async function chainActionText(page: Page): Promise<string> {
  const action = page.getByTestId("chain-action");
  if ((await action.count().catch(() => 0)) === 0) return "";
  return ((await action.textContent({ timeout: 500 }).catch(() => "")) ?? "").trim();
}

async function clickAction(page: Page): Promise<"clicked" | "wait" | "none"> {
  // The Respond dialog (#992) can open over the table: pass through it.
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
  for (let i = 0; i < 60; i += 1) {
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
    if (++idle >= 15) return;
    await p1.waitForTimeout(120);
  }
}

async function passUntilQuestion(p1: Page, p2: Page): Promise<void> {
  for (let i = 0; i < 60; i += 1) {
    if (
      await p1
        .getByText(QUESTION)
        .first()
        .isVisible()
        .catch(() => false)
    )
      return;
    let clicked = false;
    for (const page of [p2, p1]) clicked = (await clickAction(page)) === "clicked" || clicked;
    if (!clicked) await p1.waitForTimeout(150);
  }
}

test("Disintegrate on a buffed unit saved by Sett - The Boss draws nothing (seed 22)", async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const viewport = { width: 1440, height: 900 };
  const a = await context(browser, AUTH_STATE_PATH, viewport);
  const b = await context(browser, AUTH_STATE_PATHS[1]!, viewport);
  const p1 = await a.newPage();
  const p2 = await b.newPage();
  try {
    await p1.goto("/online?seed=22");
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
    // Vez 1 do p1: Pit Rookie vai para a Base. Vez do p2: passa.
    await click(p1, /^Select Pit Rookie, .*playable$/, false, false);
    await click(p1, "Confirm play", true);
    await passChain(p1, p2);
    await click(p1, "End Turn", true);
    await passChain(p1, p2);
    await click(p2, "End Turn", true);
    await passChain(p1, p2);

    // Vez 2 do p1: o segundo Pit Rookie buffa o primeiro (3 Might); move-o para Amateur Recital.
    await click(p1, /^Select Pit Rookie, .*playable$/, false, false);
    await click(p1, "Confirm play", true);
    await passChain(p1, p2);
    await click(p1, /^Move Pit Rookie, .*3 Might, ready/, false, false);
    await click(p1, "Move here: Amateur Recital", true);
    await passChain(p1, p2);
    await click(p1, "End Turn", true);
    await passChain(p1, p2);

    // Vez do p2: Disintegrate mata o Pit Rookie com buff (3 de dano em 3 Might).
    await click(p2, /^(Select|Choose) Disintegrate, .*playable$/, false, false);
    const confirmPlay = p2
      .getByRole("button", { name: /^(Confirm play|Auto pay for Disintegrate)$/ })
      .first();
    await expect(confirmPlay).toBeVisible({ timeout: 10_000 });
    await confirmPlay.click();
    // Se a Disintegrate pedir alvo (quando há mais de um unit no campo), escolhe o Pit Rookie.
    const decision = p2.getByTestId("decision");
    if (await decision.isVisible().catch(() => false)) {
      await decision
        .getByRole("button", { name: /Pit Rookie/ })
        .first()
        .click();
      const confirm = decision.getByRole("button", { name: "Confirm", exact: true });
      if (await confirm.isEnabled().catch(() => false)) await confirm.click();
    }
    // O p2 passa até a resolução; o p1 responde à pergunta do Sett.
    await passUntilQuestion(p1, p2);
    await expect(p1.getByText(QUESTION).first()).toBeVisible();
    const question = p1.getByRole("group", { name: "Yes or no" });
    await expect(question.getByRole("button", { name: "Yes" })).toBeEnabled();
    await expect(p2.getByText(QUESTION)).toHaveCount(0);
    // Quem jogou a Disintegrate foi o p2: a mão dele, já sem a Disintegrate,
    // não pode crescer quando o Sett salva a unidade.
    const p2HandBefore = await handCount(p2);
    await p1.screenshot({ path: testInfo.outputPath("sett-question.png") });
    await click(p1, "Yes", true);
    // Resolve o gatilho/stack restante: sem compra, a mão do p2 continua igual.
    await passChain(p1, p2);
    const base = p1.getByRole("region", { name: "Your Base" });
    // Os dois Pit Rookies estão na Base (o segundo ficou lá e o primeiro foi
    // devolvido pelo Sett), exaustos: o buff foi gasto e a unidade voltou.
    await expect(
      base.getByRole("img", { name: /^Pit Rookie, unit, cost 2, 2 Might, exhausted/ }),
    ).toHaveCount(2);
    await expect
      .poll(
        async () =>
          await p1
            .getByRole("region", { name: "Battlefield Amateur Recital" })
            .getByRole("img", { name: /Pit Rookie/ })
            .count(),
      )
      .toBe(0);
    expect(await handCount(p2)).toBe(p2HandBefore);
    const observed = {
      seed: 22,
      p2HandBefore,
      p2HandAfter: await handCount(p2),
      base: await base.textContent(),
    };
    await testInfo.attach("disintegrate-sett-1422.json", {
      body: JSON.stringify(observed, null, 2),
      contentType: "application/json",
    });
    await p1.screenshot({ path: testInfo.outputPath("sett-paid.png") });
  } finally {
    await a.close();
    await b.close();
  }
});
