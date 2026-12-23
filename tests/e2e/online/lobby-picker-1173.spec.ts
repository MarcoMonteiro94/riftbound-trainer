/**
 * E2E #1173: a troca de deck na sala em paisagem 844x390. A sala é a mesa do
 * Play (#1303), então a janela é a mesma do `/play`.
 *
 * Dois contextos reais (A cria a sala com seed 7, B entra pelo link), sem
 * estado injetado: abre Change deck, mede cada opção e o fechar, confere que não
 * há overflow horizontal e escolhe starter (e deck salvo quando há Postgres,
 * como no CI). Cobre também 360x740, 390x844 e 1440x900.
 */

import postgres from "postgres";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { validateDeck, type DeckList } from "@/lib/sim/cards";
import { AUTH_STATE_PATH, E2E_PLAYER_ID } from "../support/auth-state";
import { OVERLAY_THEMES, setOverlayTheme } from "../support/overlay-matrix";
import { newAuthedContext, startOnlineFixture, type OnlineFixture, createRoom } from "./fixture";

// Serializa os testes do arquivo: o beforeAll semeia o mesmo deck/estado no Postgres (#1226).
test.describe.configure({ mode: "serial" });
let fixture: OnlineFixture;

const SAVED_DECK_ID = "60316031-6031-4031-8031-117300000001";
const SAVED_DECK_NAME = "Lobby picker Irelia";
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
      values (${SAVED_DECK_ID}, ${E2E_PLAYER_ID}, ${SAVED_DECK_NAME}, ${SAVED_DECK_LIST.legend}, ${SAVED_DECK_LIST.champion}, 'standard', true)`;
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

test.beforeAll(async () => {
  expect(validateDeck(SAVED_DECK_LIST)).toEqual([]);
  fixture = await startOnlineFixture();
  await seedDeck();
});

test.afterAll(async () => {
  await removeDeck();
  await fixture?.stop();
});

test.use({ video: "on-first-retry", trace: "on-first-retry", screenshot: "only-on-failure" });

interface Shape {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly mobile: boolean;
}

const SHAPES: readonly Shape[] = [
  { name: "landscape-844x390", width: 844, height: 390, mobile: true },
  { name: "landscape-844x390-plain", width: 844, height: 390, mobile: false },
  { name: "mobile-390x844", width: 390, height: 844, mobile: true },
  { name: "mobile-360x740", width: 360, height: 740, mobile: true },
  { name: "desktop-1440x900", width: 1440, height: 900, mobile: false },
];

async function openContext(
  browser: Browser,
  shape: Shape,
  first: boolean,
): Promise<BrowserContext> {
  const storageState = first ? AUTH_STATE_PATH : undefined;
  const context = await newAuthedContext(browser, {
    ...(storageState === undefined ? {} : { storageState }),
    viewport: { width: shape.width, height: shape.height },
    isMobile: shape.mobile,
    hasTouch: shape.mobile,
  });
  await context.addInitScript((wsUrl: string) => {
    (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
      wsUrl;
  }, fixture.wsUrl);
  return context;
}

async function measurePicker(page: Page) {
  return page.evaluate(() => {
    const picker = document.querySelector<HTMLElement>('[data-testid="deck-window"]')!;
    const measure = (el: Element) => {
      el.scrollIntoView({ block: "nearest" });
      const b = el.getBoundingClientRect();
      const hit = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
      return {
        testId: el.getAttribute("data-testid") ?? "",
        width: b.width,
        height: b.height,
        reachable:
          b.x >= -1 &&
          b.y >= -1 &&
          b.right <= window.innerWidth + 1 &&
          b.bottom <= window.innerHeight + 1 &&
          hit !== null &&
          (hit === el || el.contains(hit)),
      };
    };
    return {
      scrollWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
      scrollY: window.scrollY,
      options: [...picker.querySelectorAll('[data-testid^="deck-tile-"]')].map(measure),
      close: measure(picker.querySelector('button[aria-label="Close"]')!),
    };
  });
}

for (const shape of SHAPES) {
  test(`lobby deck picker fits and works at ${shape.name} (#1173)`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(120_000);
    const contextA = await openContext(browser, shape, true);
    const contextB = await openContext(browser, shape, false);
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    try {
      await pageA.goto("/online?seed=7");
      await createRoom(pageA, { name: "Ana" });
      await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
      const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
      await pageB.goto(`/online/room/${code}`);
      await expect(pageB.getByTestId("online-lobby")).toBeVisible();
      await expect(pageA.getByTestId("online-lobby")).toBeVisible();
      await expect(pageA.getByTestId("online-seat-p2")).toHaveAttribute("data-connected", "true");
      await pageA.evaluate(() => window.scrollTo(0, 0));

      const change = pageA.getByTestId("deck-change");
      await expect(change).toBeInViewport();
      await change.click();
      const picker = pageA.getByTestId("deck-window");
      await expect(picker).toBeVisible();
      await expect(pageA.getByTestId("deck-tile-annie")).toBeVisible();

      for (const theme of OVERLAY_THEMES) {
        await setOverlayTheme(pageA, theme);
        const metrics = await measurePicker(pageA);
        const at = `${shape.name} ${theme}`;
        await testInfo.attach(`${shape.name}-${theme}-picker`, {
          body: await pageA.screenshot(),
          contentType: "image/png",
        });
        expect(metrics.viewportWidth, `${at}: viewport width`).toBe(shape.width);
        expect(metrics.scrollWidth, `${at}: horizontal overflow`).toBeLessThanOrEqual(shape.width);
        expect(metrics.scrollY, `${at}: opening the picker does not scroll`).toBe(0);
        expect(metrics.options.length, `${at}: options listed`).toBeGreaterThanOrEqual(2);
        for (const option of metrics.options) {
          expect(option.height, `${at}: ${option.testId} height`).toBeGreaterThanOrEqual(44);
          expect(option.width, `${at}: ${option.testId} width`).toBeGreaterThanOrEqual(44);
          expect(option.reachable, `${at}: ${option.testId} reachable`).toBe(true);
        }
        expect(metrics.close.height, `${at}: close height`).toBeGreaterThanOrEqual(43.5);
        expect(metrics.close.reachable, `${at}: close reachable`).toBe(true);
      }
      await setOverlayTheme(pageA, "dark");

      // Starter: picking it applies it and closes the window.
      await pageA.getByTestId("deck-tile-garen").click();
      await expect(picker).toHaveCount(0);
      await expect(pageA.getByTestId("selected-deck-name")).toHaveText("Garen, Might of Demacia");

      // Saved deck (when Postgres is available, as in CI): also selectable and usable.
      if (databaseUrl() !== null) {
        await change.click();
        await pageA.getByTestId(`deck-tile-${SAVED_DECK_ID}`).click();
        await expect(picker).toHaveCount(0);
        await expect(pageA.getByTestId("selected-deck-name")).toHaveText(SAVED_DECK_NAME);
      }
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });
}
