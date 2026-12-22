/**
 * E2E #1173: o deck picker do lobby online em paisagem 844x390.
 *
 * Dois contextos reais (A cria a sala com seed 7, B entra pelo link), sem
 * estado injetado: abre Change, mede cada opção (altura e largura úteis),
 * confere Use deck / Cancel dentro da viewport sem scroll, sem overflow
 * horizontal e escolhe starter (e deck salvo quando há Postgres, como no CI).
 * Cobre também 360x740, 390x844 e 1440x900 para não regredir o layout.
 */

import postgres from "postgres";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { validateDeck, type DeckList } from "@/lib/sim/cards";
import { AUTH_STATE_PATH, E2E_PLAYER_ID } from "../support/auth-state";
import { OVERLAY_THEMES, setOverlayTheme } from "../support/overlay-matrix";
import {
  newAuthedContext,
  openPrivateRoom,
  startOnlineFixture,
  type OnlineFixture,
} from "./fixture";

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

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly right: number;
  readonly bottom: number;
  readonly inViewport: boolean;
  readonly hit: boolean;
}

interface OptionBox extends Box {
  readonly testId: string;
  readonly checked: boolean;
}

interface PickerMetrics {
  readonly viewport: { readonly width: number; readonly height: number };
  readonly scrollWidth: number;
  readonly scrollHeight: number;
  readonly scrollX: number;
  readonly scrollY: number;
  readonly picker: Box | null;
  readonly listColumns: string;
  readonly options: readonly OptionBox[];
  readonly use: Box | null;
  readonly cancel: Box | null;
}

async function measurePicker(page: Page): Promise<PickerMetrics> {
  return page.evaluate(() => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const box = (el: Element | null) => {
      if (el === null) return null;
      const b = el.getBoundingClientRect();
      const cx = Math.max(0, Math.min(viewport.width - 1, b.x + b.width / 2));
      const cy = Math.max(0, Math.min(viewport.height - 1, b.y + b.height / 2));
      const hit = document.elementFromPoint(cx, cy);
      return {
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height,
        right: b.right,
        bottom: b.bottom,
        inViewport:
          b.x >= -1 &&
          b.y >= -1 &&
          b.right <= viewport.width + 1 &&
          b.bottom <= viewport.height + 1,
        hit: hit !== null && (hit === el || el.contains(hit)),
      };
    };
    const picker = document.querySelector<HTMLElement>('[data-testid="deck-picker"]');
    const list = document.querySelector<HTMLElement>('[role="radiogroup"]');
    const options = [
      ...document.querySelectorAll<HTMLElement>('[data-testid^="deck-option-"]'),
    ].map((el) => ({
      ...box(el)!,
      testId: el.getAttribute("data-testid") ?? "",
      checked: el.getAttribute("aria-checked") === "true",
    }));
    const doc = document.documentElement;
    return {
      viewport,
      scrollWidth: doc.scrollWidth,
      scrollHeight: doc.scrollHeight,
      scrollX: window.scrollX,
      scrollY: window.scrollY,
      picker: box(picker),
      listColumns: list === null ? "" : getComputedStyle(list).gridTemplateColumns,
      options,
      use: box(document.querySelector('[data-testid="deck-use"]')),
      cancel: box(document.querySelector('[data-testid="deck-cancel"]')),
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
      await openPrivateRoom(pageA);
      await pageA.getByTestId("online-create-name").fill("Ana");
      await pageA.getByTestId("online-create").click();
      await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
      const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
      await pageB.goto(`/online/room/${code}`);
      await expect(pageB.getByTestId("online-lobby")).toBeVisible();
      await expect(pageA.getByTestId("online-lobby")).toBeVisible();
      await expect(pageA.getByTestId("online-seat-p2")).toContainText("Player 2");
      await pageA.evaluate(() => window.scrollTo(0, 0));

      const change = pageA.getByTestId("deck-change");
      await expect(change).toBeInViewport();
      await change.click();
      await expect(pageA.getByTestId("deck-picker")).toBeVisible();
      await expect(pageA.getByTestId("deck-option-starter-annie")).toBeVisible();

      const strict = shape.width === 844 && shape.height === 390;
      for (const theme of OVERLAY_THEMES) {
        await setOverlayTheme(pageA, theme);
        const metrics = await measurePicker(pageA);
        const at = `${shape.name} ${theme}`;
        await testInfo.attach(`${shape.name}-${theme}-picker-metrics`, {
          body: JSON.stringify(metrics, null, 2),
          contentType: "application/json",
        });
        await testInfo.attach(`${shape.name}-${theme}-picker`, {
          body: await pageA.screenshot(),
          contentType: "image/png",
        });

        expect(metrics.viewport.width, `${at}: viewport width`).toBe(shape.width);
        expect(metrics.scrollWidth, `${at}: horizontal overflow`).toBeLessThanOrEqual(
          metrics.viewport.width,
        );
        expect(metrics.scrollY, `${at}: opening the picker does not scroll`).toBe(0);
        expect(metrics.options.length, `${at}: options listed`).toBeGreaterThanOrEqual(2);
        for (const option of metrics.options) {
          expect(option.height, `${at}: ${option.testId} height`).toBeGreaterThanOrEqual(44);
          expect(option.width, `${at}: ${option.testId} width`).toBeGreaterThanOrEqual(200);
          if (strict) {
            expect(option.height, `${at}: ${option.testId} height`).toBeLessThanOrEqual(90);
            expect(option.width, `${at}: ${option.testId} width`).toBeGreaterThanOrEqual(220);
            expect(option.inViewport, `${at}: ${option.testId} in viewport`).toBe(true);
          }
        }
        for (const [label, action] of [
          ["deck-use", metrics.use],
          ["deck-cancel", metrics.cancel],
        ] as const) {
          expect(action, `${at}: ${label} present`).not.toBeNull();
          if (strict) {
            expect(action!.inViewport, `${at}: ${label} in viewport`).toBe(true);
            expect(action!.hit, `${at}: ${label} clickable`).toBe(true);
          }
          expect(action!.height, `${at}: ${label} touch height`).toBeGreaterThanOrEqual(44);
        }
      }
      await setOverlayTheme(pageA, "dark");

      // Starter: select and use without scrolling.
      await pageA.getByTestId("deck-option-starter-garen").click();
      await expect(pageA.getByTestId("deck-option-starter-garen")).toHaveAttribute(
        "aria-checked",
        "true",
      );
      await pageA.getByTestId("deck-use").click();
      await expect(pageA.getByTestId("deck-picker")).toHaveCount(0);
      await expect(pageA.getByTestId("selected-deck-name")).toHaveText("Garen – Might of Demacia");

      // Saved deck (when Postgres is available, as in CI): also selectable and usable.
      if (databaseUrl() !== null) {
        await pageA.evaluate(() => window.scrollTo(0, 0));
        await change.click();
        await expect(pageA.getByTestId("deck-picker")).toBeVisible();
        const saved = pageA.getByTestId(`deck-option-saved-${SAVED_DECK_ID}`);
        await expect(saved).toBeVisible();
        for (const theme of OVERLAY_THEMES) {
          await setOverlayTheme(pageA, theme);
          const savedMetrics = await measurePicker(pageA);
          const at = `${shape.name} saved ${theme}`;
          const savedOption = savedMetrics.options.find(
            (option) => option.testId === `deck-option-saved-${SAVED_DECK_ID}`,
          );
          expect(savedOption, `${at}: saved deck measured`).toBeDefined();
          expect(savedOption!.height, `${at}: saved deck height`).toBeGreaterThanOrEqual(44);
          expect(savedOption!.width, `${at}: saved deck width`).toBeGreaterThanOrEqual(200);
          if (strict) {
            expect(savedOption!.height, `${at}: saved deck height`).toBeLessThanOrEqual(90);
            expect(savedOption!.width, `${at}: saved deck width`).toBeGreaterThanOrEqual(220);
            expect(savedOption!.inViewport, `${at}: saved deck in viewport`).toBe(true);
            const savedUse = await pageA.getByTestId("deck-use").boundingBox();
            expect(savedUse, `${at}: saved deck Use deck box`).not.toBeNull();
            expect(
              savedUse!.y + savedUse!.height,
              `${at}: saved deck Use in viewport`,
            ).toBeLessThanOrEqual(shape.height);
          }
          await testInfo.attach(`${shape.name}-saved-${theme}-picker-metrics`, {
            body: JSON.stringify(savedMetrics, null, 2),
            contentType: "application/json",
          });
        }
        await setOverlayTheme(pageA, "dark");
        await saved.click();
        await expect(saved).toHaveAttribute("aria-checked", "true");
        await pageA.getByTestId("deck-use").click();
        await expect(pageA.getByTestId("deck-picker")).toHaveCount(0);
        await expect(pageA.getByTestId("selected-deck-name")).toHaveText(SAVED_DECK_NAME);
      }
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });
}
