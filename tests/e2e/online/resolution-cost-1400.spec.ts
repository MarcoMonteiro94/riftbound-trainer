/**
 * #1400: custo pago durante a resolução usando runas, em partida online real (seed 56, decks
 * salvos Sett × Garen, sem estado injetado). O p1 buffa um Pit Rookie com outro, leva-o ao
 * battlefield e o Vanguard Sergeant do p2 o mata em combate: com a Rune Pool vazia, o p1 é
 * perguntado se paga o Power do Sett, paga reciclando uma runa e a unidade volta à Base.
 */

import postgres from "postgres";
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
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

// Os dois viewports semeiam os mesmos decks: em paralelo um apagaria os do outro.
test.describe.configure({ mode: "serial" });

let fixture: OnlineFixture;

const DECK_IDS = [
  "f1400000-0000-4000-8000-000000000001",
  "f1400000-0000-4000-8000-000000000002",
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

const GAREN: DeckList = {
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
    values (${id}, ${ownerId}, ${`#1400 ${deck.legend}`}, ${deck.legend}, ${deck.champion}, 'standard', true)`;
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

async function withDb(run: (sql: postgres.Sql) => Promise<void>) {
  const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
  try {
    await run(sql);
  } finally {
    await sql.end();
  }
}

const noDb = () => (process.env.DATABASE_URL ?? "") === "";

test.skip(noDb(), "needs DATABASE_URL for the fixed saved decks (CI online job)");

test.beforeAll(async () => {
  fixture = await startOnlineFixture();
  expect(validateDeck(SETT)).toEqual([]);
  expect(validateDeck(GAREN)).toEqual([]);
  await withDb(async (sql) => {
    await seedDeck(sql, DECK_IDS[0], E2E_PLAYER_ID, SETT);
    await seedDeck(sql, DECK_IDS[1], E2E_EXTRA_ACCOUNTS[0]!.id, GAREN);
  });
});

test.afterAll(async () => {
  if (!noDb()) {
    await withDb(async (sql) => {
      await sql`delete from decks where id in (${DECK_IDS[0]}, ${DECK_IDS[1]})`;
    });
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
const LEGEND_EXHAUSTED = "View Sett - The Boss, legend, cost 0, exhausted";
const SAVED = "View Pit Rookie, unit, cost 2, 2 Might, exhausted";

/** Runas do jogador, ready e exhausted, pelo título da região. */
async function runeCount(heading: Locator): Promise<number> {
  const text = (await heading.textContent()) ?? "";
  const [, ready, exhausted] = /(\d+) ready · (\d+) exhausted/.exec(text) ?? [];
  return Number(ready) + Number(exhausted);
}

async function click(page: Page, name: string | RegExp) {
  const locator = page.getByRole("button", { name, exact: true }).first();
  try {
    await locator.click({ timeout: 10_000 });
  } catch (error) {
    const names = await page
      .getByRole("button")
      .evaluateAll((all) => all.map((b) => b.getAttribute("aria-label") ?? b.textContent));
    throw new Error(`no button ${String(name)}; on screen: ${names.join(" | ")}`, { cause: error });
  }
  await page.waitForTimeout(150);
}

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`Sett pays from the runes to save a unit killed in combat (${viewport.width}px)`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(180_000);
    const a = await context(browser, AUTH_STATE_PATH, viewport);
    const b = await context(browser, AUTH_STATE_PATHS[1]!, viewport);
    const p1 = await a.newPage();
    const p2 = await b.newPage();
    try {
      await p1.goto("/online?seed=56");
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

      const acts: Array<[Page, string | RegExp]> = [
        [p1, /^Select Pit Rookie, .*playable$/],
        [p1, "Confirm play"],
        [p1, "End Turn"],
        [p2, "End Turn"],
        [p1, /^Select Pit Rookie, .*playable$/],
        [p1, "Confirm play"],
        [p1, "Resolve"],
        [p2, "Resolve"],
        [p1, /^Move Pit Rookie, .*3 Might, ready/],
        [p1, "Move here: Amateur Recital"],
        [p1, "Pass Focus"],
        [p2, "Pass Focus"],
        [p1, "Resolve"],
        [p2, "Resolve"],
        [p1, "End Turn"],
        [p2, /^Select Vanguard Sergeant, .*playable$/],
        [p2, "Confirm play"],
        [p2, "End Turn"],
        [p1, "No"],
        [p1, "End Turn"],
        [p2, /^Move Vanguard Sergeant, .*ready/],
        [p2, "Move here: Amateur Recital"],
        [p2, "Pass Focus"],
        [p1, "Pass Focus"],
      ];
      for (const [page, name] of acts) await click(page, name);

      // Sergeant (4 Might) contra o Pit Rookie com buff (3 Might): o dano de combate o mataria.
      const question = p1.getByRole("group", { name: "Yes or no" });
      const lead = question.getByText(QUESTION);
      await expect(lead).toBeVisible();
      // #1400/#1414: o painel mostra o texto da carta que substitui, com a errata do catálogo.
      const source = p1.getByTestId("decision-source");
      await expect(source).toContainText("Sett - The Boss");
      await expect(source).toContainText(/buffed unit/);
      await expect(question.getByRole("button", { name: "Yes" })).toBeEnabled();
      // #1414: a frase cabe sem corte e os dois botões ficam na tela.
      const overflow = await lead.evaluate((element) => ({
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
        scrollHeight: element.scrollHeight,
        clientHeight: element.clientHeight,
      }));
      expect(overflow).toEqual({
        scrollWidth: overflow.clientWidth,
        clientWidth: overflow.clientWidth,
        scrollHeight: overflow.clientHeight,
        clientHeight: overflow.clientHeight,
      });
      for (const name of ["Yes", "No"] as const) {
        const box = await question.getByRole("button", { name, exact: true }).boundingBox();
        expect(box).not.toBeNull();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.y).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width + 0.5);
        expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height + 0.5);
      }
      // #1414: a unidade da pergunta fica destacada na mesa.
      const marked = p1.locator("[data-highlighted][data-card-id]");
      await expect(marked).toHaveCount(1);
      await expect(marked).toHaveAttribute("aria-label", /Pit Rookie/);
      // O oponente não recebe a pergunta, o nome nem o pagamento.
      await expect(p2.getByText(QUESTION)).toHaveCount(0);
      await expect(p2.getByTestId("decision-source")).toHaveCount(0);
      await expect(p2.getByTestId("decision")).toHaveCount(0);
      // A área do próprio jogador é a de baixo, a última.
      const runes = p1.getByRole("heading", { name: /^Runes ·/, includeHidden: true }).last();
      const before = await runeCount(runes);
      await p1.screenshot({ path: testInfo.outputPath(`sett-question-${viewport.width}.png`) });

      await click(p1, "Yes");
      // Pagou reciclando uma runa; o Sergeant conquista e a unidade volta à Base sem o buff.
      await expect(p1.getByRole("button", { name: LEGEND_EXHAUSTED })).toBeVisible();
      await expect(p1.getByRole("button", { name: SAVED })).toHaveCount(1);
      await expect(p1.getByRole("button", { name: /^View Pit Rookie, unit/ })).toHaveCount(2);
      await expect(p1.getByRole("button", { name: /Pit Rookie, .*buffed/ })).toHaveCount(0);
      await expect.poll(() => runeCount(runes)).toBe(before - 1);
      await p1.screenshot({ path: testInfo.outputPath(`sett-after-${viewport.width}.png`) });
    } finally {
      await a.close();
      await b.close();
    }
  });
}
