/**
 * E2E #1263: no lobby online no celular (360x740 e 844x390), um deck salvo com
 * nome de 80 caracteres aparece truncado em duas linhas com reticências (não
 * cortado sem aviso), dentro do viewport e sem overflow horizontal do documento.
 */

import postgres from "postgres";
import { expect, test, type Browser } from "@playwright/test";
import { validateDeck, type DeckList } from "@/lib/sim/cards";
import { AUTH_STATE_PATH, E2E_PLAYER_ID } from "../support/auth-state";
import { newAuthedContext, openPrivateRoom, selectLobbyDeck, startOnlineFixture } from "./fixture";

const SAVED_DECK_ID = "60316031-6031-4031-8031-126300000002";
const DECK_NAME = "Mobile long saved deck name 1263 ".padEnd(80, "x");
const SAVED_DECK_LIST: DeckList = {
  legend: "Irelia - Blade Dancer",
  champion: "Irelia - Fervent",
  mainDeck: [
    { name: "Irelia - Fervent", count: 1 },
    { name: "Clockwork Keeper", count: 3 },
    { name: "Scryer's Bloom", count: 3 },
    { name: "Tideturner", count: 3 },
    { name: "Discipline", count: 3 },
    { name: "Defiant Dance", count: 3 },
    { name: "Back Off", count: 3 },
    { name: "Hunker Down", count: 3 },
    { name: "Meditation", count: 3 },
    { name: "Boots of Swiftness", count: 3 },
    { name: "Find Your Center", count: 3 },
    { name: "Guardian Angel", count: 3 },
    { name: "Star-Crossed", count: 3 },
    { name: "The Good Stuff", count: 3 },
  ],
  runes: [{ name: "Calm Rune", count: 12 }],
  battlefields: ["Void Gate", "Sunken Temple", "Ruined Monastery"],
};

const databaseUrl = (): string | null => {
  const url = process.env.DATABASE_URL?.trim();
  return url === undefined || url === "" ? null : url;
};

async function seedDeck(): Promise<void> {
  const url = databaseUrl();
  if (url === null) return;
  const sql = postgres(url, { max: 1 });
  try {
    await sql`delete from decks where id = ${SAVED_DECK_ID}`;
    await sql`
      insert into decks (id, owner_id, name, legend, champion, format, is_legal)
      values (${SAVED_DECK_ID}, ${E2E_PLAYER_ID}, ${DECK_NAME}, ${SAVED_DECK_LIST.legend}, ${SAVED_DECK_LIST.champion}, 'standard', true)`;
    const rows: { name: string; slot: string; count: number }[] = [];
    const add = (slot: string, name: string, count: number) => {
      const found = rows.find((row) => row.slot === slot && row.name === name);
      if (found) found.count += count;
      else rows.push({ name, slot, count });
    };
    for (const entry of SAVED_DECK_LIST.mainDeck) add("main", entry.name, entry.count);
    for (const entry of SAVED_DECK_LIST.runes) add("rune", entry.name, entry.count);
    for (const name of SAVED_DECK_LIST.battlefields) add("battlefield", name, 1);
    for (const row of rows) {
      await sql`
        insert into deck_cards (deck_id, card_name, slot, count)
        values (${SAVED_DECK_ID}, ${row.name}, ${row.slot}, ${row.count})`;
    }
  } finally {
    await sql.end();
  }
}

async function removeDeck(): Promise<void> {
  const url = databaseUrl();
  if (url === null) return;
  const sql = postgres(url, { max: 1 });
  try {
    await sql`delete from decks where id = ${SAVED_DECK_ID}`;
  } finally {
    await sql.end();
  }
}

test.skip(databaseUrl() === null, "Long saved deck test needs DATABASE_URL (local/CI Postgres).");

// Serializa os testes: o beforeAll semeia o mesmo deck no Postgres (#1226).
test.describe.configure({ mode: "serial" });
let fixture: Awaited<ReturnType<typeof startOnlineFixture>>;

test.beforeAll(async () => {
  expect(DECK_NAME).toHaveLength(80);
  expect(validateDeck(SAVED_DECK_LIST)).toEqual([]);
  fixture = await startOnlineFixture();
  await seedDeck();
});

test.afterAll(async () => {
  await removeDeck();
  await fixture?.stop();
});

test.use({ video: "on-first-retry", trace: "on-first-retry", screenshot: "only-on-failure" });

const SHAPES = [
  { name: "360x740", width: 360, height: 740 },
  { name: "844x390", width: 844, height: 390 },
] as const;

for (const shape of SHAPES) {
  test(`80-char saved deck name shows an ellipsis in the lobby at ${shape.name} (#1263)`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(120_000);
    const context = await newAuthedContext(browser as Browser, {
      storageState: AUTH_STATE_PATH,
      viewport: { width: shape.width, height: shape.height },
      isMobile: true,
      hasTouch: true,
    });
    await context.addInitScript((wsUrl: string) => {
      (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
        wsUrl;
    }, fixture.wsUrl);
    const page = await context.newPage();
    try {
      await page.goto("/online?seed=7");
      await openPrivateRoom(page);
      await page.getByTestId("online-create-name").fill("Ana");
      await page.getByTestId("online-create").click();
      await expect(page).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
      await expect(page.getByTestId("online-lobby")).toBeVisible();
      await selectLobbyDeck(page, `saved:${SAVED_DECK_ID}`);

      const deckName = page.getByTestId("selected-deck-name");
      await expect(deckName).toHaveText(DECK_NAME);
      const metrics = await page.evaluate(() => {
        const element = document.querySelector<HTMLElement>('[data-testid="selected-deck-name"]');
        if (element === null) throw new Error("selected-deck-name missing");
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return {
          text: element.textContent?.trim() ?? "",
          title: element.getAttribute("title"),
          display: style.display,
          lineClamp:
            style.getPropertyValue("-webkit-line-clamp") || style.getPropertyValue("line-clamp"),
          overflow: style.overflow,
          textOverflow: style.textOverflow,
          scrollHeight: element.scrollHeight,
          clientHeight: element.clientHeight,
          rect: {
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
            right: rect.right,
            bottom: rect.bottom,
          },
          viewport: { width: window.innerWidth, height: window.innerHeight },
          docScrollWidth: document.documentElement.scrollWidth,
        };
      });
      const at = shape.name;
      await testInfo.attach(`${shape.name}-deck-name-metrics`, {
        body: JSON.stringify(metrics, null, 2),
        contentType: "application/json",
      });
      await testInfo.attach(`${shape.name}-lobby`, {
        body: await page.screenshot(),
        contentType: "image/png",
      });

      expect(metrics.text, `${at}: full name in the DOM`).toBe(DECK_NAME);
      expect(metrics.title, `${at}: full name on hover/title`).toBe(DECK_NAME);
      expect(Number(metrics.lineClamp), `${at}: two-line clamp`).toBe(2);
      expect(metrics.overflow, `${at}: clipped inside the clamp`).toBe("hidden");
      expect(metrics.textOverflow, `${at}: ellipsis when clipped`).toBe("ellipsis");
      expect(metrics.scrollHeight, `${at}: the long name is actually truncated`).toBeGreaterThan(
        metrics.clientHeight,
      );
      expect(metrics.rect.x, `${at}: name starts inside the viewport`).toBeGreaterThanOrEqual(0);
      expect(metrics.rect.right, `${at}: name ends inside the viewport`).toBeLessThanOrEqual(
        metrics.viewport.width + 0.5,
      );
      expect(metrics.rect.y, `${at}: name top is visible`).toBeGreaterThanOrEqual(0);
      expect(metrics.rect.bottom, `${at}: name bottom is visible`).toBeLessThanOrEqual(
        metrics.viewport.height + 0.5,
      );
      expect(metrics.docScrollWidth, `${at}: no horizontal document overflow`).toBeLessThanOrEqual(
        metrics.viewport.width,
      );
    } finally {
      await context.close();
    }
  });
}
