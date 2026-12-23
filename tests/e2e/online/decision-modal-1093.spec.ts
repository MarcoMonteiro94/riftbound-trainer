/**
 * E2E online do #1093: o modal de decisão do online cabe no viewport em
 * desktop/landscape, com header fixo, corpo com scroll interno e footer sticky
 * (Confirm/controles 100% visíveis, dentro do modal, >=44px e clicáveis).
 *
 * - Annie × Garen (seed 7): Traveling Merchant da mão -> Annie pede até 2 runas
 *   (chooseObjects no board) em 1600x800, 1440x900, 1366x768, 1280x720,
 *   1024x600 e paisagem 844x390 e 740x360, dark/light; Confirm aplica a decisão.
 * - Deck salvo fixo (seed 4187): First Mate no turno 4 abre orderItems com 5
 *   itens reais; mede o mesmo contrato, rola o corpo internamente em 844x390,
 *   reordena e confirma.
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
  newAuthedContext,
  startOnlineFixture,
  type OnlineFixture,
  selectLobbyDeck,
} from "./fixture";
import { passSetup } from "./setup";
import {
  AUTH_STATE_PATH,
  AUTH_STATE_PATHS,
  E2E_EXTRA_ACCOUNTS,
  E2E_PLAYER_ID,
} from "../support/auth-state";

// Serializa os testes do arquivo: o beforeAll semeia o mesmo deck/estado no Postgres (#1226).
test.describe.configure({ mode: "serial" });
let fixture: OnlineFixture;

const SAVED_DECK_ID = "60316031-6031-4031-8031-609300010001";
const SAVED_DECK_ID_P2 = "60316031-6031-4031-8031-609300010002";
const P2_OWNER_ID = E2E_EXTRA_ACCOUNTS[0]!.id;
const ORDER_DECK_LIST: DeckList = {
  legend: "Garen - Might of Demacia",
  champion: "Garen - Commander",
  mainDeck: [
    { name: "Blood Rose", count: 3 },
    { name: "Cithria of Cloudfield", count: 3 },
    { name: "Reluctant Leader", count: 3 },
    { name: "Determined Sentry", count: 3 },
    { name: "Daring Poro", count: 3 },
    { name: "First Mate", count: 3 },
    { name: "Faithful Manufactor", count: 3 },
    { name: "Noxian Drummer", count: 3 },
    { name: "Vanguard Sergeant", count: 3 },
    { name: "Dune Drake", count: 3 },
    { name: "Petty Officer", count: 3 },
    { name: "Confront", count: 3 },
    { name: "Back to Back", count: 3 },
  ],
  runes: [
    { name: "Body Rune", count: 6 },
    { name: "Order Rune", count: 6 },
  ],
  battlefields: ["Bandle Scouts' Academy", "Altar to Unity", "Navori Fighting Pit"],
};

test.beforeAll(async () => {
  fixture = await startOnlineFixture({
    env: { ONLINE_ACTION_TIMEOUT_MS: "600000", ONLINE_DISCONNECT_GRACE_MS: "30000" },
  });
  expect(validateDeck(ORDER_DECK_LIST)).toEqual([]);
  const url = process.env.DATABASE_URL;
  if (url !== undefined && url !== "") {
    const sql = postgres(url, { max: 1 });
    try {
      await seedDeck(sql, SAVED_DECK_ID, E2E_PLAYER_ID, "Modal order triggers Ana");
      await seedDeck(sql, SAVED_DECK_ID_P2, P2_OWNER_ID, "Modal order triggers P2");
    } finally {
      await sql.end();
    }
  }
});

test.afterAll(async () => {
  const url = process.env.DATABASE_URL;
  if (url !== undefined && url !== "") {
    const sql = postgres(url, { max: 1 });
    try {
      await sql`delete from decks where id = ${SAVED_DECK_ID}`;
      await sql`delete from decks where id = ${SAVED_DECK_ID_P2}`;
    } finally {
      await sql.end();
    }
  }
  await fixture?.stop();
});

async function seedDeck(
  sql: postgres.Sql,
  id: string,
  ownerId: string,
  name: string,
): Promise<void> {
  await sql`delete from decks where id = ${id}`;
  await sql`
    insert into decks (id, owner_id, name, legend, champion, format, is_legal)
    values (${id}, ${ownerId}, ${name}, ${ORDER_DECK_LIST.legend}, ${ORDER_DECK_LIST.champion}, 'standard', true)`;
  const rows: { name: string; slot: string; count: number }[] = [];
  const add = (slot: string, name: string, count: number) => {
    const found = rows.find((row) => row.slot === slot && row.name === name);
    if (found) found.count += count;
    else rows.push({ name, slot, count });
  };
  for (const entry of ORDER_DECK_LIST.mainDeck) add("main", entry.name, entry.count);
  for (const entry of ORDER_DECK_LIST.runes) add("rune", entry.name, entry.count);
  for (const name of ORDER_DECK_LIST.battlefields) add("battlefield", name, 1);
  for (const row of rows) {
    await sql`
      insert into deck_cards (deck_id, card_name, slot, count)
      values (${id}, ${row.name}, ${row.slot}, ${row.count})`;
  }
}

const VIEWPORTS = [
  { name: "1600x800", width: 1600, height: 800 },
  { name: "1440x900", width: 1440, height: 900 },
  { name: "1366x768", width: 1366, height: 768 },
  { name: "1280x720", width: 1280, height: 720 },
  { name: "1024x600", width: 1024, height: 600 },
  { name: "844x390", width: 844, height: 390 },
] as const;

// #1309: the Annie rune decision also proves the 740x360 landscape phone; the
// orderItems decision keeps the list above so its saved-deck run stays shorter.
const RUNE_VIEWPORTS = [...VIEWPORTS, { name: "740x360", width: 740, height: 360 }] as const;

const THEMES = ["dark", "light"] as const;

const visible = (locator: Locator) => locator.isVisible().catch(() => false);
const enabled = async (locator: Locator) =>
  (await visible(locator)) && (await locator.isEnabled().catch(() => false));

const matchSeq = async (page: Page): Promise<number> =>
  Number(await page.getByTestId("match-table").getAttribute("data-seq"));

const clickAndWaitState = async (page: Page, target: Locator): Promise<void> => {
  const before = await matchSeq(page);
  await target.click();
  await expect.poll(() => matchSeq(page)).toBeGreaterThan(before);
};

async function setTheme(page: Page, theme: (typeof THEMES)[number]): Promise<void> {
  await page.evaluate((next) => document.documentElement.setAttribute("data-theme", next), theme);
  await page.waitForTimeout(40);
}

async function newContext(browser: Browser, storageState?: string): Promise<BrowserContext> {
  const context = await newAuthedContext(browser, {
    viewport: { width: 1600, height: 800 },
    ...(storageState === undefined ? {} : { storageState }),
  });
  await context.addInitScript((wsUrl) => {
    (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
      wsUrl;
  }, fixture.wsUrl);
  return context;
}

async function createRoom(page: Page, seed: number): Promise<string> {
  await page.goto(`/online?seed=${seed}`);
  await page.getByTestId("open-private").click();
  await page.getByTestId("online-create-name").fill("Ana");
  await page.getByTestId("online-create").click();
  await expect(page).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
  await expect(page.getByTestId("online-lobby")).toBeVisible();
  return ((await page.getByTestId("online-room-code").textContent()) ?? "").trim();
}

async function startRoom(
  browser: Browser,
  seed: number,
  decks: readonly [string, string],
  states: readonly [string | undefined, string | undefined] = [undefined, undefined],
): Promise<{ pageA: Page; pageB: Page; contexts: BrowserContext[] }> {
  const contextA = await newContext(browser, states[0]);
  const contextB = await newContext(browser, states[1]);
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  const code = await createRoom(pageA, seed);
  await pageB.goto(`/online/room/${code}`);
  await expect(pageB.getByTestId("online-lobby")).toBeVisible();
  await selectLobbyDeck(pageA, decks[0]);
  await selectLobbyDeck(pageB, decks[1]);
  await expect(pageA.getByTestId("online-ready")).toBeEnabled();
  await expect(pageB.getByTestId("online-ready")).toBeEnabled();
  await pageA.getByTestId("online-ready").click();
  await pageB.getByTestId("online-ready").click();
  await expect(pageA.getByTestId("match-table")).toBeVisible();
  await expect(pageB.getByTestId("match-table")).toBeVisible();
  await passSetup([{ page: pageA }, { page: pageB }], { steps: 120 });
  return { pageA, pageB, contexts: [contextA, contextB] };
}

const handCard = (page: Page, name: string) =>
  page
    .getByRole("list", { name: "Cards in your hand" })
    .getByRole("button", { name: new RegExp(`^Select ${name},`) })
    .first();

async function playCardFromHand(page: Page, name: string): Promise<void> {
  const card = handCard(page, name);
  await expect(card).toBeVisible();
  await expect(card).toBeEnabled();
  await card.click();
  const confirm = page.getByRole("button", { name: "Confirm play" });
  const autoPay = page.getByRole("button", { name: `Auto pay for ${name}` });
  await expect.poll(async () => (await enabled(confirm)) || (await enabled(autoPay))).toBe(true);
  const target = (await enabled(confirm)) ? confirm : autoPay;
  await clickAndWaitState(page, target);
}

/** Resolves small prompts/Chain passes on both seats until the table settles. */
async function settle(
  pageA: Page,
  pageB: Page,
  options: { readonly holdOrderAtLeast?: number } = {},
): Promise<number> {
  const sync = async (): Promise<void> => {
    await expect
      .poll(async () => {
        const [a, b] = await Promise.all([matchSeq(pageA), matchSeq(pageB)]);
        return a === b;
      })
      .toBe(true);
  };
  let quiet = 0;
  for (let step = 0; step < 80; step += 1) {
    await sync();
    if (options.holdOrderAtLeast !== undefined) {
      const items = pageA
        .getByTestId("decision")
        .getByRole("list", { name: "Items in order" })
        .getByRole("listitem");
      if (
        (await items.count()) >= options.holdOrderAtLeast &&
        (await visible(pageA.getByTestId("decision")))
      ) {
        const text =
          (await pageA
            .getByTestId("decision")
            .innerText()
            .catch(() => "")) ?? "";
        if (text.includes("Put the items in order.")) return items.count();
      }
    }
    let did = false;
    for (const page of [pageA, pageB]) {
      const decision = page.getByTestId("decision");
      if (await visible(decision)) {
        const text = (await decision.innerText().catch(() => "")) ?? "";
        if (text.includes("Put the items in order.")) {
          if (options.holdOrderAtLeast !== undefined) continue;
          const confirmOrder = decision.getByRole("button", { name: "Confirm order" });
          if (await enabled(confirmOrder)) {
            await clickAndWaitState(page, confirmOrder);
            did = true;
            break;
          }
        }
        // #1400: pergunta de pagamento responde "No"; pagar gastaria a runa da próxima carta.
        const names = /\bpay\b/i.test(text) ? (["No"] as const) : (["Yes", "No"] as const);
        for (const name of names) {
          const answer = decision.getByRole("button", { name, exact: true });
          if (await enabled(answer)) {
            await clickAndWaitState(page, answer);
            did = true;
            break;
          }
        }
        if (did) break;
        const confirm = decision.getByRole("button", { name: "Confirm", exact: true });
        if (await enabled(confirm)) {
          await clickAndWaitState(page, confirm);
          did = true;
          break;
        }
      }
      if (await visible(page.getByTestId("response-dialog"))) {
        const pass = page.getByTestId("response-pass");
        if (await enabled(pass)) {
          await clickAndWaitState(page, pass);
          did = true;
          break;
        }
      }
      const action = page.getByTestId("chain-action");
      if (await enabled(action)) {
        const label = (await action.textContent())?.trim();
        if (label === "Resolve" || label === "Pass" || label === "Pass Focus") {
          await clickAndWaitState(page, action);
          did = true;
          break;
        }
      }
    }
    // #1294: an action that just changed ignores clicks for a moment, so the table is not
    // settled while either seat's button is locked.
    const locked = await Promise.all(
      [pageA, pageB].map((page) =>
        page.locator('[data-testid="chain-action"][data-locked="true"]').count(),
      ),
    );
    if (did || locked.some((count) => count > 0)) {
      quiet = 0;
      if (!did) await pageA.waitForTimeout(40);
    } else {
      quiet += 1;
      if (quiet >= 4) return 0;
      await pageA.waitForTimeout(40);
    }
  }
  return 0;
}

async function endTurn(page: Page, other: Page): Promise<void> {
  const end = page.getByRole("button", { name: /^End Turn/ });
  await expect(end).toBeEnabled();
  await clickAndWaitState(page, end);
  await settle(page, other);
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly right: number;
  readonly bottom: number;
}

interface DecisionMetrics {
  readonly viewport: { readonly width: number; readonly height: number };
  readonly field: Box | null;
  readonly dialog: Box;
  readonly header: Box;
  readonly body: Box;
  readonly footer: Box | null;
  readonly actions: readonly (Box & {
    readonly name: string;
    readonly visible: boolean;
    readonly hit: boolean;
    readonly clipped: boolean;
    readonly inDialog: boolean;
    readonly inViewport: boolean;
    readonly inHeader: boolean;
    readonly inFooter: boolean;
  })[];
  readonly footerPosition: string;
  readonly bodyOverflowY: string;
  readonly bodyScroll: {
    readonly scrollHeight: number;
    readonly clientHeight: number;
    readonly scrollWidth: number;
    readonly clientWidth: number;
  };
  readonly dialogOverflow: {
    readonly scrollWidth: number;
    readonly clientWidth: number;
    readonly scrollHeight: number;
    readonly clientHeight: number;
  };
  readonly footerOverflow: { readonly scrollWidth: number; readonly clientWidth: number } | null;
  readonly document: {
    readonly scrollWidth: number;
    readonly scrollHeight: number;
    readonly bodyWidth: number;
    readonly bodyHeight: number;
    readonly innerWidth: number;
    readonly innerHeight: number;
    readonly scrollX: number;
    readonly scrollY: number;
  };
  readonly role: string | null;
  readonly ariaModal: string | null;
  readonly labelledBy: string | null;
  readonly kind: string | null;
  readonly targetBar: string | null;
  readonly passthrough: boolean;
  readonly mainInert: boolean;
  readonly mainAriaHidden: string | null;
  readonly fieldInert: boolean;
  readonly headingFocused: boolean;
  readonly headingText: string | null;
  readonly timerAria: string | null;
  readonly scrim: string;
  readonly text: string;
}

async function readDecision(page: Page): Promise<DecisionMetrics> {
  return page.evaluate(() => {
    const round = (value: number) => Math.round(value * 10) / 10;
    const box = (element: Element): Box => {
      const rect = element.getBoundingClientRect();
      return {
        x: round(rect.x),
        y: round(rect.y),
        width: round(rect.width),
        height: round(rect.height),
        right: round(rect.right),
        bottom: round(rect.bottom),
      };
    };
    const inside = (a: Box, b: Box, tolerance = 1) =>
      a.x >= b.x - tolerance &&
      a.y >= b.y - tolerance &&
      a.right <= b.right + tolerance &&
      a.bottom <= b.bottom + tolerance;
    const dialog = document.querySelector<HTMLElement>('[data-testid="decision"]')!;
    const layer = document.querySelector<HTMLElement>('[data-testid="decision-layer"]')!;
    const main = document.querySelector<HTMLElement>('[data-testid="match-table"]')!;
    const field = main.querySelector<HTMLElement>('[data-area="field"]');
    const header = dialog.querySelector<HTMLElement>(":scope > header")!;
    const body = dialog.children[1] as HTMLElement;
    const footer = dialog.querySelector<HTMLElement>('[data-testid="decision-footer"]');
    const dialogBox = box(dialog);
    const viewportBox: Box = {
      x: 0,
      y: 0,
      width: window.innerWidth,
      height: window.innerHeight,
      right: window.innerWidth,
      bottom: window.innerHeight,
    };
    const visible = (element: HTMLElement) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        style.opacity !== "0"
      );
    };
    const controls = [
      ...header.querySelectorAll<HTMLElement>("button, input, select, a[href]"),
      ...(footer?.querySelectorAll<HTMLElement>("button, input, select, a[href]") ?? []),
    ].filter(visible);
    const footerBox = footer !== null ? box(footer) : null;
    const headerBox = box(header);
    const actions = controls.map((element) => {
      const elementBox = box(element);
      const rect = element.getBoundingClientRect();
      const hit = document.elementFromPoint(
        Math.max(0, Math.min(window.innerWidth - 1, rect.x + rect.width / 2)),
        Math.max(0, Math.min(window.innerHeight - 1, rect.y + rect.height / 2)),
      );
      return {
        ...elementBox,
        name: (element.getAttribute("aria-label") ?? element.textContent ?? "")
          .replace(/\s+/g, " ")
          .trim(),
        visible: true,
        hit: hit !== null && (hit === element || element.contains(hit)),
        clipped:
          element.scrollWidth > element.clientWidth + 1 ||
          element.scrollHeight > element.clientHeight + 1,
        inDialog: inside(elementBox, dialogBox),
        inViewport: inside(elementBox, viewportBox),
        inHeader: inside(elementBox, headerBox),
        inFooter: footerBox !== null && inside(elementBox, footerBox),
      };
    });
    const active = document.activeElement;
    const heading = dialog.querySelector<HTMLElement>("h2");
    const timer = dialog.querySelector<HTMLElement>('[data-testid="decision-timer"]');
    return {
      viewport: { width: window.innerWidth, height: window.innerHeight },
      field: field !== null ? box(field) : null,
      dialog: dialogBox,
      header: box(header),
      body: box(body),
      footer: footerBox,
      actions,
      footerPosition: footer !== null ? getComputedStyle(footer).position : "none",
      bodyOverflowY: getComputedStyle(body).overflowY,
      bodyScroll: {
        scrollHeight: body.scrollHeight,
        clientHeight: body.clientHeight,
        scrollWidth: body.scrollWidth,
        clientWidth: body.clientWidth,
      },
      dialogOverflow: {
        scrollWidth: dialog.scrollWidth,
        clientWidth: dialog.clientWidth,
        scrollHeight: dialog.scrollHeight,
        clientHeight: dialog.clientHeight,
      },
      footerOverflow:
        footer !== null
          ? { scrollWidth: footer.scrollWidth, clientWidth: footer.clientWidth }
          : null,
      document: {
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
        bodyWidth: document.body.scrollWidth,
        bodyHeight: document.body.scrollHeight,
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        scrollX: window.scrollX,
        scrollY: window.scrollY,
      },
      role: dialog.getAttribute("role"),
      ariaModal: dialog.getAttribute("aria-modal"),
      labelledBy: dialog.getAttribute("aria-labelledby"),
      kind: dialog.dataset.decisionKind ?? null,
      targetBar: dialog.dataset.targetBar ?? null,
      passthrough: dialog.dataset.passthrough === "true",
      mainInert: main.hasAttribute("inert"),
      mainAriaHidden: main.getAttribute("aria-hidden"),
      fieldInert: field !== null && field.closest("[inert]") !== null,
      headingFocused: active === heading,
      headingText: heading?.textContent ?? null,
      timerAria: timer?.getAttribute("aria-label") ?? null,
      scrim: getComputedStyle(layer).backgroundColor,
      text: (dialog.innerText ?? "").replace(/\s+/g, " ").trim(),
    };
  });
}

function inside(box: Box, outer: Box, tolerance = 1): boolean {
  return (
    box.x >= outer.x - tolerance &&
    box.y >= outer.y - tolerance &&
    box.right <= outer.right + tolerance &&
    box.bottom <= outer.bottom + tolerance
  );
}

/** Scrolls the body to the end and proves the header/footer stay put and the page does not move. */
async function expectInternalScrollPinsFooter(page: Page, label: string): Promise<void> {
  const before = await readDecision(page);
  expect(before.bodyScroll.scrollHeight, `${label}: body needs internal scroll`).toBeGreaterThan(
    before.bodyScroll.clientHeight + 1,
  );
  const after = await page.evaluate(() => {
    const dialog = document.querySelector<HTMLElement>('[data-testid="decision"]')!;
    const body = dialog.children[1] as HTMLElement;
    body.scrollTop = body.scrollHeight;
    body.dispatchEvent(new Event("scroll", { bubbles: true }));
    return new Promise<{
      scrollTop: number;
      windowY: number;
      header: number;
      footer: number;
      footerBottom: number;
      confirm: {
        x: number;
        y: number;
        width: number;
        height: number;
        right: number;
        bottom: number;
        hit: boolean;
      } | null;
      dialog: { x: number; y: number; right: number; bottom: number };
    }>((resolve) => {
      requestAnimationFrame(() => {
        const header = dialog.querySelector<HTMLElement>(":scope > header")!;
        const footer = dialog.querySelector<HTMLElement>('[data-testid="decision-footer"]')!;
        const confirm = [...dialog.querySelectorAll<HTMLButtonElement>("button")].find((button) =>
          /^Confirm( order| damage)?$/.test((button.textContent ?? "").trim()),
        )!;
        const rect = confirm.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
        resolve({
          scrollTop: body.scrollTop,
          windowY: window.scrollY,
          header: Math.round(header.getBoundingClientRect().top * 10) / 10,
          footer: Math.round(footer.getBoundingClientRect().top * 10) / 10,
          footerBottom: Math.round(footer.getBoundingClientRect().bottom * 10) / 10,
          confirm: {
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
            right: rect.right,
            bottom: rect.bottom,
            hit: hit !== null && (hit === confirm || confirm.contains(hit)),
          },
          dialog: (() => {
            const d = dialog.getBoundingClientRect();
            return { x: d.x, y: d.y, right: d.right, bottom: d.bottom };
          })(),
        });
      });
    });
  });
  expect(after.scrollTop, `${label}: body scrolled`).toBeGreaterThan(0);
  expect(after.windowY, `${label}: page did not scroll on internal scroll`).toBe(0);
  expect(after.header, `${label}: header stays fixed`).toBe(before.header.y);
  expect(after.footer, `${label}: footer stays sticky`).toBe(before.footer!.y);
  expect(after.confirm, `${label}: confirm present`).not.toBeNull();
  expect(after.confirm!.hit, `${label}: Confirm hit after scrolling`).toBe(true);
  expect(
    after.confirm!.y,
    `${label}: Confirm top inside modal after scroll`,
  ).toBeGreaterThanOrEqual(after.dialog.y - 1);
  expect(
    after.confirm!.bottom,
    `${label}: Confirm bottom inside modal after scroll`,
  ).toBeLessThanOrEqual(after.dialog.bottom + 1);
  expect(
    after.footerBottom,
    `${label}: footer bottom inside modal after scroll`,
  ).toBeLessThanOrEqual(after.dialog.bottom + 1);
  await page.evaluate(() => {
    const body = document.querySelector<HTMLElement>('[data-testid="decision"]')!
      .children[1] as HTMLElement;
    body.scrollTop = 0;
  });
}

async function expectDecisionLayout(
  page: Page,
  options: {
    readonly label: string;
    readonly kind: string;
    readonly action: string;
    readonly text?: RegExp;
    readonly passthrough: boolean;
    readonly expectInternalScroll?: boolean;
    readonly expectedPlacement?: "top" | "bottom" | "center";
  },
): Promise<DecisionMetrics> {
  const dialog = page.getByTestId("decision");
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("role", "dialog");
  await expect(dialog).not.toHaveAttribute("aria-modal", "true");
  await expect(dialog).toHaveAttribute("data-decision-kind", options.kind);
  await expect(dialog).toHaveAttribute("aria-labelledby", /.+/);
  await page.waitForTimeout(120);
  await dialog.evaluate(async (element) => {
    await Promise.all(element.getAnimations().map((animation) => animation.finished));
  });
  const metrics = await readDecision(page);
  const { label } = options;
  const viewportBox: Box = {
    x: 0,
    y: 0,
    width: metrics.viewport.width,
    height: metrics.viewport.height,
    right: metrics.viewport.width,
    bottom: metrics.viewport.height,
  };

  const landscape = metrics.viewport.width < 900 && metrics.viewport.height <= 500;
  const anchored =
    landscape &&
    (metrics.targetBar === "top" ||
      metrics.targetBar === "bottom" ||
      metrics.targetBar === "compact");
  expect(metrics.dialog.width, `${label}: dialog visible width`).toBeGreaterThan(200);
  expect(metrics.dialog.height, `${label}: dialog visible height`).toBeGreaterThan(80);
  if (anchored) {
    // #1309: on a landscape phone the bar hugs the edge opposite its targets.
    expect(metrics.dialog.x, `${label}: dialog left`).toBeGreaterThanOrEqual(-1);
    expect(metrics.dialog.y, `${label}: dialog top`).toBeGreaterThanOrEqual(-1);
    expect(metrics.dialog.right, `${label}: dialog right`).toBeLessThanOrEqual(
      metrics.viewport.width + 1,
    );
    expect(metrics.dialog.bottom, `${label}: dialog bottom`).toBeLessThanOrEqual(
      metrics.viewport.height + 1,
    );
    if (metrics.targetBar === "top") {
      expect(metrics.dialog.y, `${label}: anchored top`).toBeLessThanOrEqual(1);
    } else {
      expect(metrics.dialog.bottom, `${label}: anchored bottom`).toBeGreaterThanOrEqual(
        metrics.viewport.height - 1,
      );
    }
  } else {
    expect(metrics.dialog.x, `${label}: dialog left margin`).toBeGreaterThanOrEqual(2);
    expect(metrics.dialog.y, `${label}: dialog top margin`).toBeGreaterThanOrEqual(2);
    expect(metrics.dialog.right, `${label}: dialog right margin`).toBeLessThanOrEqual(
      metrics.viewport.width - 2,
    );
    expect(metrics.dialog.bottom, `${label}: dialog bottom margin`).toBeLessThanOrEqual(
      metrics.viewport.height - 2,
    );
    const desktop = metrics.viewport.width >= 900 && metrics.viewport.height > 500;
    const centerX =
      desktop && metrics.field !== null
        ? metrics.field.x + metrics.field.width / 2
        : metrics.viewport.width / 2;
    const centerY =
      desktop && metrics.field !== null
        ? metrics.field.y + metrics.field.height / 2
        : metrics.viewport.height / 2;
    expect(
      Math.abs(metrics.dialog.x + metrics.dialog.width / 2 - centerX),
      `${label}: dialog horizontally centered`,
    ).toBeLessThanOrEqual(1.5);
    expect(
      Math.abs(metrics.dialog.y + metrics.dialog.height / 2 - centerY),
      `${label}: dialog vertically centered`,
    ).toBeLessThanOrEqual(1.5);
  }
  if (options.expectedPlacement === "center") {
    expect(metrics.passthrough, `${label}: centered modal`).toBe(false);
  }
  if (options.expectedPlacement === "top" || options.expectedPlacement === "bottom") {
    await expect(dialog).toHaveAttribute("data-placement", options.expectedPlacement);
  }

  expect(inside(metrics.header, metrics.dialog), `${label}: header inside dialog`).toBe(true);
  expect(inside(metrics.header, viewportBox), `${label}: header inside viewport`).toBe(true);
  expect(metrics.footer, `${label}: footer exists`).not.toBeNull();
  const footer = metrics.footer!;
  expect(inside(footer, metrics.dialog), `${label}: footer inside dialog`).toBe(true);
  expect(inside(footer, viewportBox), `${label}: footer inside viewport`).toBe(true);
  expect(metrics.footerPosition, `${label}: footer is sticky`).toBe("sticky");

  expect(metrics.role, `${label}: role`).toBe("dialog");
  expect(metrics.ariaModal, `${label}: no aria-modal`).not.toBe("true");
  expect(metrics.labelledBy, `${label}: accessible name`).toBeTruthy();
  expect(metrics.headingText, `${label}: heading`).toBe("Decision");
  expect(metrics.timerAria, `${label}: timer aria`).toMatch(
    /^(Time left \d+:\d{2}|No timer|Timer paused)$/,
  );
  expect(metrics.scrim, `${label}: scrim`).not.toBe("rgba(0, 0, 0, 0)");
  if (options.text !== undefined) expect(metrics.text).toMatch(options.text);

  // Focus/inert/ARIA: the side panel stays live (#1284); only the field blocks.
  expect(metrics.headingFocused, `${label}: heading focused`).toBe(true);
  expect(metrics.mainInert, `${label}: main not inert`).toBe(false);
  expect(metrics.mainAriaHidden === "true", `${label}: main not aria-hidden`).toBe(false);
  expect(metrics.fieldInert, `${label}: field inert`).toBe(!options.passthrough);

  // No page/body scroll and no horizontal overflow/clipping in the dialog.
  expect(metrics.document.scrollWidth, `${label}: page width`).toBeLessThanOrEqual(
    metrics.document.innerWidth + 1,
  );
  expect(metrics.document.scrollHeight, `${label}: page height`).toBeLessThanOrEqual(
    metrics.document.innerHeight + 1,
  );
  expect(metrics.document.bodyWidth, `${label}: body width`).toBeLessThanOrEqual(
    metrics.document.innerWidth + 1,
  );
  expect(metrics.document.bodyHeight, `${label}: body height`).toBeLessThanOrEqual(
    metrics.document.innerHeight + 1,
  );
  expect(metrics.document.scrollX, `${label}: page scrollX`).toBe(0);
  expect(metrics.document.scrollY, `${label}: page scrollY`).toBe(0);
  expect(
    metrics.dialogOverflow.scrollWidth,
    `${label}: dialog horizontal overflow`,
  ).toBeLessThanOrEqual(metrics.dialogOverflow.clientWidth + 1);
  expect(metrics.bodyScroll.scrollWidth, `${label}: body horizontal overflow`).toBeLessThanOrEqual(
    metrics.bodyScroll.clientWidth + 1,
  );
  expect(
    metrics.footerOverflow?.scrollWidth ?? 0,
    `${label}: footer horizontal overflow`,
  ).toBeLessThanOrEqual((metrics.footerOverflow?.clientWidth ?? 0) + 1);
  expect(["auto", "scroll"], `${label}: body is the scroll container`).toContain(
    metrics.bodyOverflowY,
  );

  expect(metrics.actions.length, `${label}: footer/header controls`).toBeGreaterThan(0);
  const primary = metrics.actions.find((action) => action.name === options.action);
  expect(primary, `${label}: ${options.action} exists in header/footer`).toBeDefined();
  for (const action of metrics.actions) {
    expect(action.name.length, `${label}: control has a name`).toBeGreaterThan(0);
    expect(action.width, `${label}: ${action.name} width >= 44`).toBeGreaterThanOrEqual(43.5);
    expect(action.height, `${label}: ${action.name} height >= 44`).toBeGreaterThanOrEqual(43.5);
    expect(action.visible, `${label}: ${action.name} visible`).toBe(true);
    expect(action.inDialog, `${label}: ${action.name} inside dialog`).toBe(true);
    expect(action.inViewport, `${label}: ${action.name} inside viewport`).toBe(true);
    expect(
      action.inFooter || action.inHeader,
      `${label}: ${action.name} inside footer or header`,
    ).toBe(true);
    expect(action.hit, `${label}: ${action.name} hit-testable`).toBe(true);
    expect(action.clipped, `${label}: ${action.name} not clipped`).toBe(false);
  }
  expect(primary!.width, `${label}: ${options.action} width >= 44`).toBeGreaterThanOrEqual(43.5);
  expect(primary!.height, `${label}: ${options.action} height >= 44`).toBeGreaterThanOrEqual(43.5);

  if (options.expectInternalScroll === true) {
    await expectInternalScrollPinsFooter(page, label);
  } else if (metrics.bodyScroll.scrollHeight > metrics.bodyScroll.clientHeight + 1) {
    await expectInternalScrollPinsFooter(page, label);
  }
  return metrics;
}

async function clickAtCentre(locator: Locator): Promise<void> {
  const box = await locator.boundingBox();
  expect(box, "control bounding box").not.toBeNull();
  const page = locator.page();
  const hit = await locator.evaluate(
    (node, point) => {
      const element = document.elementFromPoint(point.x, point.y);
      return element !== null && (element === node || node.contains(element));
    },
    { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 },
  );
  expect(hit, "elementFromPoint at the control centre reaches the control").toBe(true);
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
}

async function expectBoardTargetsClickable(page: Page, label: string): Promise<void> {
  const targets = await page.evaluate(() => {
    const dialog = document.querySelector<HTMLElement>('[data-testid="decision"]');
    const d = dialog?.getBoundingClientRect() ?? null;
    return [...document.querySelectorAll<HTMLElement>("[data-pick-id]")].map((element) => {
      const rect = element.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const hit = document.elementFromPoint(x, y);
      return {
        label: element.getAttribute("aria-label") ?? "",
        covered: d !== null && x >= d.left && x <= d.right && y >= d.top && y <= d.bottom,
        hitSelf: hit !== null && (hit === element || element.contains(hit)),
      };
    });
  });
  expect(targets.length, `${label}: board targets`).toBeGreaterThan(0);
  for (const target of targets) {
    expect(target.covered, `${label}: ${target.label} under dialog`).toBe(false);
    expect(target.hitSelf, `${label}: ${target.label} clickable`).toBe(true);
  }
}

test("desktop/landscape: Annie rune decision fits the viewport with header fixed and Confirm in a visible footer", async ({
  browser,
}, testInfo) => {
  test.setTimeout(240_000);
  const { pageA, pageB, contexts } = await startRoom(browser, 7, [
    "starter:annie",
    "starter:garen",
  ]);
  try {
    await playCardFromHand(pageA, "Traveling Merchant");
    await expect(pageB.getByRole("region", { name: "Ana's Base" })).toContainText(
      "Traveling Merchant",
    );
    await pageA.getByTestId("chain-action").click();
    await expect(pageA.getByTestId("decision")).toContainText(
      "Annie - Dark Child: ready up to 2 runes",
    );

    for (const viewport of RUNE_VIEWPORTS) {
      for (const theme of THEMES) {
        await pageA.setViewportSize({ width: viewport.width, height: viewport.height });
        await setTheme(pageA, theme);
        await pageA.waitForTimeout(80);
        const metrics = await expectDecisionLayout(pageA, {
          label: `${viewport.name} ${theme} rune decision`,
          kind: "chooseObjects",
          action: "Confirm",
          passthrough: true,
          text: /Annie - Dark Child: ready up to 2 runes/,
        });
        expect(metrics.kind, "rune decision kind").toBe("chooseObjects");
        expect(metrics.actions.some((action) => action.name === "Confirm")).toBe(true);
        if (viewport.name === "844x390" || viewport.name === "740x360") {
          await expect(pageA.getByTestId("decision")).toHaveAttribute("data-target-bar", "top");
        }
        await expectBoardTargetsClickable(pageA, `${viewport.name} ${theme}`);
        if (
          (viewport.name === "1600x800" && (theme === "dark" || theme === "light")) ||
          viewport.name === "844x390"
        ) {
          await testInfo.attach(`runes-${viewport.name}-${theme}`, {
            body: await pageA.screenshot(),
            contentType: "image/png",
          });
        }
      }
    }

    await pageA.setViewportSize({ width: 1600, height: 800 });
    await setTheme(pageA, "dark");
    await pageA.waitForTimeout(60);
    const rune = pageA.getByRole("button", { name: /^Choose (Fury|Chaos) Rune/ }).first();
    await clickAtCentre(rune);
    await expect(pageA.getByTestId("decision").getByTestId("objects-counter")).toHaveText(
      "1 of up to 2 chosen",
    );
    const dialog = pageA.getByTestId("decision");
    const footer = dialog.getByTestId("decision-footer");
    const confirm = footer.getByRole("button", { name: "Confirm", exact: true });
    await expect(confirm).toBeEnabled();
    const confirmBox = await confirm.boundingBox();
    expect(confirmBox!.width).toBeGreaterThanOrEqual(44);
    expect(confirmBox!.height).toBeGreaterThanOrEqual(44);
    const seqBefore = Number(await pageA.getByTestId("match-table").getAttribute("data-seq"));
    await clickAtCentre(confirm);
    await expect(pageA.getByTestId("decision")).toHaveCount(0);
    await expect(pageA.getByTestId("match-table")).not.toHaveAttribute("inert", "");
    await expect(pageA.getByTestId("match-table")).not.toHaveAttribute("aria-hidden", "true");
    await expect(pageA.getByTestId("chain-action")).toHaveText("Resolve");
    await expect(pageA.getByTestId("chain-action")).toBeFocused();
    await expect
      .poll(async () => Number(await pageA.getByTestId("match-table").getAttribute("data-seq")))
      .toBeGreaterThan(seqBefore);
    await pageA.getByTestId("chain-action").click();
    await expect(pageB.getByTestId("chain-action")).toHaveText("Resolve");
    await pageB.getByTestId("chain-action").click();
    await expect(pageA.getByTestId("decision")).toHaveCount(0);
    await testInfo.attach("runes-1600x800-after-confirm", {
      body: await pageA.screenshot(),
      contentType: "image/png",
    });
  } finally {
    for (const context of contexts) await context.close();
  }
});

test("desktop/landscape: a five-trigger orderItems decision scrolls inside the modal and keeps Confirm order visible and clickable", async ({
  browser,
}, testInfo) => {
  const url = process.env.DATABASE_URL;
  test.skip(
    url === undefined || url === "",
    "needs DATABASE_URL for the fixed saved deck (CI online job has Postgres)",
  );
  test.setTimeout(300_000);
  const { pageA, pageB, contexts } = await startRoom(
    browser,
    4187,
    [`saved:${SAVED_DECK_ID}`, `saved:${SAVED_DECK_ID_P2}`],
    [AUTH_STATE_PATH, AUTH_STATE_PATHS[1]],
  );
  try {
    await expect(pageA.getByTestId("match-header")).toContainText(/Turn 1/);

    // Turn 1: Blood Rose. Turn 2: two Cithrias. Turn 3: Reluctant Leader.
    await playCardFromHand(pageA, "Blood Rose");
    await settle(pageA, pageB);
    await endTurn(pageA, pageB);
    await endTurn(pageB, pageA);
    await expect(pageA.getByTestId("match-header")).toContainText(/Turn 2/);

    await playCardFromHand(pageA, "Cithria of Cloudfield");
    await settle(pageA, pageB);
    await playCardFromHand(pageA, "Cithria of Cloudfield");
    await settle(pageA, pageB);
    await endTurn(pageA, pageB);
    await endTurn(pageB, pageA);
    await expect(pageA.getByTestId("match-header")).toContainText(/Turn 3/);

    await playCardFromHand(pageA, "Reluctant Leader");
    await settle(pageA, pageB);
    await endTurn(pageA, pageB);
    await endTurn(pageB, pageA);
    await expect(pageA.getByTestId("match-header")).toContainText(/Turn 4/);

    // Turn 4: First Mate fires four permanents plus its own trigger.
    await playCardFromHand(pageA, "First Mate");
    const count = await settle(pageA, pageB, { holdOrderAtLeast: 5 });
    expect(count, "five simultaneous triggers on First Mate").toBeGreaterThanOrEqual(5);
    const dialog = pageA.getByTestId("decision");
    await expect(dialog).toContainText("Put the items in order.");
    const rows = dialog.getByRole("list", { name: "Items in order" }).getByRole("listitem");
    await expect(rows).toHaveCount(5);

    for (const viewport of VIEWPORTS) {
      for (const theme of THEMES) {
        await pageA.setViewportSize({ width: viewport.width, height: viewport.height });
        await setTheme(pageA, theme);
        await pageA.waitForTimeout(80);
        const metrics = await expectDecisionLayout(pageA, {
          label: `${viewport.name} ${theme} orderItems`,
          kind: "orderItems",
          action: "Confirm order",
          passthrough: false,
          expectedPlacement: "center",
          text: /Put the items in order\./,
          expectInternalScroll: viewport.name === "844x390",
        });
        expect(metrics.footer, `${viewport.name}: footer`).not.toBeNull();
        if (
          (viewport.name === "1600x800" && theme === "light") ||
          (viewport.name === "844x390" && theme === "dark")
        ) {
          await testInfo.attach(`orderItems-${viewport.name}-${theme}`, {
            body: await pageA.screenshot(),
            contentType: "image/png",
          });
        }
      }
    }

    await pageA.setViewportSize({ width: 1600, height: 800 });
    await setTheme(pageA, "dark");
    await pageA.waitForTimeout(60);
    const firstRow = rows.first();
    const before = await rows.allInnerTexts();
    await clickAtCentre(firstRow.getByRole("button", { name: / down$/ }));
    await expect
      .poll(async () => (await rows.allInnerTexts()).join("|"))
      .not.toBe(before.join("|"));
    const after = await rows.allInnerTexts();
    expect(after[0]).toContain(before[1]!.replace(/^\d+\s+/, "").split(/\s+/)[0]!);
    const seqBefore = Number(await pageA.getByTestId("match-table").getAttribute("data-seq"));
    const confirmOrder = dialog.getByTestId("decision-footer").getByRole("button", {
      name: "Confirm order",
    });
    await clickAtCentre(confirmOrder);
    await expect(dialog).not.toContainText("Put the items in order.");
    await expect(pageA.getByTestId("match-table")).not.toHaveAttribute("inert", "");
    await expect
      .poll(async () => Number(await pageA.getByTestId("match-table").getAttribute("data-seq")))
      .toBeGreaterThan(seqBefore);
    await testInfo.attach("orderItems-1600x800-after-confirm", {
      body: await pageA.screenshot(),
      contentType: "image/png",
    });
  } finally {
    for (const context of contexts) await context.close();
  }
});
