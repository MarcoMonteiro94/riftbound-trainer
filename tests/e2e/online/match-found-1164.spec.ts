/**
 * E2E #1164: modal "Match found" ao parear (Quick match Casual/Ranked e sala
 * por código), antes do setup. Dois browsers reais veem o modal, conferem os
 * jogadores/lendas/modo e entram na partida; se o oponente cai durante o modal,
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

async function startCasualQueue(page: Page, deck?: "starter:garen"): Promise<void> {
  await page.goto("/online");
  if (deck !== undefined) {
    await page.getByTestId("deck-change").click();
    await page.getByTestId(`deck-option-${deck.replace(":", "-")}`).click();
    await page.getByTestId("deck-use").click();
  }
  await page.getByTestId("quick-match").click();
  await expect
    .poll(async () => {
      if (/\/online\/room\/[A-Z2-9]{4,16}$/.test(page.url())) return true;
      return page
        .getByTestId("queue-status")
        .isVisible()
        .catch(() => false);
    })
    .toBe(true);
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

test("two browsers pair from Quick match, see Match found and enter setup", async ({ browser }) => {
  const contextA = await playerContext(browser);
  const contextB = await playerContext(browser);
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  try {
    await startCasualQueue(pageA);
    await startCasualQueue(pageB, "starter:garen");

    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    await expect(pageB).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    expect(pageA.url().split("/").at(-1)).toBe(pageB.url().split("/").at(-1));

    for (const page of [pageA, pageB]) {
      await expectModalA11y(page, "quick match casual");
      await expect(page.getByTestId("match-found-mode")).toHaveText("Casual");
      await expect(page.getByTestId("match-found-countdown")).toContainText(/5s|4s|3s|2s|1s/);
      await expect(page.getByTestId("match-found-avatar-you")).toBeVisible();
      await expect(page.getByTestId("match-found-avatar-opponent")).toBeVisible();
    }
    await expect(pageA.getByTestId("match-found-player-you")).toContainText("Annie - Dark Child");
    await expect(pageA.getByTestId("match-found-player-opponent")).toContainText(
      "Garen - Might of Demacia",
    );
    await expect(pageA.getByTestId("match-found-dialog")).not.toContainText(
      "Garen – Might of Demacia",
    );
    await expect(pageB.getByTestId("match-found-player-you")).toContainText(
      "Garen - Might of Demacia",
    );
    await expect(pageB.getByTestId("match-found-player-opponent")).toContainText(
      "Annie - Dark Child",
    );
    await expect(pageB.getByTestId("match-found-dialog")).not.toContainText("Annie – Dark Child");

    await expect(pageA.getByTestId("match-found-enter")).toBeEnabled();
    await pageB.getByTestId("match-found-enter").click();
    await expect(pageB.getByTestId("match-found-dialog")).toHaveCount(0);
    await expect(pageB.getByTestId("battlefield-pick")).toBeVisible();

    // A may enter by button or by the short countdown; either way setup appears.
    const enterA = pageA.getByTestId("match-found-enter");
    if (await enterA.isVisible().catch(() => false)) await enterA.click();
    await expect(pageA.getByTestId("match-found-dialog")).toHaveCount(0);
    await expect(pageA.getByTestId("battlefield-pick")).toBeVisible();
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
    await pageA.goto("/online");
    await pageA.getByTestId("open-private").click();
    await pageA.getByTestId("online-create-name").fill("Ana");
    await pageA.getByTestId("online-create").click();
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();

    await pageB.goto("/online");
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

test("ranked Quick match shows mode, both ratings and enters the match", async ({ browser }) => {
  const tokenA = signToken(randomUUID());
  const tokenB = signToken(randomUUID());
  const contextA = await playerContext(browser, { authToken: tokenA });
  const contextB = await playerContext(browser, { authToken: tokenB });
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  try {
    await pageA.goto("/online?mode=ranked");
    await pageA.getByTestId("quick-match").click();
    await expect(pageA.getByTestId("queue-status")).toContainText("Ranked");
    await pageB.goto("/online?mode=ranked");
    await pageB.getByTestId("quick-match").click();

    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    await expect(pageB).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    await expectModalA11y(pageA, "ranked");
    await expect(pageA.getByTestId("match-found-mode")).toHaveText("Ranked");
    await expect(pageA.getByTestId("match-found-rating-you")).toContainText("1500");
    await expect(pageA.getByTestId("match-found-rating-opponent")).toContainText("1500");
    await expect(pageB.getByTestId("match-found-rating-you")).toContainText("1500");
    await expect(pageB.getByTestId("match-found-rating-opponent")).toContainText("1500");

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
    await pageA.goto("/online");
    await pageA.getByTestId("open-private").click();
    await pageA.getByTestId("online-create-name").fill("Ana");
    await pageA.getByTestId("online-create").click();
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();

    await pageB.goto("/online");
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

test("reloading into the zero of the opponent's countdown keeps both in the match", async ({
  browser,
}) => {
  const contextA = await playerContext(browser);
  const contextB = await playerContext(browser);
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  try {
    await startCasualQueue(pageA);
    await startCasualQueue(pageB);
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    await expect(pageB).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    const roomUrl = pageA.url();
    const code = roomUrl.split("/").at(-1)!;
    await expect(pageA.getByTestId("match-found-dialog")).toBeVisible();
    await expect(pageB.getByTestId("match-found-dialog")).toBeVisible();

    // Como na matriz de viewports do modal, A recarrega e volta a ver o Match found.
    await pageA.evaluate((roomCode) => {
      window.localStorage.removeItem(`riftbound.online.matchFoundSeen.${roomCode}`);
    }, code);
    // A sai enquanto o contador de B ainda tem 2s: a tolerância da sala começa
    // antes do zero, e o zero de B acontece com A ausente.
    await expect(pageB.getByTestId("match-found-countdown")).toContainText(/Entering in 2s/);
    await pageA.goto("about:blank");

    await expect(pageB.getByTestId("match-found-countdown")).toContainText("0s");
    await expect(pageB.getByTestId("match-found-dialog")).toBeVisible();
    await expect(pageB).toHaveURL(/\/online\/room\//);

    // A volta dentro da tolerância: B entra sozinho e os dois chegam ao setup.
    await pageA.goto(roomUrl);
    await expect(pageA.getByTestId("match-found-dialog")).toBeVisible();
    await expect(pageB.getByTestId("match-found-dialog")).toHaveCount(0);
    await expect(pageB.getByTestId("battlefield-pick")).toBeVisible();
    await pageA.getByTestId("match-found-enter").click();
    await expect(pageA.getByTestId("battlefield-pick")).toBeVisible();
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test("countdown zero with the opponent still away returns to the queue only after the tolerance", async ({
  browser,
}) => {
  const contextA = await playerContext(browser);
  const contextB = await playerContext(browser);
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  try {
    await startCasualQueue(pageA);
    await startCasualQueue(pageB);
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    await expect(pageB).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    await expect(pageB.getByTestId("match-found-dialog")).toBeVisible();

    await expect(pageB.getByTestId("match-found-countdown")).toContainText(/Entering in 2s/);
    await pageA.close();

    await expect(pageB.getByTestId("match-found-countdown")).toContainText("0s");
    const zeroAt = Date.now();
    await expect(pageB.getByTestId("match-found-dialog")).toBeVisible();
    await expect(pageB).toHaveURL(/\/online\?notice=opponent-left&mode=casual$/);
    expect(Date.now() - zeroAt).toBeGreaterThan(500);
    await expect(pageB.getByTestId("online-hub-notice")).toContainText(
      "Your opponent left before the match started.",
    );
  } finally {
    await contextA.close().catch(() => undefined);
    await contextB.close();
  }
});

test("opponent leaving during the Match found modal returns the other player to the queue with a clear notice", async ({
  browser,
}) => {
  const contextA = await playerContext(browser);
  const contextB = await playerContext(browser);
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  try {
    await startCasualQueue(pageA);
    await startCasualQueue(pageB);
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    await expectModalA11y(pageA, "opponent-drop");
    await expect(pageB.getByTestId("match-found-dialog")).toBeVisible();

    await pageB.close();
    await expect(pageA).toHaveURL(/\/online\?notice=opponent-left&mode=casual$/, {
      timeout: 15_000,
    });
    await expect(pageA.getByTestId("online-hub-notice")).toContainText(
      "Your opponent left before the match started.",
    );
    await expect(pageA.getByTestId("queue-status")).toHaveText("Searching for a Casual opponent…");
    await expect(pageA.getByTestId("queue-panel")).toBeVisible();
    await pageA.getByTestId("queue-cancel").click();
    await expect(pageA.getByTestId("quick-match")).toBeVisible();
  } finally {
    await contextA.close();
    await contextB.close().catch(() => undefined);
  }
});
