/**
 * E2E online do #1031: decisões aparecem como modal/overlay central para quem
 * decide, em dois contextos reais (sem estado injetado).
 *
 * - Desktop 1440x900 e mobile 390x844/360x740/844x390: Annie × Garen (seed 7),
 *   Traveling Merchant da mão -> decisão de runas da Annie (chooseObjects no
 *   board) com alvos clicáveis, foco/ARIA/inert, scrim, sem scroll, e o
 *   oponente vendo espera/decididor/timer sem overlay.
 * - Deck salvo fixo (seed 14, Irelia calm/chaos): Clockwork Keeper (yesNo
 *   opcional da mão até o board), Scryer's Bloom (Predict 2 ->
 *   chooseObjects off-board + orderItems), todos como modal central.
 * - Screenshots anexados para revisão visual do Marco.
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
import { AUTH_STATE_PATH, E2E_PLAYER_ID } from "../support/auth-state";
import { OVERLAY_THEMES, setOverlayTheme } from "../support/overlay-matrix";

// Serializa os testes do arquivo: o beforeAll semeia o mesmo deck/estado no Postgres (#1226).
test.describe.configure({ mode: "serial" });
let fixture: OnlineFixture;

const SAVED_DECK_ID = "60316031-6031-4031-8031-603160316031";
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

test.beforeAll(async () => {
  fixture = await startOnlineFixture({
    env: { ONLINE_ACTION_TIMEOUT_MS: "600000", ONLINE_DISCONNECT_GRACE_MS: "30000" },
  });
  expect(validateDeck(SAVED_DECK_LIST)).toEqual([]);
  const url = process.env.DATABASE_URL;
  if (url !== undefined && url !== "") {
    const sql = postgres(url, { max: 1 });
    try {
      await seedDeck(sql);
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
    } finally {
      await sql.end();
    }
  }
  await fixture?.stop();
});

test.use({ video: "on-first-retry", trace: "on-first-retry", screenshot: "only-on-failure" });

async function seedDeck(sql: postgres.Sql): Promise<void> {
  await sql`delete from decks where id = ${SAVED_DECK_ID}`;
  await sql`
    insert into decks (id, owner_id, name, legend, champion, format, is_legal)
    values (${SAVED_DECK_ID}, ${E2E_PLAYER_ID}, 'Modal decision Irelia', ${SAVED_DECK_LIST.legend}, ${SAVED_DECK_LIST.champion}, 'standard', true)`;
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
}

interface Shape {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly mobile: boolean;
}

const DESKTOP: Shape = { name: "desktop-1440x900", width: 1440, height: 900, mobile: false };
const MOBILE: Shape = { name: "mobile-390x844", width: 390, height: 844, mobile: true };

async function newContext(
  browser: Browser,
  shape: Shape,
  storageState?: string,
): Promise<BrowserContext> {
  const context = await newAuthedContext(browser, {
    viewport: { width: shape.width, height: shape.height },
    isMobile: shape.mobile,
    hasTouch: shape.mobile,
    deviceScaleFactor: shape.mobile ? 2 : 1,
    ...(storageState === undefined ? {} : { storageState }),
  });
  await context.addInitScript(
    ({ wsUrl }) => {
      (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
        wsUrl;
    },
    { wsUrl: fixture.wsUrl },
  );
  return context;
}

const visible = (locator: Locator) => locator.isVisible().catch(() => false);
const press = (locator: Locator, mobile: boolean) => (mobile ? locator.tap() : locator.click());

async function createRoom(
  page: Page,
  seed: number,
  mobile: boolean,
  name = "Ana",
): Promise<string> {
  await page.goto(`/online?seed=${seed}`);
  await press(page.getByTestId("open-private"), mobile);
  await page.getByTestId("online-create-name").fill(name);
  await press(page.getByTestId("online-create"), mobile);
  await expect(page).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
  await expect(page.getByTestId("online-lobby")).toBeVisible();
  return ((await page.getByTestId("online-room-code").textContent()) ?? "").trim();
}

const handCard = (page: Page, name: string) =>
  page
    .getByRole("list", { name: "Cards in your hand" })
    .getByRole("button", { name: new RegExp(`^Select ${name},`) })
    .first();

async function playCardFromHand(page: Page, name: string, mobile: boolean): Promise<void> {
  const card = handCard(page, name);
  await expect(card).toBeEnabled();
  await press(card, mobile);
  const confirm = page.getByRole("button", { name: "Confirm play" });
  const autoPay = page.getByRole("button", { name: `Auto pay for ${name}` });
  const here = page.getByRole("button", { name: /^Play here:/ });
  const ready = async (locator: ReturnType<Page["getByRole"]>) => {
    for (let i = 0; i < (await locator.count()); i += 1) {
      const button = locator.nth(i);
      if ((await visible(button)) && (await button.isEnabled().catch(() => false))) return true;
    }
    return false;
  };
  if (mobile) {
    await expect
      .poll(async () => (await ready(here)) || (await ready(confirm)) || (await ready(autoPay)))
      .toBe(true);
    if (await ready(here)) {
      for (let index = 0; index < (await here.count()); index += 1) {
        const button = here.nth(index);
        if ((await visible(button)) && (await button.isEnabled().catch(() => false))) {
          await press(button, mobile);
          break;
        }
      }
      await expect
        .poll(
          async () => (await ready(confirm)) || (await ready(autoPay)) || !(await visible(card)),
        )
        .toBe(true);
    }
  } else {
    await expect
      .poll(async () => (await ready(confirm)) || (await ready(autoPay)) || !(await visible(card)))
      .toBe(true);
  }
  if (await ready(confirm)) {
    await press(confirm.first(), mobile);
    return;
  }
  if (await ready(autoPay)) await press(autoPay.first(), mobile);
}

async function expectNoPageScroll(page: Page, label: string): Promise<void> {
  const size = await page.evaluate(() => ({
    scrollHeight: document.documentElement.scrollHeight,
    scrollWidth: document.documentElement.scrollWidth,
    bodyHeight: document.body.scrollHeight,
    bodyWidth: document.body.scrollWidth,
    innerHeight: window.innerHeight,
    innerWidth: window.innerWidth,
    scrollY: window.scrollY,
    scrollX: window.scrollX,
  }));
  expect(size.scrollHeight, `${label}: vertical page scroll`).toBeLessThanOrEqual(
    size.innerHeight + 1,
  );
  expect(size.scrollWidth, `${label}: horizontal page scroll`).toBeLessThanOrEqual(
    size.innerWidth + 1,
  );
  expect(size.bodyHeight, `${label}: body vertical scroll`).toBeLessThanOrEqual(
    size.innerHeight + 1,
  );
  expect(size.bodyWidth, `${label}: body horizontal scroll`).toBeLessThanOrEqual(
    size.innerWidth + 1,
  );
  expect(size.scrollX, `${label}: scrollX`).toBe(0);
  expect(size.scrollY, `${label}: scrollY`).toBe(0);
}

interface ModalMetrics {
  readonly kind: string;
  readonly placement: string;
  readonly passthrough: boolean;
  readonly offBoard: boolean;
  readonly headingFocused: boolean;
  readonly visible: boolean;
  readonly rect: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
    readonly right: number;
    readonly bottom: number;
  };
  readonly viewport: { readonly width: number; readonly height: number };
  readonly fieldCenter: { readonly x: number; readonly y: number };
  readonly mainInert: boolean;
  readonly mainAriaHidden: string | null;
  readonly fieldInert: boolean;
  readonly timer: string;
  readonly timerAria: string;
  readonly scrim: string;
  readonly dialogZ: number;
  readonly controls: readonly {
    readonly label: string;
    readonly width: number;
    readonly height: number;
    readonly inside: boolean;
  }[];
}

async function readModal(page: Page): Promise<ModalMetrics> {
  return page.evaluate(() => {
    const dialog = document.querySelector<HTMLElement>('[data-testid="decision"]')!;
    const layer = document.querySelector<HTMLElement>('[data-testid="decision-layer"]')!;
    const main = document.querySelector<HTMLElement>('[data-testid="match-table"]')!;
    const field = main.querySelector<HTMLElement>('[data-area="field"]')!;
    const rect = dialog.getBoundingClientRect();
    const fieldRect = field.getBoundingClientRect();
    const style = getComputedStyle(dialog);
    const layerStyle = getComputedStyle(layer);
    const active = document.activeElement;
    const controls = [...dialog.querySelectorAll<HTMLElement>("button, input")].filter(
      (element) =>
        element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
        !(element as HTMLButtonElement).disabled,
    );
    return {
      kind: dialog.dataset.decisionKind ?? "",
      placement: dialog.dataset.placement ?? "",
      passthrough: dialog.dataset.passthrough === "true",
      offBoard: dialog.dataset.offBoard === "true",
      headingFocused: active === dialog.querySelector("h2"),
      visible:
        dialog.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
        rect.width > 0 &&
        rect.height > 0,
      rect: {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
        right: rect.right,
        bottom: rect.bottom,
      },
      viewport: { width: window.innerWidth, height: window.innerHeight },
      fieldCenter: {
        x: fieldRect.x + fieldRect.width / 2,
        y: fieldRect.y + fieldRect.height / 2,
      },
      mainInert: main.hasAttribute("inert"),
      mainAriaHidden: main.getAttribute("aria-hidden"),
      fieldInert: field.closest("[inert]") !== null,
      timer: document.querySelector('[data-testid="decision-timer"]')?.textContent ?? "",
      timerAria:
        document.querySelector('[data-testid="decision-timer"]')?.getAttribute("aria-label") ?? "",
      scrim: layerStyle.backgroundColor,
      dialogZ: Number(style.zIndex === "auto" ? getComputedStyle(layer).zIndex : style.zIndex),
      controls: controls.map((element) => {
        const box = element.getBoundingClientRect();
        return {
          label: element.getAttribute("aria-label") ?? element.textContent?.trim() ?? "",
          width: Math.round(box.width * 100) / 100,
          height: Math.round(box.height * 100) / 100,
          inside:
            box.left >= -1 &&
            box.top >= -1 &&
            box.right <= window.innerWidth + 1 &&
            box.bottom <= window.innerHeight + 1,
        };
      }),
    };
  });
}

async function expectDialogModal(
  page: Page,
  options: { readonly kind: string; readonly passthrough: boolean; readonly label: string },
): Promise<ModalMetrics> {
  const dialog = page.getByTestId("decision");
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("role", "dialog");
  await expect(dialog).not.toHaveAttribute("aria-modal", "true");
  await expect(dialog).toHaveAttribute("data-modal", "true");
  await expect(dialog).toHaveAttribute("data-online-decision", "true");
  await expect(dialog).toHaveAttribute("data-decision-kind", options.kind);
  await expect(dialog).toHaveAttribute("aria-labelledby", /.+/);
  await expect(dialog.getByRole("heading", { name: "Decision" })).toBeVisible();
  await expectNoPageScroll(page, options.label);
  // A entrada do modal pode animar opacidade/transform: espera a visibilidade efetiva.
  await expect.poll(async () => (await readModal(page)).visible).toBe(true);
  const metrics = await readModal(page);
  expect(metrics.visible, `${options.label}: dialog visible`).toBe(true);
  expect(metrics.headingFocused, `${options.label}: heading focused`).toBe(true);
  expect(metrics.dialogZ, `${options.label}: dialog above table`).toBeGreaterThanOrEqual(62);
  expect(metrics.rect.left, `${options.label}: left inside viewport`).toBeGreaterThanOrEqual(-1);
  expect(metrics.rect.top, `${options.label}: top inside viewport`).toBeGreaterThanOrEqual(-1);
  expect(metrics.rect.right, `${options.label}: right inside viewport`).toBeLessThanOrEqual(
    metrics.viewport.width + 1,
  );
  expect(metrics.rect.bottom, `${options.label}: bottom inside viewport`).toBeLessThanOrEqual(
    metrics.viewport.height + 1,
  );
  expect(metrics.passthrough, `${options.label}: passthrough`).toBe(options.passthrough);
  expect(metrics.mainInert, `${options.label}: main not inert`).toBe(false);
  expect(metrics.mainAriaHidden === "true", `${options.label}: main not aria-hidden`).toBe(false);
  expect(metrics.timer, `${options.label}: timer text`).toMatch(/^\d+:\d+$/);
  expect(metrics.timerAria, `${options.label}: timer aria`).toContain("Time left");
  for (const control of metrics.controls) {
    expect(control.width, `${options.label}: ${control.label} width`).toBeGreaterThanOrEqual(44);
    expect(control.height, `${options.label}: ${control.label} height`).toBeGreaterThanOrEqual(44);
    expect(control.inside, `${options.label}: ${control.label} inside viewport`).toBe(true);
  }
  return metrics;
}

async function expectOpponentWaiting(page: Page): Promise<void> {
  await expect(page.getByTestId("decision")).toHaveCount(0);
  const chip = page.getByTestId("spotlight-chip");
  await expect(chip).toContainText("Waiting for Ana");
  await expect(chip).toContainText("Decision");
  await expect(page.getByTestId("player-plate-opponent")).toContainText(/\d+:\d+/);
}

async function expectTargetsClickable(page: Page, label: string): Promise<number> {
  const targets = await page.evaluate(() => {
    const dialogs = document.querySelector<HTMLElement>('[data-testid="decision"]');
    return [...document.querySelectorAll<HTMLElement>("[data-pick-id]")].map((element) => {
      const rect = element.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const hit = document.elementFromPoint(x, y);
      const dialogRect = dialogs?.getBoundingClientRect() ?? null;
      const coveredByDialog =
        dialogRect !== null &&
        x >= dialogRect.left &&
        x <= dialogRect.right &&
        y >= dialogRect.top &&
        y <= dialogRect.bottom;
      return {
        label: element.getAttribute("aria-label") ?? "",
        width: rect.width,
        height: rect.height,
        hitSelf: hit !== null && (hit === element || element.contains(hit)),
        coveredByDialog,
      };
    });
  });
  expect(targets.length, `${label}: pick targets in the board`).toBeGreaterThan(0);
  for (const target of targets) {
    expect(target.width, `${label}: ${target.label} width`).toBeGreaterThanOrEqual(40);
    expect(target.height, `${label}: ${target.label} height`).toBeGreaterThanOrEqual(40);
    expect(target.coveredByDialog, `${label}: ${target.label} under dialog`).toBe(false);
    expect(target.hitSelf, `${label}: ${target.label} clickable`).toBe(true);
  }
  return targets.length;
}

async function startStarterMatch(
  browser: Browser,
  shape: Shape,
  seed: number,
): Promise<{ pageA: Page; pageB: Page; contexts: BrowserContext[] }> {
  const contextA = await newContext(browser, shape);
  const contextB = await newContext(browser, shape);
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  const code = await createRoom(pageA, seed, shape.mobile);
  await pageB.goto(`/online/room/${code}`);
  await expect(pageB.getByTestId("online-lobby")).toBeVisible();
  await selectLobbyDeck(pageA, "starter:annie");
  await selectLobbyDeck(pageB, "starter:garen");
  await press(pageA.getByTestId("online-ready"), shape.mobile);
  await press(pageB.getByTestId("online-ready"), shape.mobile);
  await expect(pageA.getByTestId("match-table")).toBeVisible();
  await expect(pageB.getByTestId("match-table")).toBeVisible();
  await passSetup(
    [
      { page: pageA, mobile: shape.mobile, toss: "prefer-first" },
      { page: pageB, mobile: shape.mobile, toss: "prefer-second" },
    ],
    { steps: 120 },
  );
  return { pageA, pageB, contexts: [contextA, contextB] };
}

test("desktop: a board-target decision is an in-screen modal, unlocks on the board and the opponent sees waiting", async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const { pageA, pageB, contexts } = await startStarterMatch(browser, DESKTOP, 7);
  try {
    await playCardFromHand(pageA, "Traveling Merchant", false);
    await expect(pageB.getByRole("region", { name: "Ana's Base" })).toContainText(
      "Traveling Merchant",
    );
    await press(pageA.getByTestId("chain-action"), false);

    for (const theme of OVERLAY_THEMES) {
      await setOverlayTheme(pageA, theme);
      const metrics = await expectDialogModal(pageA, {
        kind: "chooseObjects",
        passthrough: true,
        label: `desktop rune choice ${theme}`,
      });
      expect(metrics.offBoard).toBe(false);
      expect(metrics.placement).toBe("center");
      expect(metrics.fieldInert, "board field stays live").toBe(false);
      expect(metrics.scrim, "dimmed scrim").not.toBe("rgba(0, 0, 0, 0)");
      await expect(pageA.getByTestId("decision")).toContainText(
        "Annie - Dark Child: ready up to 2 runes",
      );
      await expect(pageA.getByTestId("decision").getByTestId("objects-counter")).toHaveText(
        "0 of up to 2 chosen",
      );
      expect(await expectTargetsClickable(pageA, `desktop runes ${theme}`)).toBeGreaterThan(0);
      await testInfo.attach(`desktop-decision-modal-${theme}`, {
        body: await pageA.screenshot(),
        contentType: "image/png",
      });
    }
    // #1284: the online side panel (log, Help, Setup, Leave) stays clickable
    // with the decision open, outside the scrim.
    const desktopPanel = pageA.locator('[data-area="panel"]');
    const panelControls = [
      [
        "Help",
        pageA.getByTestId("match-header").getByRole("button", { name: "Help", exact: true }),
      ],
      [
        "Setup",
        pageA.getByTestId("match-header").getByRole("button", { name: "Setup", exact: true }),
      ],
      [
        "Leave",
        pageA.getByTestId("match-header").getByRole("button", { name: "Leave", exact: true }),
      ],
      ["Key events", desktopPanel.getByRole("button", { name: "Key events" })],
    ] as const;
    const missedControls: string[] = [];
    for (const [name, control] of panelControls) {
      await expect(control).toBeVisible();
      const hit = await control.evaluate((element) => {
        const r = element.getBoundingClientRect();
        const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return top !== null && (top === element || element.contains(top));
      });
      if (!hit) missedControls.push(name);
    }
    expect(missedControls, "online panel controls hit by elementFromPoint").toEqual([]);
    const onlineGeometry = await pageA.evaluate(() => {
      const layer = document.querySelector<HTMLElement>('[data-testid="decision-layer"]')!;
      const panel = document.querySelector<HTMLElement>('[data-area="panel"]')!;
      const layerBox = layer.getBoundingClientRect();
      const panelBox = panel.getBoundingClientRect();
      const overlap =
        Math.max(
          0,
          Math.min(layerBox.right, panelBox.right) - Math.max(layerBox.left, panelBox.left),
        ) *
        Math.max(
          0,
          Math.min(layerBox.bottom, panelBox.bottom) - Math.max(layerBox.top, panelBox.top),
        );
      return { overlap };
    });
    expect(onlineGeometry.overlap, "online scrim does not cover the side panel").toBe(0);

    await setOverlayTheme(pageA, "dark");
    await expectOpponentWaiting(pageB);
    await expect(pageB.getByTestId("online-priority-notice")).toContainText(
      "Ana has a decision to make.",
    );
    await testInfo.attach("desktop-opponent-waiting", {
      body: await pageB.screenshot(),
      contentType: "image/png",
    });

    // The target on the board answers the decision: the modal counter reacts.
    const rune = pageA.getByRole("button", { name: /^Choose (Fury|Chaos) Rune/ }).first();
    await rune.click();
    await expect(pageA.getByTestId("decision").getByTestId("objects-counter")).toHaveText(
      "1 of up to 2 chosen",
    );
    await pageA
      .getByTestId("decision")
      .getByRole("button", { name: "Confirm", exact: true })
      .click();
    await expect(pageA.getByTestId("decision")).toHaveCount(0);
    await expect(pageA.getByTestId("match-table")).not.toHaveAttribute("inert", "");
    await expect(pageA.getByTestId("match-table")).not.toHaveAttribute("aria-hidden", "true");
    await expect(pageA.getByTestId("chain-action")).toHaveText("Resolve");
    await expect(pageA.getByTestId("chain-action")).toBeFocused();
    const seq = Number(await pageA.getByTestId("match-table").getAttribute("data-seq"));
    await pageA.getByTestId("chain-action").click();
    await expect(pageB.getByTestId("chain-action")).toHaveText("Resolve");
    await pageB.getByTestId("chain-action").click();
    await expect
      .poll(async () => Number(await pageA.getByTestId("match-table").getAttribute("data-seq")))
      .toBeGreaterThan(seq);
  } finally {
    for (const context of contexts) await context.close();
  }
});

test("mobile: the decision is a visible modal/sheet at 390, 360 and landscape, targets stay tappable", async ({
  browser,
}, testInfo) => {
  test.setTimeout(200_000);
  const { pageA, pageB, contexts } = await startStarterMatch(browser, MOBILE, 7);
  try {
    await playCardFromHand(pageA, "Traveling Merchant", true);
    await expect(pageB.getByRole("region", { name: "Ana's Base" })).toContainText(
      "Traveling Merchant",
    );
    await press(pageA.getByTestId("chain-action"), true);

    for (const theme of OVERLAY_THEMES) {
      await setOverlayTheme(pageA, theme);
      await expectDialogModal(pageA, {
        kind: "chooseObjects",
        passthrough: true,
        label: `mobile rune choice 390x844 ${theme}`,
      });
      await expect(pageA.getByTestId("decision")).toContainText(
        "Annie - Dark Child: ready up to 2 runes",
      );
      expect(await expectTargetsClickable(pageA, `mobile runes 390x844 ${theme}`)).toBeGreaterThan(
        0,
      );
      await testInfo.attach(`mobile-decision-modal-390x844-${theme}`, {
        body: await pageA.screenshot(),
        contentType: "image/png",
      });
    }
    await setOverlayTheme(pageA, "dark");
    await expectOpponentWaiting(pageB);

    for (const shape of [
      { name: "mobile-360x740", width: 360, height: 740 },
      { name: "landscape-844x390", width: 844, height: 390 },
    ] as const) {
      await pageA.setViewportSize({ width: shape.width, height: shape.height });
      await pageB.setViewportSize({ width: shape.width, height: shape.height });
      await pageA.waitForTimeout(250);
      for (const theme of OVERLAY_THEMES) {
        await setOverlayTheme(pageA, theme);
        const metrics = await expectDialogModal(pageA, {
          kind: "chooseObjects",
          passthrough: true,
          label: `${shape.name} rune choice ${theme}`,
        });
        expect(metrics.rect.width).toBeGreaterThan(200);
        await expectTargetsClickable(pageA, `${shape.name} runes ${theme}`);
        await testInfo.attach(`${shape.name}-${theme}`, {
          body: await pageA.screenshot(),
          contentType: "image/png",
        });
      }
      await setOverlayTheme(pageA, "dark");
    }

    await pageA.setViewportSize({ width: 390, height: 844 });
    await pageA.waitForTimeout(250);
    const rune = pageA.getByRole("button", { name: /^Choose (Fury|Chaos) Rune/ }).first();
    await rune.tap();
    await expect(pageA.getByTestId("decision").getByTestId("objects-counter")).toHaveText(
      "1 of up to 2 chosen",
    );
    const confirm = pageA
      .getByTestId("decision")
      .getByRole("button", { name: "Confirm", exact: true });
    await expect(confirm).toBeVisible();
    await expect(confirm).toBeEnabled();
    await confirm.tap();
    await expect(pageA.getByTestId("decision")).toHaveCount(0);
    await expect(pageA.getByTestId("match-table")).not.toHaveAttribute("inert", "");
    await expect(pageA.getByTestId("chain-action")).toHaveText("Resolve");
  } finally {
    for (const context of contexts) await context.close();
  }
});

test("optional yesNo, off-board chooseObjects and orderItems from a fixed saved deck are central modals", async ({
  browser,
}, testInfo) => {
  const url = process.env.DATABASE_URL;
  test.skip(
    url === undefined || url === "",
    "needs DATABASE_URL for the fixed saved deck (CI online job has Postgres)",
  );
  test.setTimeout(240_000);
  const contextA = await newContext(browser, DESKTOP, AUTH_STATE_PATH);
  const contextB = await newContext(browser, DESKTOP);
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  try {
    const code = await createRoom(pageA, 14, false);
    await pageB.goto(`/online/room/${code}`);
    await expect(pageB.getByTestId("online-lobby")).toBeVisible();
    await selectLobbyDeck(pageA, `saved:${SAVED_DECK_ID}`);
    await selectLobbyDeck(pageB, "starter:garen");
    await press(pageA.getByTestId("online-ready"), false);
    await press(pageB.getByTestId("online-ready"), false);
    await expect(pageA.getByTestId("match-table")).toBeVisible();
    await expect(pageB.getByTestId("match-table")).toBeVisible();
    await passSetup(
      [
        { page: pageA, mobile: false, toss: "prefer-first" },
        { page: pageB, mobile: false, toss: "prefer-second" },
      ],
      { steps: 120 },
    );
    await expect(pageA.getByTestId("match-header")).toContainText("Your turn");

    // yesNo: Clockwork Keeper's optional additional cost from the hand to the board.
    await playCardFromHand(pageA, "Clockwork Keeper", false);
    let yesNo: ModalMetrics | null = null;
    for (const theme of OVERLAY_THEMES) {
      await setOverlayTheme(pageA, theme);
      yesNo = await expectDialogModal(pageA, {
        kind: "yesNo",
        passthrough: false,
        label: `Clockwork Keeper yesNo ${theme}`,
      });
      expect(yesNo.rect.left + yesNo.rect.width / 2).toBeCloseTo(yesNo.fieldCenter.x, 0);
      await expect(pageA.getByTestId("decision")).toContainText(
        "Pay 2 Energy and 1 Calm Power to use this optional effect?",
      );
      await testInfo.attach(`saved-desktop-yesno-${theme}`, {
        body: await pageA.screenshot(),
        contentType: "image/png",
      });
    }
    await setOverlayTheme(pageA, "dark");
    expect(yesNo).not.toBeNull();
    await expectOpponentWaiting(pageB);
    await pageA.getByTestId("decision").getByRole("button", { name: "No", exact: true }).click();
    await expect(pageA.getByTestId("decision")).toHaveCount(0);
    await expect(pageA.getByTestId("match-table")).not.toHaveAttribute("inert", "");
    await expect(pageA.getByRole("region", { name: "Your Base" })).toContainText(
      "Clockwork Keeper",
    );

    // Round 1 -> Turn 2: play Scryer's Bloom (enters exhausted), then round to Turn 3.
    await finishRound(pageA, pageB, /Turn 2/);
    await playCardFromHand(pageA, "Scryer's Bloom", false);
    await expect(pageA.getByRole("region", { name: "Your Base" })).toContainText("Scryer's Bloom");
    await finishRound(pageA, pageB, /Turn 3/);

    // Turn 3: activate Scryer's Bloom (Predict 2), resolve the Chain, then both decisions.
    await pageA
      .getByRole("button", { name: /^Abilities of Scryer's Bloom/ })
      .first()
      .click();
    await pageA
      .getByRole("button", { name: /^Activate:/ })
      .first()
      .click();
    await resolveUntilDecision(pageA, pageB, "chooseObjects");

    let peek: ModalMetrics | null = null;
    for (const theme of OVERLAY_THEMES) {
      await setOverlayTheme(pageA, theme);
      peek = await expectDialogModal(pageA, {
        kind: "chooseObjects",
        passthrough: false,
        label: `Predict chooseObjects off-board ${theme}`,
      });
      expect(peek.offBoard).toBe(true);
      expect(peek.placement).toBe("center");
      expect(peek.fieldInert).toBe(true);
      expect(peek.scrim).not.toBe("rgba(0, 0, 0, 0)");
      await expect(pageA.getByTestId("decision")).toContainText(
        "Recycle any of the top 2 cards of your Main Deck.",
      );
      await testInfo.attach(`saved-desktop-chooseObjects-offboard-${theme}`, {
        body: await pageA.screenshot(),
        contentType: "image/png",
      });
    }
    await setOverlayTheme(pageA, "dark");
    expect(peek).not.toBeNull();
    await expectOpponentWaiting(pageB);

    const peekCards = pageA
      .getByTestId("decision")
      .getByRole("list", { name: "Looked cards" })
      .locator("li > button[aria-pressed]");
    await expect(peekCards).toHaveCount(2);
    for (let index = 0; index < 2; index += 1) await peekCards.nth(index).click();
    await expect(pageA.getByTestId("decision").getByTestId("objects-counter")).toHaveText(
      "2 of up to 2 chosen",
    );
    await pageA
      .getByTestId("decision")
      .getByRole("button", { name: "Confirm", exact: true })
      .click();

    await expect(pageA.getByTestId("decision")).toHaveAttribute("data-decision-kind", "orderItems");
    let order: ModalMetrics | null = null;
    for (const theme of OVERLAY_THEMES) {
      await setOverlayTheme(pageA, theme);
      order = await expectDialogModal(pageA, {
        kind: "orderItems",
        passthrough: false,
        label: `Predict orderItems ${theme}`,
      });
      expect(order.mainInert).toBe(false);
      await expect(pageA.getByTestId("decision")).toContainText("Put the items in order.");
      await testInfo.attach(`saved-desktop-orderItems-${theme}`, {
        body: await pageA.screenshot(),
        contentType: "image/png",
      });
    }
    await setOverlayTheme(pageA, "dark");
    expect(order).not.toBeNull();
    const rows = pageA.getByTestId("decision").locator("ol li");
    await expect(rows).toHaveCount(2);
    const before = await rows.allTextContents();
    await pageA
      .getByTestId("decision")
      .getByRole("button", { name: /^Move .* up$/ })
      .last()
      .click();
    const after = await rows.allTextContents();
    expect(after).not.toEqual(before);
    await expectOpponentWaiting(pageB);
    await pageA.getByTestId("decision").getByRole("button", { name: "Confirm order" }).click();
    await expect(pageA.getByTestId("decision")).toHaveCount(0);
    await expect(pageA.getByTestId("match-table")).not.toHaveAttribute("inert", "");
    await expect(pageA.getByTestId("match-table")).not.toHaveAttribute("aria-hidden", "true");
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

/** Ends p1's turn, then p2's, passing any open Chain, until p1 reaches the wanted turn. */
async function finishRound(pageA: Page, pageB: Page, turn: RegExp): Promise<void> {
  const end = pageA.getByRole("button", { name: /^End Turn/ });
  await expect(end).toBeVisible();
  await press(end, false);
  await expect
    .poll(async () => (await pageB.getByTestId("match-header").textContent()) ?? "")
    .toContain("Your turn");
  const endB = pageB.getByRole("button", { name: /^End Turn/ });
  await expect(endB).toBeEnabled();
  await press(endB, false);
  for (let step = 0; step < 16; step += 1) {
    const header = (await pageA.getByTestId("match-header").textContent()) ?? "";
    if (turn.test(header) && (await pageA.getByRole("button", { name: /^End Turn/ }).count()) > 0) {
      return;
    }
    for (const page of [pageA, pageB]) {
      if (await visible(page.getByTestId("response-dialog"))) {
        await page.getByTestId("response-pass").click();
        await page.waitForTimeout(150);
      }
      const action = page.getByTestId("chain-action");
      if ((await visible(action)) && (await action.isEnabled().catch(() => false))) {
        const text = (await action.textContent())?.trim();
        if (text === "Resolve" || text === "Pass") {
          await action.click();
          await page.waitForTimeout(200);
        }
      }
    }
    await pageA.waitForTimeout(150);
  }
  throw new Error(`Did not reach ${String(turn)}`);
}

/** Passes Priority on both seats until pageA shows a decision of `kind`. */
async function resolveUntilDecision(pageA: Page, pageB: Page, kind: string): Promise<void> {
  for (let step = 0; step < 16; step += 1) {
    if ((await pageA.getByTestId("decision").count()) > 0) {
      await expect(pageA.getByTestId("decision")).toHaveAttribute("data-decision-kind", kind);
      return;
    }
    for (const page of [pageA, pageB]) {
      if (await visible(page.getByTestId("response-dialog"))) {
        await page.getByTestId("response-pass").click();
        await page.waitForTimeout(150);
      }
      const action = page.getByTestId("chain-action");
      if ((await visible(action)) && (await action.isEnabled().catch(() => false))) {
        const text = (await action.textContent())?.trim();
        if (text === "Resolve" || text === "Pass") {
          await action.click();
          await page.waitForTimeout(250);
        }
      }
    }
    await pageA.waitForTimeout(150);
  }
  throw new Error(`No ${kind} decision appeared`);
}
