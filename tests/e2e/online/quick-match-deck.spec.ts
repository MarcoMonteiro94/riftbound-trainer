/**
 * E2E #976/#977: Quick match no hub permite escolher o deck antes de entrar na
 * fila (1440x900 e 390x844). Cada assento entra com o deck escolhido no
 * próprio ticket; sem escolha cai no Annie. Os frames WS de cada assento são
 * varridos para garantir que mãos ocultas só trafegam como placeholders.
 */

import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { STARTER_DECKS } from "../../../src/lib/sim/cards";
import { newAuthedContext, startOnlineFixture, type OnlineFixture } from "./fixture";

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture();
});

test.afterAll(async () => {
  await fixture.stop();
});

test.use({
  video: "on",
  trace: "on",
  screenshot: "on",
});

const DESKTOP = { viewport: { width: 1440, height: 900 } } as const;
const MOBILE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } as const;

const starter = (id: "annie" | "garen") => {
  const deck = STARTER_DECKS.find((candidate) => candidate.id === id)!;
  return {
    legend: deck.legend,
    champion: deck.champion,
    mainDeck: new Set(deck.mainDeck.map((entry) => entry.name)),
    battlefields: deck.battlefields,
  };
};
const ANNIE = starter("annie");
const GAREN = starter("garen");

interface FrameRecorder {
  readonly frames: string[];
  readonly socketUrls: string[];
}

function recordFrames(page: Page): FrameRecorder {
  const recorder: FrameRecorder = { frames: [], socketUrls: [] };
  page.on("websocket", (socket) => {
    recorder.socketUrls.push(socket.url());
    socket.on("framereceived", (frame) => {
      const payload = frame.payload;
      recorder.frames.push(typeof payload === "string" ? payload : String(payload));
    });
  });
  return recorder;
}

interface FrameView {
  readonly cards?: Record<string, { defId?: string }>;
  readonly players?: Record<string, { hand?: string[] }>;
}

function viewMessages(recorder: FrameRecorder): FrameView[] {
  const views: FrameView[] = [];
  for (const frame of recorder.frames) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(frame);
    } catch {
      continue;
    }
    const message = parsed as {
      type?: string;
      snapshot?: { view?: FrameView };
      view?: FrameView;
    };
    if (
      message.type !== "welcome" &&
      message.type !== "matchStart" &&
      message.type !== "state" &&
      message.type !== "room" &&
      message.type !== "presence"
    ) {
      continue;
    }
    const view = message.snapshot?.view ?? message.view;
    if (view !== undefined) views.push(view);
  }
  return views;
}

function expectHiddenHands(recorder: FrameRecorder, seat: "p1" | "p2"): void {
  expect(recorder.socketUrls.some((url) => url.includes(`:${fixture.port}`))).toBe(true);
  expect(recorder.frames.length, `${seat} received WS frames`).toBeGreaterThan(0);
  const other = seat === "p1" ? "p2" : "p1";
  const views = viewMessages(recorder);
  expect(views.length, `${seat} received view frames`).toBeGreaterThan(0);
  for (const view of views) {
    for (const cardId of view.players?.[other]?.hand ?? []) {
      expect(cardId.startsWith("?"), `${seat} sees opponent real card id ${cardId}`).toBe(true);
      expect(view.cards?.[cardId]?.defId, `${seat} sees opponent hand def`).toBe("__hidden__");
    }
    for (const [cardId, card] of Object.entries(view.cards ?? {})) {
      if (cardId.startsWith("?")) expect(card.defId).toBe("__hidden__");
    }
  }
}

function expectNoLeakedNames(
  recorder: FrameRecorder,
  forbidden: ReadonlySet<string>,
  seat: "p1" | "p2",
): void {
  for (const frame of recorder.frames) {
    for (const name of forbidden) {
      expect(frame, `${seat} frame leaked hidden card ${name}`).not.toContain(name);
    }
  }
}

/** Main Deck names that stay hidden from the opponent (the champion is public in the setup). */
function hiddenNames(deck: ReturnType<typeof starter>): Set<string> {
  const names = new Set([...deck.mainDeck].filter((name) => name !== deck.champion));
  for (const name of deck.mainDeck) {
    if (ANNIE.mainDeck.has(name) && GAREN.mainDeck.has(name)) names.delete(name);
  }
  return names;
}

async function expectDeckSelector(page: Page, label: string): Promise<void> {
  const summary = page.getByTestId("deck-summary");
  await expect(summary, `${label}: deck summary`).toBeVisible();
  await expect(page.getByTestId("selected-deck-name"), `${label}: default deck`).toHaveText(
    "Annie – Dark Child",
  );
  const change = page.getByTestId("deck-change");
  await expect(change, `${label}: change deck`).toBeVisible();
  await expect(change, `${label}: change deck accessible name`).toHaveAttribute(
    "aria-label",
    "Change deck",
  );
  const box = await change.boundingBox();
  expect(box, `${label}: change deck box`).not.toBeNull();
  expect(box!.height, `${label}: change deck touch height`).toBeGreaterThanOrEqual(44);
  expect(box!.width, `${label}: change deck width`).toBeGreaterThanOrEqual(44);
  expect(box!.x, `${label}: deck starts on screen`).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width, `${label}: deck ends on screen`).toBeLessThanOrEqual(
    page.viewportSize()!.width,
  );
  await change.click();
  const picker = page.getByTestId("deck-picker");
  await expect(picker, `${label}: deck picker`).toBeVisible();
  const options = picker.getByRole("radio");
  const values = await options.evaluateAll((nodes) =>
    nodes.map((node) => ({
      testId: node.getAttribute("data-testid") ?? "",
      text: node.textContent ?? "",
      checked: node.getAttribute("aria-checked"),
    })),
  );
  expect(
    values.map((option) => option.testId),
    `${label}: starters listed`,
  ).toEqual(expect.arrayContaining(["deck-option-starter-annie", "deck-option-starter-garen"]));
  for (const option of values) {
    expect(option.testId, `${label}: option testid`).toMatch(/^deck-option-(starter|saved)-/);
    expect(option.text, `${label}: option legality`).toMatch(/Legal|Not legal/);
  }
  const firstBox = await options.first().boundingBox();
  expect(firstBox, `${label}: option box`).not.toBeNull();
  expect(firstBox!.height, `${label}: option touch height`).toBeGreaterThanOrEqual(44);
  expect(firstBox!.width, `${label}: option width`).toBeGreaterThanOrEqual(44);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow, `${label}: horizontal overflow`).toBeLessThanOrEqual(0);
  await page.getByTestId("deck-cancel").click();
  await expect(picker).toHaveCount(0);
}

async function chooseDeck(page: Page, value: string, mobile = false): Promise<void> {
  const slug = value.replace(/[^a-z0-9]+/gi, "-").toLowerCase();
  const change = page.getByTestId("deck-change");
  if (mobile) await change.scrollIntoViewIfNeeded();
  if (mobile) await change.tap();
  else await change.click();
  const option = page.getByTestId(`deck-option-${slug}`);
  await expect(option).toBeVisible();
  if (mobile) await option.tap();
  else await option.click();
  const use = page.getByTestId("deck-use");
  if (mobile) await use.tap();
  else await use.click();
  await expect(page.getByTestId("selected-deck-name")).toHaveText(
    value === "starter:garen" ? "Garen – Might of Demacia" : "Annie – Dark Child",
  );
}

async function startQuickMatch(page: Page, mobile: boolean): Promise<void> {
  const button = page.getByTestId("quick-match");
  await button.scrollIntoViewIfNeeded();
  if (mobile) await button.tap();
  else await button.click();
  await expect(page.getByTestId("queue-status")).toBeVisible();
}

const visible = (locator: Locator) => locator.isVisible().catch(() => false);

async function advanceSetup(page: Page, mobile: boolean): Promise<void> {
  const press = async (locator: Locator) => {
    if (mobile) await locator.tap();
    else await locator.click();
  };
  const pick = page.getByTestId("battlefield-pick");
  if (await visible(pick)) {
    await press(pick.locator("[data-battlefield-index]").first());
  }
  const toss = page.getByTestId("turn-order-pick");
  if (await visible(toss)) {
    await press(toss.getByRole("button", { name: "Go first" }));
  }
  const mulligan = page.getByTestId("mulligan");
  if (await visible(mulligan)) {
    await press(mulligan.getByRole("button", { name: "Keep hand" }));
  }
  const ready = page.getByTestId("ready-to-start");
  if (await visible(ready)) {
    const start = ready.getByRole("button", { name: "Start game" });
    if ((await visible(start)) && (await start.isEnabled().catch(() => false))) await press(start);
  }
}

async function passInteractiveSetup(
  players: readonly { readonly page: Page; readonly mobile: boolean }[],
): Promise<void> {
  for (let step = 0; step < 60; step += 1) {
    const done = await Promise.all(
      players.map(async ({ page }) =>
        page
          .getByTestId("match-header")
          .getByText(/^Turn \d/)
          .isVisible()
          .catch(() => false),
      ),
    );
    if (done.every(Boolean)) return;
    for (const { page, mobile } of players) await advanceSetup(page, mobile);
    await players[0]!.page.waitForTimeout(120);
  }
  throw new Error("Interactive setup did not finish");
}

async function handCardNames(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll('[data-area="hand"] button[aria-label^="Select "]')].map(
      (node) => {
        const label = node.getAttribute("aria-label") ?? "";
        return label.replace(/^Select /, "").split(",")[0] ?? "";
      },
    ),
  );
}

async function expectSetupForDeck(
  page: Page,
  deck: ReturnType<typeof starter>,
  other: ReturnType<typeof starter>,
): Promise<void> {
  const pick = page.getByTestId("battlefield-pick");
  await expect(pick).toBeVisible();
  const choices = pick.locator("button[data-battlefield-index]");
  await expect(choices).toHaveCount(deck.battlefields.length);
  for (const battlefield of deck.battlefields) {
    await expect(choices.filter({ hasText: battlefield })).toHaveCount(1);
  }
  for (const battlefield of other.battlefields) {
    await expect(choices.filter({ hasText: battlefield })).toHaveCount(0);
  }
  const identities = page.getByRole("group", { name: "Legends and Champions" });
  await expect(identities).toContainText(deck.legend);
  await expect(identities).toContainText(deck.champion);
}

async function expectHandFromDeck(page: Page, deck: ReturnType<typeof starter>): Promise<void> {
  const names = await handCardNames(page);
  expect(names.length, "hand has cards").toBeGreaterThan(0);
  for (const name of names) {
    expect(deck.mainDeck.has(name), `hand card ${name} belongs to the chosen deck`).toBe(true);
  }
}

test("both players choose Garen at 1440x900 and 390x844 and start with that deck", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const contextA: BrowserContext = await newAuthedContext(browser, { ...DESKTOP });
  const contextB: BrowserContext = await newAuthedContext(browser, {
    ...MOBILE,
    deviceScaleFactor: 2,
  });
  try {
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    const framesA = recordFrames(pageA);
    const framesB = recordFrames(pageB);

    await Promise.all([pageA.goto("/online"), pageB.goto("/online")]);
    await expectDeckSelector(pageA, "desktop");
    await expectDeckSelector(pageB, "mobile");
    await chooseDeck(pageA, "starter:garen");
    await chooseDeck(pageB, "starter:garen", true);
    await testInfo.attach("hub-deck-desktop", {
      body: await pageA.screenshot(),
      contentType: "image/png",
    });
    await testInfo.attach("hub-deck-mobile", {
      body: await pageB.screenshot(),
      contentType: "image/png",
    });

    await startQuickMatch(pageA, false);
    await startQuickMatch(pageB, true);
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    await expect(pageB).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    expect(pageA.url().split("/").at(-1)).toBe(pageB.url().split("/").at(-1));
    await expect(pageA.getByTestId("match-table")).toBeVisible();
    await expect(pageB.getByTestId("match-table")).toBeVisible();
    await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seat", "p1");
    await expect(pageB.getByTestId("match-table")).toHaveAttribute("data-seat", "p2");

    await expectSetupForDeck(pageA, GAREN, ANNIE);
    await expectSetupForDeck(pageB, GAREN, ANNIE);
    await expect(pageA.getByRole("group", { name: "Legends and Champions" })).not.toContainText(
      "Annie - Dark Child",
    );
    await expect(pageB.getByRole("group", { name: "Legends and Champions" })).not.toContainText(
      "Annie - Dark Child",
    );
    await testInfo.attach("setup-garen-desktop", {
      body: await pageA.screenshot(),
      contentType: "image/png",
    });
    await testInfo.attach("setup-garen-mobile", {
      body: await pageB.screenshot(),
      contentType: "image/png",
    });

    await passInteractiveSetup([
      { page: pageA, mobile: false },
      { page: pageB, mobile: true },
    ]);
    await expect(pageA.getByTestId("match-header")).toContainText(/Turn \d/);
    await expect(pageB.getByTestId("match-header")).toContainText(/Turn \d/);
    await expectHandFromDeck(pageA, GAREN);
    await expectHandFromDeck(pageB, GAREN);
    await expect(pageA.locator('[data-area="you"]')).not.toContainText("Annie - Dark Child");
    await expect(pageB.locator('[data-area="you"]')).not.toContainText("Annie - Dark Child");

    expectHiddenHands(framesA, "p1");
    expectHiddenHands(framesB, "p2");
    await testInfo.attach("turn1-garen", {
      body: await pageA.screenshot(),
      contentType: "image/png",
    });
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test("without a choice Annie is the fallback while the other seat keeps its chosen Garen deck", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const contextA: BrowserContext = await newAuthedContext(browser, { ...DESKTOP });
  const contextB: BrowserContext = await newAuthedContext(browser, {
    ...MOBILE,
    deviceScaleFactor: 2,
  });
  try {
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    const framesA = recordFrames(pageA);
    const framesB = recordFrames(pageB);

    await Promise.all([pageA.goto("/online"), pageB.goto("/online")]);
    await expectDeckSelector(pageA, "desktop-default");
    await expectDeckSelector(pageB, "mobile-choice");
    await chooseDeck(pageB, "starter:garen", true);

    await startQuickMatch(pageA, false);
    await startQuickMatch(pageB, true);
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    await expect(pageB).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    expect(pageA.url().split("/").at(-1)).toBe(pageB.url().split("/").at(-1));
    await expect(pageA.getByTestId("match-table")).toBeVisible();
    await expect(pageB.getByTestId("match-table")).toBeVisible();

    await expectSetupForDeck(pageA, ANNIE, GAREN);
    await expectSetupForDeck(pageB, GAREN, ANNIE);
    await expect(
      pageA.locator('[data-area="you"]').getByRole("img", { name: /^Annie - Dark Child,/ }),
    ).toBeVisible();
    await expect(
      pageB.locator('[data-area="you"]').getByRole("img", { name: /^Garen - Might of Demacia,/ }),
    ).toBeVisible();
    await testInfo.attach("setup-annie-vs-garen", {
      body: await pageA.screenshot(),
      contentType: "image/png",
    });

    await passInteractiveSetup([
      { page: pageA, mobile: false },
      { page: pageB, mobile: true },
    ]);
    await expectHandFromDeck(pageA, ANNIE);
    await expectHandFromDeck(pageB, GAREN);
    for (const name of await handCardNames(pageA)) {
      expect(GAREN.mainDeck.has(name), `p1 (Annie) got Garen card ${name}`).toBe(false);
    }
    for (const name of await handCardNames(pageB)) {
      expect(ANNIE.mainDeck.has(name), `p2 (Garen) got Annie card ${name}`).toBe(false);
    }

    expectHiddenHands(framesA, "p1");
    expectHiddenHands(framesB, "p2");
    expectNoLeakedNames(framesA, hiddenNames(GAREN), "p1");
    expectNoLeakedNames(framesB, hiddenNames(ANNIE), "p2");
  } finally {
    await contextA.close();
    await contextB.close();
  }
});
