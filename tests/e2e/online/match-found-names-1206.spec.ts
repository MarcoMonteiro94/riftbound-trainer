/**
 * E2E #1206: o modal Match found mostra o nome real de cada conta nos dois
 * cards (Casual, Ranked e sala privada), inclusive no subtítulo e na inicial
 * do avatar. Dois browsers reais logados, sem preencher nome no hub e sem
 * estado injetado; a sala privada cobre criação com nome pré-preenchido e
 * entrada direta pelo link do assento.
 */

import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { newAuthedContext, startOnlineFixture, type OnlineFixture } from "./fixture";

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture();
});

test.afterAll(async () => {
  await fixture?.stop();
});

test.use({ video: "on-first-retry", trace: "on-first-retry", screenshot: "only-on-failure" });

async function playerContext(
  browser: Browser,
  options: { readonly mobile?: boolean } = {},
): Promise<BrowserContext> {
  const context = await newAuthedContext(browser, {
    autoEnterMatch: false,
    viewport: options.mobile === true ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    ...(options.mobile === true ? { isMobile: true, hasTouch: true } : {}),
  });
  await context.addInitScript((wsUrl: string) => {
    (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
      wsUrl;
  }, fixture.wsUrl);
  return context;
}

async function openHub(page: Page, path = "/online"): Promise<string> {
  await page.goto(path);
  const name = (await page.getByTestId("account-name").textContent())?.trim() ?? "";
  expect(name, "signed-in account name").not.toBe("");
  expect(name, "signed-in account name").not.toBe("Player");
  return name;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function expectModalNames(
  page: Page,
  expected: { readonly you: string; readonly opponent: string; readonly mode: "Casual" | "Ranked" },
): Promise<void> {
  await expect(page.getByTestId("match-found-dialog")).toBeVisible();
  await expect(page.getByTestId("match-found-player-you").locator("h3")).toHaveText(expected.you);
  await expect(page.getByTestId("match-found-player-opponent").locator("h3")).toHaveText(
    expected.opponent,
  );
  await expect(page.getByTestId("match-found-dialog")).toContainText(
    `${expected.mode} match against ${expected.opponent}.`,
  );
  await expect(page.getByTestId("match-found-avatar-you")).toHaveAttribute(
    "aria-label",
    new RegExp(`^${escapeRegExp(expected.you)} avatar,`),
  );
  await expect(page.getByTestId("match-found-avatar-opponent")).toHaveAttribute(
    "aria-label",
    new RegExp(`^${escapeRegExp(expected.opponent)} avatar,`),
  );
  await expect(page.getByTestId("match-found-avatar-you").locator("span")).toHaveText(
    expected.you.slice(0, 1).toUpperCase(),
  );
  await expect(page.getByTestId("match-found-avatar-opponent").locator("span")).toHaveText(
    expected.opponent.slice(0, 1).toUpperCase(),
  );
}

async function expectNoOverflow(page: Page, label: string): Promise<void> {
  const metrics = await page.evaluate(() => {
    const dialog = document.querySelector<HTMLElement>('[data-testid="match-found-dialog"]')!;
    return {
      pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
      dialogOverflow: dialog.scrollWidth - dialog.clientWidth,
    };
  });
  expect(metrics, label).toEqual({ pageOverflow: 0, dialogOverflow: 0 });
}

test("Casual queue shows the real account names on both Match found cards", async ({
  browser,
}, testInfo) => {
  const contextA = await playerContext(browser);
  const contextB = await playerContext(browser);
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  try {
    const nameA = await openHub(pageA);
    const nameB = await openHub(pageB);
    expect(nameA).not.toBe(nameB);

    await pageA.getByTestId("quick-match").click();
    await pageB.getByTestId("quick-match").click();
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    await expect(pageB).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);

    await expectModalNames(pageA, { you: nameA, opponent: nameB, mode: "Casual" });
    await expectModalNames(pageB, { you: nameB, opponent: nameA, mode: "Casual" });
    await expectNoOverflow(pageA, "casual modal desktop");
    await testInfo.attach("casual-match-found-names", {
      body: await pageA.screenshot(),
      contentType: "image/png",
    });
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test("Ranked queue shows the real account names on both Match found cards", async ({
  browser,
}, testInfo) => {
  const contextA = await playerContext(browser);
  const contextB = await playerContext(browser);
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  try {
    const nameA = await openHub(pageA, "/online?mode=ranked");
    const nameB = await openHub(pageB, "/online?mode=ranked");
    expect(nameA).not.toBe(nameB);

    await pageA.getByTestId("quick-match").click();
    await pageB.getByTestId("quick-match").click();
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    await expect(pageB).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);

    await expect(pageA.getByTestId("match-found-mode")).toHaveText("Ranked");
    await expectModalNames(pageA, { you: nameA, opponent: nameB, mode: "Ranked" });
    await expectModalNames(pageB, { you: nameB, opponent: nameA, mode: "Ranked" });
    await expect(pageA.getByTestId("match-found-rating-you")).toContainText("1500");
    await expect(pageA.getByTestId("match-found-rating-opponent")).toContainText("1500");
    await expectNoOverflow(pageA, "ranked modal desktop");
    await testInfo.attach("ranked-match-found-names", {
      body: await pageA.screenshot(),
      contentType: "image/png",
    });
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test("private room modal shows the prefilled account names and the direct-link guest name", async ({
  browser,
}, testInfo) => {
  const contextA = await playerContext(browser);
  const contextB = await playerContext(browser, { mobile: true });
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  try {
    const nameA = await openHub(pageA);
    const nameB = await openHub(pageB);

    await pageA.getByTestId("open-private").click();
    await expect(pageA.getByTestId("online-create-name")).toHaveValue(nameA);
    await expect(pageA.getByTestId("online-join-name")).toHaveValue(nameA);
    await pageA.getByTestId("online-create").click();
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
    await expect(pageA.getByTestId("online-seat-p1").locator("strong")).toHaveText(nameA);

    await pageB.getByTestId("open-private").click();
    await expect(pageB.getByTestId("online-join-name")).toHaveValue(nameB);
    await pageB.goto(`/online/room/${code}`);
    await expect(pageB.getByTestId("online-lobby")).toBeVisible();
    await expect(pageB.getByTestId("online-seat-p2").locator("strong")).toHaveText(nameB);
    await expect(pageA.getByTestId("online-seat-p2").locator("strong")).toHaveText(nameB);

    await pageA.getByTestId("online-ready").click();
    await pageB.getByTestId("online-ready").tap();

    await expectModalNames(pageA, { you: nameA, opponent: nameB, mode: "Casual" });
    await expectModalNames(pageB, { you: nameB, opponent: nameA, mode: "Casual" });
    await expectNoOverflow(pageA, "private modal desktop");
    await expectNoOverflow(pageB, "private modal mobile");
    await testInfo.attach("private-match-found-names-desktop", {
      body: await pageA.screenshot(),
      contentType: "image/png",
    });
    await testInfo.attach("private-match-found-names-mobile", {
      body: await pageB.screenshot(),
      contentType: "image/png",
    });
  } finally {
    await contextA.close();
    await contextB.close();
  }
});
