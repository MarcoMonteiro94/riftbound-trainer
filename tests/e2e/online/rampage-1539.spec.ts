/**
 * #1539: Rampage numa partida online real (sem estado injetado), os dois lados
 * jogados pelo teste. Decks salvos fixos e seed 1460: o p1
 * baixa dois Determined Sentry, o p2 baixa Crackshot Corsair e Daring Poro, e
 * na vez 5 do p1 a Rampage é jogada da mão com 2 unidades próprias e 2 do
 * oponente. Antes da correção ela nem aparecia jogável (o custo opcional
 * [body] era cobrado como obrigatório).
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

test.describe.configure({ mode: "serial" });

let fixture: OnlineFixture;

const DECK_IDS = [
  "f1539000-0000-4000-8000-000000000001",
  "f1539000-0000-4000-8000-000000000002",
] as const;

const counts = (entries: readonly (readonly [string, number])[]) =>
  entries.map(([name, count]) => ({ name, count }));

const P1_DECK: DeckList = {
  legend: "Garen - Might of Demacia",
  champion: "Garen - Commander",
  mainDeck: counts([
    ["Rampage", 3],
    ["Determined Sentry", 3],
    ["Pit Rookie", 3],
    ["Daring Poro", 3],
    ["Dune Drake", 3],
    ["Vanguard Sergeant", 3],
    ["Faithful Manufactor", 3],
    ["Crackshot Corsair", 3],
    ["Noxian Drummer", 3],
    ["Petty Officer", 3],
    ["Vanguard Attendant", 3],
    ["Back to Back", 3],
    ["Confront", 3],
  ]),
  runes: counts([
    ["Body Rune", 6],
    ["Order Rune", 6],
  ]),
  battlefields: ["Monastery of Hirana", "Amateur Recital", "Valley of Idols"],
};

const P2_DECK: DeckList = {
  legend: "Garen - Might of Demacia",
  champion: "Garen - Commander",
  mainDeck: counts([
    ["Garen - Rugged", 2],
    ["Garen - Commander", 1],
    ["Daring Poro", 3],
    ["Crackshot Corsair", 3],
    ["First Mate", 3],
    ["Faithful Manufactor", 3],
    ["Noxian Drummer", 3],
    ["Vanguard Sergeant", 3],
    ["Dune Drake", 2],
    ["Petty Officer", 3],
    ["Vanguard Attendant", 3],
    ["Confront", 3],
    ["Back to Back", 3],
    ["Decisive Strike", 2],
    ["Recruit the Vanguard", 3],
  ]),
  runes: counts([
    ["Body Rune", 6],
    ["Order Rune", 6],
  ]),
  battlefields: ["Trifarian War Camp", "Altar to Unity", "Navori Fighting Pit"],
};

async function seedDeck(sql: postgres.Sql, id: string, ownerId: string, deck: DeckList) {
  await sql`delete from decks where id = ${id}`;
  await sql`
    insert into decks (id, owner_id, name, legend, champion, format, is_legal)
    values (${id}, ${ownerId}, ${`#1539 ${deck.legend}`}, ${deck.legend}, ${deck.champion}, 'standard', true)`;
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
  if (!noDb()) {
    const sql = postgres(dbUrl()!, { max: 1 });
    try {
      await sql`delete from decks where id in (${DECK_IDS[0]}, ${DECK_IDS[1]})`;
    } finally {
      await sql.end();
    }
  }
  await fixture?.stop();
});

function noDb() {
  return dbUrl() === null;
}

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

async function click(page: Page, name: string | RegExp, exact = false) {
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

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

async function playFromHand(page: Page, name: string): Promise<void> {
  const card = page
    .getByRole("list", { name: "Cards in your hand" })
    .getByRole("button", { name: new RegExp(`^Select ${escape(name)},`) })
    .first();
  await expect(card).toBeEnabled();
  await card.click();
  const here = page.getByRole("button", { name: /^Play here:/ });
  const confirm = page.getByRole("button", { name: "Confirm play", exact: true });
  const autoPay = page.getByRole("button", { name: `Auto pay for ${name}`, exact: true });
  const visible = async (locator: ReturnType<Page["getByRole"]>) =>
    await locator
      .first()
      .isVisible()
      .catch(() => false);
  let pickedLocation = false;
  for (let i = 0; i < 60; i += 1) {
    if (await visible(confirm)) {
      await confirm.click();
      return;
    }
    if (await visible(autoPay)) {
      await autoPay.click();
      return;
    }
    if (
      (await visible(here)) &&
      (await here
        .first()
        .isEnabled()
        .catch(() => false))
    ) {
      await here.first().click();
      pickedLocation = true;
      await page.waitForTimeout(250);
      continue;
    }
    if (pickedLocation && !(await visible(here))) return;
    await page.waitForTimeout(150);
  }
  if (await visible(confirm)) await confirm.click();
  else if (await visible(autoPay)) await autoPay.click();
  else throw new Error(`No confirm/auto pay for ${name}`);
}

async function endTurn(page: Page, p1: Page, p2: Page): Promise<void> {
  await click(page, /^End Turn/);
  await passChain(p1, p2);
}

async function chooseTarget(page: Page, name: RegExp): Promise<void> {
  const dialog = page.getByTestId("decision");
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("data-decision-kind", "chooseObjects");
  const target = page.getByRole("button", { name: new RegExp(`^Choose ${name.source}`) }).first();
  if (await target.isVisible().catch(() => false)) {
    await target.click();
  } else {
    await dialog.getByRole("button", { name }).first().click();
  }
  await page.waitForTimeout(250);
  const confirm = dialog.getByRole("button", { name: "Confirm", exact: true });
  if (
    (await confirm.isVisible().catch(() => false)) &&
    (await confirm.isEnabled().catch(() => false))
  ) {
    await confirm.click();
  }
}

const runeLine = (page: Page) =>
  page
    .getByRole("heading", { name: /^Runes ·/, includeHidden: true })
    .last()
    .textContent();

async function runRampage(
  browser: Browser,
  options: {
    seed: number;
    accept: boolean;
    p2Turn2: string;
    p2Turn4: string;
    label: string;
  },
  testInfo: import("@playwright/test").TestInfo,
): Promise<void> {
  test.setTimeout(240_000);
  const viewport = { width: 1440, height: 900 };
  const a = await context(browser, AUTH_STATE_PATH, viewport);
  const b = await context(browser, AUTH_STATE_PATHS[1]!, viewport);
  const p1 = await a.newPage();
  const p2 = await b.newPage();
  try {
    await p1.goto(`/online?seed=${options.seed}`);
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

    // Vez 1 do p1: primeiro Determined Sentry.
    await playFromHand(p1, "Determined Sentry");
    await passChain(p1, p2);
    await endTurn(p1, p1, p2);
    // Vez do p2: primeira unidade.
    await playFromHand(p2, options.p2Turn2);
    await passChain(p1, p2);
    await endTurn(p2, p1, p2);
    // Vez 2 do p1: segundo Determined Sentry.
    await expect(
      p1
        .getByRole("list", { name: "Cards in your hand" })
        .getByRole("button", { name: /^Select Determined Sentry,/ }),
    ).toHaveCount(1);
    await playFromHand(p1, "Determined Sentry");
    await passChain(p1, p2);
    await endTurn(p1, p1, p2);
    // Vez do p2: segunda unidade (alvo extra para a Rampage).
    await playFromHand(p2, options.p2Turn4);
    await passChain(p1, p2);
    await endTurn(p2, p1, p2);

    const yourBase = p1.getByRole("region", { name: "Your Base" });
    const theirBase = p1.getByRole("region", { name: /'s Base$/ });
    await expect(yourBase.getByRole("img", { name: /^Determined Sentry, unit/ })).toHaveCount(2);
    await expect(theirBase.getByRole("img", { name: /^Crackshot Corsair, unit/ })).toHaveCount(1);
    await expect(theirBase.getByRole("img", { name: /^Daring Poro, unit/ })).toHaveCount(1);
    const runesBefore = await runeLine(p1);
    await p1.screenshot({ path: testInfo.outputPath(`rampage-before-${options.label}.png`) });

    // Rampage da mão: aparece jogável com o custo opcional [body].
    const rampage = p1
      .getByRole("list", { name: "Cards in your hand" })
      .getByRole("button", { name: /^Select Rampage,/ })
      .first();
    await expect(rampage).toBeEnabled();
    await playFromHand(p1, "Rampage");

    // Escolhe a unidade própria (2 opções) e depois a inimiga (2 opções).
    const dialog = p1.getByTestId("decision");
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("data-decision-kind", "chooseObjects");
    await p1.screenshot({
      path: testInfo.outputPath(`rampage-target-friendly-${options.label}.png`),
    });
    await chooseTarget(p1, /Determined Sentry/);
    await expect(dialog).toHaveAttribute("data-decision-kind", "chooseObjects");
    await p1.screenshot({ path: testInfo.outputPath(`rampage-target-enemy-${options.label}.png`) });
    await chooseTarget(p1, /Daring Poro/);

    // Pergunta sim/não do custo adicional opcional [body].
    await expect(dialog).toHaveAttribute("data-decision-kind", "yesNo");
    const question = p1.getByRole("group", { name: "Yes or no" });
    await expect(question).toContainText(/Body Power/i);
    await expect(question.getByRole("button", { name: "Yes", exact: true })).toBeEnabled();
    await expect(question.getByRole("button", { name: "No", exact: true })).toBeEnabled();
    // O oponente não vê a pergunta.
    await expect(p2.getByTestId("decision")).toHaveCount(0);
    await p1.screenshot({ path: testInfo.outputPath(`rampage-question-${options.label}.png`) });
    await click(p1, options.accept ? "Yes" : "No", true);
    await passChain(p1, p2);

    if (options.accept) {
      // Yes: pagou 3 Energy + 1 Body; +2 Might (1 -> 3); o Daring Poro (2) morre.
      await expect(yourBase.getByRole("img", { name: /^Determined Sentry, unit/ })).toHaveCount(2);
      await expect(
        yourBase.getByRole("img", { name: /^Determined Sentry, unit, cost 1, 3 Might/ }),
      ).toHaveCount(1);
      await expect(theirBase.getByRole("img", { name: /^Daring Poro, unit/ })).toHaveCount(0);
      await expect(theirBase.getByRole("img", { name: /^Crackshot Corsair, unit/ })).toHaveCount(1);
    } else {
      // No: pagou só 3 Energy; sem +2 Might, o Sentry (1) morre para o Poro (2).
      await expect(yourBase.getByRole("img", { name: /^Determined Sentry, unit/ })).toHaveCount(1);
      await expect(theirBase.getByRole("img", { name: /^Daring Poro, unit/ })).toHaveCount(1);
      await expect(theirBase.getByRole("img", { name: /^Crackshot Corsair, unit/ })).toHaveCount(1);
    }
    const runesAfter = await runeLine(p1);
    await p1.screenshot({ path: testInfo.outputPath(`rampage-after-${options.label}.png`) });
    const observed = {
      seed: options.seed,
      answer: options.accept ? "Yes" : "No",
      runesBefore,
      runesAfter,
    };
    await testInfo.attach(`rampage-${options.label}-report.json`, {
      body: JSON.stringify(observed, null, 2),
      contentType: "application/json",
    });
  } finally {
    await a.close();
    await b.close();
  }
}

test("Rampage with 2 friendly units is played from hand and pays Yes (3 Energy + 1 Body, +2 Might)", async ({
  browser,
}, testInfo) => {
  await runRampage(
    browser,
    {
      seed: 1460,
      accept: true,
      p2Turn2: "Crackshot Corsair",
      p2Turn4: "Daring Poro",
      label: "yes",
    },
    testInfo,
  );
});

test("Rampage with 2 friendly units is played from hand and pays No (only 3 Energy)", async ({
  browser,
}, testInfo) => {
  await runRampage(
    browser,
    {
      seed: 1460,
      accept: false,
      p2Turn2: "Crackshot Corsair",
      p2Turn4: "Daring Poro",
      label: "no",
    },
    testInfo,
  );
});
