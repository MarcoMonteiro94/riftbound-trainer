/**
 * E2E #1164/#1302: partida encontrada na mesa (fila) e modal "Match found" (sala
 * por código), antes do setup. Dois browsers reais conferem os
 * jogadores/lendas/modo e entram na partida; se o oponente cai antes do começo,
 * o assento que ficou volta à fila com aviso claro. Sem estado injetado.
 */

import { createHmac, randomUUID } from "node:crypto";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { newAuthedContext, startOnlineFixture, type OnlineFixture } from "./fixture";

const E2E_AUTH_SECRET = "e2e-match-found-secret";
let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture({
    env: { ONLINE_TEST_AUTH_SECRET: E2E_AUTH_SECRET },
  });
});

test.afterAll(async () => {
  await fixture?.stop();
});

test.use({ video: "on-first-retry", trace: "on-first-retry", screenshot: "only-on-failure" });

function signToken(accountId: string): string {
  const encoded = Buffer.from(accountId, "utf8").toString("base64url");
  const signature = createHmac("sha256", E2E_AUTH_SECRET).update(encoded).digest("hex");
  return `${encoded}.${signature}`;
}

async function playerContext(
  browser: Browser,
  options: {
    readonly width?: number;
    readonly height?: number;
    readonly mobile?: boolean;
    readonly authToken?: string;
  } = {},
): Promise<BrowserContext> {
  const context = await newAuthedContext(browser, {
    autoEnterMatch: false,
    viewport: { width: options.width ?? 1440, height: options.height ?? 900 },
    ...(options.mobile === true ? { isMobile: true, hasTouch: true } : {}),
  });
  await context.addInitScript(
    ({ wsUrl, authToken }) => {
      const w = window as unknown as {
        __RIFTBOUND_ONLINE_WS_URL__?: string;
        __RIFTBOUND_ONLINE_AUTH_TOKEN__?: string;
      };
      w.__RIFTBOUND_ONLINE_WS_URL__ = wsUrl;
      if (authToken !== undefined) w.__RIFTBOUND_ONLINE_AUTH_TOKEN__ = authToken;
    },
    { wsUrl: fixture.wsUrl, authToken: options.authToken },
  );
  return context;
}

async function startCasualQueue(page: Page, deck?: "garen"): Promise<void> {
  await page.goto("/online");
  if (deck !== undefined) {
    await page.getByTestId("play-you").getByRole("button", { name: "Change deck" }).click();
    await page.getByTestId(`deck-tile-${deck}`).click();
  }
  await page.getByTestId("play-go").click();
  await expect(page.getByTestId("search-name")).toBeVisible();
}

/** A queue match stays on the Play table: opponent, countdown and "Enter now" (#1302). */
async function expectFoundTable(page: Page, mode: "Casual" | "Ranked"): Promise<void> {
  await expect(page.getByTestId("play-announcement")).toContainText(
    `Match found. ${mode} match against`,
  );
  await expect(page.getByTestId("match-found-countdown")).toHaveText(/^[1-5]$/);
  await expect(page.getByTestId("match-found-enter")).toBeFocused();
  await expect(page.getByTestId("match-found-enter")).toBeEnabled();
  await expect(page.getByTestId("match-found-dialog")).toHaveCount(0);
  await expect(page).toHaveURL(/\/online(\?mode=ranked)?$/);
}

async function expectModalA11y(page: Page, label: string): Promise<void> {
  const dialog = page.getByTestId("match-found-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("role", "dialog");
  await expect(dialog).toHaveAttribute("aria-modal", "true");
  await expect(page.getByTestId("match-found-title")).toHaveText("Match found");
  const live = page.locator('[role="status"][aria-live="polite"]', {
    hasText: "Match found",
  });
  await expect(live).toHaveCount(1);
  await expect(page.getByTestId("match-found-enter")).toBeFocused();
  const audit = await page.evaluate((name) => {
    const dialog = document.querySelector<HTMLElement>('[data-testid="match-found-dialog"]')!;
    const enter = document.querySelector<HTMLButtonElement>('[data-testid="match-found-enter"]')!;
    const table = document.querySelector<HTMLElement>('[data-testid="match-table"]');
    const rect = dialog.getBoundingClientRect();
    const enterRect = enter.getBoundingClientRect();
    const centre = document.elementFromPoint(
      Math.round(rect.left + rect.width / 2),
      Math.round(rect.top + rect.height / 2),
    );
    const buttonHit = document.elementFromPoint(
      Math.round(enterRect.left + enterRect.width / 2),
      Math.round(enterRect.top + enterRect.height / 2),
    );
    return {
      label: name,
      dialogInside:
        rect.left >= -1 &&
        rect.top >= -1 &&
        rect.right <= window.innerWidth + 1 &&
        rect.bottom <= window.innerHeight + 1,
      enterInside:
        enterRect.left >= -1 &&
        enterRect.top >= -1 &&
        enterRect.right <= window.innerWidth + 1 &&
        enterRect.bottom <= window.innerHeight + 1,
      enterHeight: enterRect.height,
      enterWidth: enterRect.width,
      topmostCentre: dialog.contains(centre),
      topmostButton: dialog.contains(buttonHit),
      tableInert: table?.hasAttribute("inert") ?? null,
      tableAriaHidden: table?.getAttribute("aria-hidden") ?? null,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  }, label);
  expect(audit, label).toMatchObject({
    dialogInside: true,
    enterInside: true,
    topmostCentre: true,
    topmostButton: true,
    tableInert: true,
    tableAriaHidden: "true",
  });
  // O botão precisa de folga sobre 44px: em 360x740 o min-height exato media 43,99997px.
  expect(audit.enterHeight, `${label}: Enter match height`).toBeGreaterThanOrEqual(47.5);
  expect(audit.enterWidth, `${label}: Enter match width`).toBeGreaterThanOrEqual(44);
  expect(audit.overflow, `${label}: horizontal overflow`).toBeLessThanOrEqual(1);
}

test("two browsers pair from Find match, see the opponent on the table and enter setup", async ({
  browser,
}) => {
  const contextA = await playerContext(browser);
  const contextB = await playerContext(browser);
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  try {
    await startCasualQueue(pageA);
    await startCasualQueue(pageB, "garen");

    await Promise.all([expectFoundTable(pageA, "Casual"), expectFoundTable(pageB, "Casual")]);
    await expect(pageA.getByTestId("match-found-legend-opponent")).toHaveText("Garen");
    await expect(pageB.getByTestId("match-found-legend-opponent")).toHaveText("Annie");
    await expect(pageA.getByTestId("match-found-legend-art")).toBeVisible();

    await pageB.getByTestId("match-found-enter").click();
    await expect(pageB.getByTestId("battlefield-pick")).toBeVisible();
    // A não aperta nada: a contagem termina e entra sozinha.
    await expect(pageA.getByTestId("battlefield-pick")).toBeVisible({ timeout: 20_000 });
    expect(pageA.url().split("/").at(-1)).toBe(pageB.url().split("/").at(-1));
    await expect(pageA.getByTestId("match-found-dialog")).toHaveCount(0);
    await expect(pageA.getByTestId("match-table")).not.toHaveAttribute("inert", "");
    await expect(pageA.getByTestId("match-table")).not.toHaveAttribute("aria-hidden", "true");
    await pageA.getByTestId("battlefield-pick").locator("[data-battlefield-index]").first().click();
    await expect(pageB.getByTestId("match-table")).toHaveAttribute("data-seq", "1");
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test("private room by code shows Match found with both names/legends before setup", async ({
  browser,
}) => {
  const contextA = await playerContext(browser);
  const contextB = await playerContext(browser, { width: 390, height: 844, mobile: true });
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  try {
    await pageA.goto("/online?view=room");
    await pageA.getByTestId("open-private").click();
    await pageA.getByTestId("online-create-name").fill("Ana");
    await pageA.getByTestId("online-create").click();
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();

    await pageB.goto("/online?view=room");
    await pageB.getByTestId("open-private").click();
    await pageB.getByTestId("online-join-name").fill("Bia");
    await pageB.getByTestId("online-join-code").fill(code);
    await pageB.getByTestId("online-join").click();
    await expect(pageB).toHaveURL(new RegExp(`/online/room/${code}$`));
    await expect(pageB.getByTestId("online-lobby")).toBeVisible();

    await pageA.getByTestId("online-ready").click();
    await pageB.getByTestId("online-ready").click();

    for (const [page, label] of [
      [pageA, "private room desktop"],
      [pageB, "private room mobile"],
    ] as const) {
      await expectModalA11y(page, label);
      await expect(page.getByTestId("match-found-mode")).toHaveText("Casual");
      await expect(page.getByTestId("match-found-player-you")).toBeVisible();
      await expect(page.getByTestId("match-found-player-opponent")).toBeVisible();
    }
    await expect(pageA.getByTestId("match-found-player-you")).toContainText("Ana");
    await expect(pageA.getByTestId("match-found-player-opponent")).toContainText("Bia");
    await expect(pageB.getByTestId("match-found-player-you")).toContainText("Bia");
    await expect(pageB.getByTestId("match-found-player-opponent")).toContainText("Ana");
    await expect(pageA.getByTestId("match-found-legend-you")).toHaveText("Annie - Dark Child");
    await expect(pageA.getByTestId("match-found-legend-opponent")).toHaveText(
      "Garen - Might of Demacia",
    );

    await pageA.getByTestId("match-found-enter").click();
    await pageB.getByTestId("match-found-enter").tap();
    await expect(pageA.getByTestId("battlefield-pick")).toBeVisible();
    await expect(pageB.getByTestId("battlefield-pick")).toBeVisible();
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test("ranked Find match shows both ratings on the table and enters the match", async ({
  browser,
}) => {
  const tokenA = signToken(randomUUID());
  const tokenB = signToken(randomUUID());
  const contextA = await playerContext(browser, { authToken: tokenA });
  const contextB = await playerContext(browser, { authToken: tokenB });
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  try {
    await pageA.goto("/online?mode=ranked");
    await pageA.getByTestId("play-go").click();
    await expect(pageA.getByTestId("queue-status")).toContainText("Ranked");
    await pageB.goto("/online?mode=ranked");
    await pageB.getByTestId("play-go").click();

    await Promise.all([expectFoundTable(pageA, "Ranked"), expectFoundTable(pageB, "Ranked")]);
    await expect(pageA.getByTestId("match-found-legend-opponent")).toContainText("1,500");
    await expect(pageB.getByTestId("match-found-legend-opponent")).toContainText("1,500");

    await pageA.getByTestId("match-found-enter").click();
    await pageB.getByTestId("match-found-enter").click();
    await expect(pageA.getByTestId("battlefield-pick")).toBeVisible();
    await expect(pageB.getByTestId("battlefield-pick")).toBeVisible();
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test("Match found fits 1440x900, 390x844, 360x740 and 844x390 in dark and light", async ({
  browser,
}) => {
  const contextA = await playerContext(browser);
  const contextB = await playerContext(browser);
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  try {
    await pageA.goto("/online?view=room");
    await pageA.getByTestId("open-private").click();
    await pageA.getByTestId("online-create-name").fill("Ana");
    await pageA.getByTestId("online-create").click();
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();

    await pageB.goto("/online?view=room");
    await pageB.getByTestId("open-private").click();
    await pageB.getByTestId("online-join-name").fill("Bia");
    await pageB.getByTestId("online-join-code").fill(code);
    await pageB.getByTestId("online-join").click();
    await expect(pageB).toHaveURL(new RegExp(`/online/room/${code}$`));
    await expect(pageB.getByTestId("online-lobby")).toBeVisible();
    await pageA.getByTestId("online-ready").click();
    await pageB.getByTestId("online-ready").click();
    await expect(pageA.getByTestId("match-found-dialog")).toBeVisible();

    const combos = [
      { label: "1440x900", width: 1440, height: 900 },
      { label: "390x844", width: 390, height: 844 },
      { label: "360x740", width: 360, height: 740 },
      { label: "844x390", width: 844, height: 390 },
    ] as const;
    for (const theme of ["dark", "light"] as const) {
      for (const combo of combos) {
        await pageA.setViewportSize({ width: combo.width, height: combo.height });
        await pageA.evaluate(
          ({ nextTheme, roomCode }) => {
            window.localStorage.setItem("riftbound.theme", nextTheme);
            window.localStorage.removeItem(`riftbound.online.matchFoundSeen.${roomCode}`);
          },
          { nextTheme: theme, roomCode: code },
        );
        await pageA.reload();
        await expect(pageA.getByTestId("match-found-dialog")).toBeVisible();
        await expect(pageA.locator("html")).toHaveAttribute("data-theme", theme);
        await expectModalA11y(pageA, `${combo.label} ${theme}`);
        const textAudit = await pageA.evaluate(() => {
          const dialog = document.querySelector<HTMLElement>('[data-testid="match-found-dialog"]')!;
          const clipped = [...dialog.querySelectorAll<HTMLElement>("*")].filter((element) => {
            const style = getComputedStyle(element);
            return (
              element.scrollWidth > element.clientWidth + 1 &&
              style.overflow !== "visible" &&
              style.clipPath === "none"
            );
          });
          return {
            dialogOverflowX: dialog.scrollWidth - dialog.clientWidth,
            dialogOverflowY: dialog.scrollHeight - dialog.clientHeight,
            clipped: clipped.length,
          };
        });
        expect(textAudit, `${combo.label} ${theme}`).toEqual({
          dialogOverflowX: 0,
          dialogOverflowY: 0,
          clipped: 0,
        });
      }
    }

    await pageA.emulateMedia({ reducedMotion: "reduce" });
    const animations = await pageA.evaluate(() => {
      const dialog = document.querySelector<HTMLElement>('[data-testid="match-found-dialog"]')!;
      const layer = document.querySelector<HTMLElement>('[data-testid="match-found-layer"]')!;
      return {
        dialog: getComputedStyle(dialog).animationName,
        layer: getComputedStyle(layer).animationName,
      };
    });
    expect(animations).toEqual({ dialog: "none", layer: "none" });
    await pageA.emulateMedia({ reducedMotion: null });
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test("an opponent who drops and returns in time keeps both in the match", async ({ browser }) => {
  const contextA = await playerContext(browser);
  const contextB = await playerContext(browser);
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  try {
    await startCasualQueue(pageA);
    await startCasualQueue(pageB);
    await Promise.all([expectFoundTable(pageA, "Casual"), expectFoundTable(pageB, "Casual")]);

    await pageA.goto("about:blank");
    await expect(pageB.getByTestId("match-found-legend-opponent")).toHaveText("Lost connection");
    await expect(pageB.getByTestId("match-found-enter")).toHaveText("Waiting for them");
    await expect(pageB.getByTestId("match-found-enter")).toBeDisabled();

    // A volta por /online: a partida achada e não aberta abre direto, sem modal.
    await pageA.goto("/online");
    await expect(pageA.getByTestId("battlefield-pick")).toBeVisible();
    await expect(pageA.getByTestId("match-found-dialog")).toHaveCount(0);
    await expect(pageB.getByTestId("battlefield-pick")).toBeVisible({ timeout: 20_000 });
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test("an opponent who leaves before the start puts you back in the queue with a clear notice", async ({
  browser,
}) => {
  const contextA = await playerContext(browser);
  const contextB = await playerContext(browser);
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  try {
    await startCasualQueue(pageA);
    await startCasualQueue(pageB);
    await expectFoundTable(pageA, "Casual");

    await pageB.close();
    await expect(pageA.getByTestId("match-found-enter")).toHaveText("Waiting for them");
    const droppedAt = Date.now();
    await expect(pageA.getByTestId("play-notice")).toContainText(
      "left before the start. Searching again.",
      { timeout: 15_000 },
    );
    // A tolerância não é pulada: a volta à fila não é imediata.
    expect(Date.now() - droppedAt).toBeGreaterThan(500);
    await expect(pageA.getByTestId("queue-status")).toHaveText("Searching for a Casual opponent…");
    await expect(pageA).toHaveURL(/\/online$/);
    await pageA.getByTestId("queue-cancel").click();
    await expect(pageA.getByTestId("play-go")).toBeVisible();
  } finally {
    await contextA.close();
    await contextB.close().catch(() => undefined);
  }
});
