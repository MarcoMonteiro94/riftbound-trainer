/**
 * #1405: Zhonya's Hourglass em partida online real (seed 486, decks salvos, os dois lados
 * jogados pelo teste, nada injetado). Duas unidades de p1 morrem juntas no mesmo dano de
 * combate: a dona escolhe qual salvar, e a salva volta à Base curada e exausta.
 */

import postgres from "postgres";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { validateDeck, type DeckList } from "@/lib/sim/cards";
import { serveCardArt } from "../../../scripts/play/driver";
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

// Both viewports share the fixed saved decks: one worker, one after the other.
test.describe.configure({ mode: "serial" });

let fixture: OnlineFixture;

const P1_DECK_ID = "f1405000-0000-4000-8000-000000000001";
const P2_DECK_ID = "f1405000-0000-4000-8000-000000000002";
const three = (names: readonly string[]) => names.map((name) => ({ name, count: 3 }));
const P1_DECK: DeckList = {
  legend: "Leona - Radiant Dawn",
  champion: "Leona - Zealot",
  mainDeck: [
    { name: "Leona - Zealot", count: 1 },
    ...three([
      "Zhonya's Hourglass",
      "Lonely Poro",
      "Stalwart Poro",
      "Daring Poro",
      "Vanguard Sergeant",
      "Trusty Ramhound",
      "Wuju Apprentice",
      "Unsung Hero",
      "Honest Broker",
      "Entrenched Boar",
      "Faithful Manufactor",
      "Noxian Drummer",
      "Vanguard Attendant",
    ]),
  ],
  runes: [
    { name: "Calm Rune", count: 6 },
    { name: "Order Rune", count: 6 },
  ],
  battlefields: ["Trifarian War Camp", "Altar to Unity", "Grove of the God-Willow"],
};
const P2_DECK: DeckList = {
  legend: "Garen - Might of Demacia",
  champion: "Garen - Commander",
  mainDeck: [
    { name: "Garen - Rugged", count: 2 },
    { name: "Garen - Commander", count: 1 },
    ...three([
      "Daring Poro",
      "Crackshot Corsair",
      "First Mate",
      "Faithful Manufactor",
      "Noxian Drummer",
      "Vanguard Sergeant",
      "Petty Officer",
      "Vanguard Attendant",
      "Confront",
      "Back to Back",
      "Recruit the Vanguard",
    ]),
    { name: "Dune Drake", count: 2 },
    { name: "Decisive Strike", count: 2 },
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
  const rows = [
    ...deck.mainDeck.map((entry) => ({ ...entry, slot: "main" })),
    ...deck.runes.map((entry) => ({ ...entry, slot: "rune" })),
    ...deck.battlefields.map((name) => ({ name, count: 1, slot: "battlefield" })),
  ];
  for (const row of rows) {
    await sql`
      insert into deck_cards (deck_id, card_name, slot, count)
      values (${id}, ${row.name}, ${row.slot}, ${row.count})
      on conflict do nothing`;
  }
}

const dbUrl = () => {
  const url = process.env.DATABASE_URL;
  return url === undefined || url === "" ? null : url;
};

async function withDb(run: (sql: postgres.Sql) => Promise<void>): Promise<void> {
  const url = dbUrl();
  if (url === null) return;
  const sql = postgres(url, { max: 1 });
  try {
    await run(sql);
  } finally {
    await sql.end();
  }
}

test.skip(dbUrl() === null, "needs DATABASE_URL for the fixed saved decks (CI online job)");

test.beforeAll(async () => {
  fixture = await startOnlineFixture();
  expect(validateDeck(P1_DECK)).toEqual([]);
  expect(validateDeck(P2_DECK)).toEqual([]);
  await withDb(async (sql) => {
    await seedDeck(sql, P1_DECK_ID, E2E_PLAYER_ID, "Leona Glass", P1_DECK);
    await seedDeck(sql, P2_DECK_ID, E2E_EXTRA_ACCOUNTS[0]!.id, "Garen Wall", P2_DECK);
  });
});

test.afterAll(async () => {
  await withDb(async (sql) => {
    await sql`delete from decks where id in (${P1_DECK_ID}, ${P2_DECK_ID})`;
  });
  await fixture?.stop();
});

test.use({ video: "on-first-retry", trace: "on-first-retry", screenshot: "only-on-failure" });

const VIEWPORTS = [
  { label: "desktop", viewport: { width: 1440, height: 900 }, mobile: false },
  { label: "phone", viewport: { width: 390, height: 844 }, mobile: true },
] as const;

async function context(
  browser: Browser,
  storageState: string,
  { viewport, mobile }: (typeof VIEWPORTS)[number],
): Promise<BrowserContext> {
  const created = await newAuthedContext(browser, {
    storageState,
    viewport,
    hasTouch: mobile,
    isMobile: mobile,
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

for (const target of VIEWPORTS) {
  test(`Zhonya's Hourglass saves the unit its owner picks and heals it (${target.label})`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(180_000);
    const a = await context(browser, AUTH_STATE_PATH, target);
    const b = await context(browser, AUTH_STATE_PATHS[1]!, target);
    const p1 = await a.newPage();
    const p2 = await b.newPage();
    const press = async (page: Page, name: string | RegExp) => {
      const button = page.getByRole("button", { name, exact: typeof name === "string" }).first();
      await expect(button).toBeEnabled({ timeout: 15_000 });
      if (target.mobile) await button.tap();
      else await button.click();
      await page.waitForTimeout(150);
    };
    const shot = async (page: Page, name: string) => {
      const path = testInfo.outputPath(`${name}-${target.label}.png`);
      await page.screenshot({ path });
      await testInfo.attach(name, { path, contentType: "image/png" });
    };
    try {
      await serveCardArt(p1);
      await serveCardArt(p2);
      await p1.goto("/online?seed=486");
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
        { page: p1, toss: "first", mobile: target.mobile },
        { page: p2, toss: "second", mobile: target.mobile },
      ]);

      await press(p1, /^Select Lonely Poro,.*playable/);
      await press(p1, "Confirm play");
      await press(p1, "End Turn");
      await press(p2, "End Turn");
      await press(p1, /^Select Stalwart Poro,.*playable/);
      await press(p1, "Confirm play");
      await press(p1, /^Select Zhonya's Hourglass,.*playable/);
      await press(p1, "Confirm play");
      await press(p1, "End Turn");
      await press(p2, /^Select Vanguard Sergeant,.*playable/);
      await press(p2, "Confirm play");
      await press(p2, "End Turn");
      await press(p1, "End Turn");
      await press(p2, /^Move Vanguard Sergeant,/);
      await press(p2, /^Move here: Altar to Unity/);
      await press(p2, "Pass Focus");
      await press(p1, "Pass Focus");
      await press(p2, "End Turn");
      await press(p1, /^Move Lonely Poro,/);
      await press(p1, /^Move Stalwart Poro,/);
      await press(p1, /^Move here: Altar to Unity/);
      await shot(p1, "before-combat");
      await press(p1, "Pass Focus");
      await press(p2, "Pass Focus");

      // The errata: two friendly units die together and the owner picks the one saved.
      const decision = p1.getByTestId("decision");
      await expect(decision).toContainText(/save 1/i);
      await shot(p1, "save-choice");
      // The phone sheet keeps the options behind "List".
      if (target.mobile) await decision.getByRole("button", { name: "List" }).tap();
      await decision.getByRole("button", { name: /^Stalwart Poro/ }).click();
      await decision.getByRole("button", { name: /^Confirm/ }).click();

      const base = p1.getByRole("region", { name: "Your Base" });
      const saved = base.getByRole("button", { name: /Stalwart Poro/ });
      await expect(saved).toBeVisible();
      await expect(saved).toHaveAccessibleName(/exhausted/);
      await expect(saved).not.toHaveAccessibleName(/damage/);
      await expect(base.getByRole("button", { name: /Lonely Poro|Zhonya/ })).toHaveCount(0);
      await shot(p1, "after-saved");
      testInfo.annotations.push({
        type: "observed",
        description: (await saved.getAttribute("aria-label")) ?? "",
      });
    } finally {
      await a.close();
      await b.close();
    }
  });
}
