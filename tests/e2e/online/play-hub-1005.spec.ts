/**
 * E2E #1005: hub /online com a Opção A (Match Finder) do craft #996 — guest
 * home, deck picker, Ranked bloqueado como guest, fila Casual (status ao vivo,
 * timer, Hide/Show, Cancel), erro com Retry, paridade de duas abas, sala
 * privada/código/convite/watch e medidas de mobile/paisagem/alvos.
 */

import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import {
  startOnlineFixture,
  openPrivateRoom,
  openRoomOptions,
  type OnlineFixture,
} from "./fixture";

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture();
});

test.afterAll(async () => {
  await fixture.stop();
});

test.use({ video: "on", trace: "on", screenshot: "on" });

const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 },
  { name: "small", width: 360, height: 740 },
  { name: "landscape", width: 844, height: 390 },
] as const;

async function overflowOf(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

async function auditTouchTargets(page: Page, label: string): Promise<number> {
  const result = await page.evaluate(() => {
    const root = document.querySelector("main");
    const controls: { name: string; w: number; h: number }[] = [];
    if (root === null) return controls;
    const interactive = 'button, a[href], input, select, [role="button"], [role="radio"]';
    for (const element of root.querySelectorAll<HTMLElement>(interactive)) {
      if (!element.checkVisibility()) continue;
      const style = getComputedStyle(element);
      if (style.display === "none" || style.visibility === "hidden") continue;
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      controls.push({
        name: (
          element.getAttribute("data-testid") ??
          element.getAttribute("aria-label") ??
          element.textContent ??
          ""
        )
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 50),
        w: Math.round(rect.width * 100) / 100,
        h: Math.round(rect.height * 100) / 100,
      });
    }
    return controls;
  });
  for (const control of result) {
    expect(control.w, `${label}: ${control.name} width < 44`).toBeGreaterThanOrEqual(44);
    expect(control.h, `${label}: ${control.name} height < 44`).toBeGreaterThanOrEqual(44);
  }
  return result.length;
}

for (const viewport of VIEWPORTS) {
  test(`guest home and ranked gate at ${viewport.name} (${viewport.width}x${viewport.height})`, async ({
    browser,
  }, testInfo) => {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
    });
    try {
      const page = await context.newPage();
      await page.goto("/online");

      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Play online");
      await expect(page.getByTestId("selected-deck-name")).toHaveText("Annie – Dark Child");
      await expect(page.getByTestId("mode-casual")).toHaveAttribute("aria-checked", "true");
      await expect(page.getByTestId("mode-ranked")).toBeVisible();
      await expect(page.getByTestId("quick-match")).toContainText("Find Casual match");
      await expect(page.getByText("Casual needs no account")).toBeVisible();
      await expect(page.getByTestId("account-signin")).toHaveAttribute("href", "/login");
      await expect(page.getByTestId("join-code-inline")).toBeVisible();
      await expect(page.getByTestId("watch-room-code-input")).toBeVisible();
      expect(await overflowOf(page), `${viewport.name}: horizontal overflow`).toBeLessThanOrEqual(
        0,
      );

      const ctaBox = await page.getByTestId("quick-match").boundingBox();
      expect(ctaBox, `${viewport.name}: CTA box`).not.toBeNull();
      if (viewport.name === "mobile" || viewport.name === "small") {
        expect(
          ctaBox!.y + ctaBox!.height,
          `${viewport.name}: CTA below first fold`,
        ).toBeLessThanOrEqual(viewport.height);
      }

      const targets = await auditTouchTargets(page, `${viewport.name} home`);
      expect(targets, `${viewport.name}: interactive controls`).toBeGreaterThan(3);

      if (viewport.name === "desktop") {
        await expect(
          page.getByTestId("site-sidebar").getByRole("link", { name: "Play", exact: true }),
        ).toHaveAttribute("aria-current", "page");
      }

      // Deck picker inline: opens, lists starters, applies Garen, cancels back.
      await page.getByTestId("deck-change").click();
      await expect(page.getByTestId("deck-picker")).toBeVisible();
      await expect(page.getByTestId("deck-option-starter-annie")).toHaveAttribute(
        "aria-checked",
        "true",
      );
      await page.getByTestId("deck-option-starter-garen").click();
      await page.getByTestId("deck-use").click();
      await expect(page.getByTestId("deck-picker")).toHaveCount(0);
      await expect(page.getByTestId("selected-deck-name")).toHaveText("Garen – Might of Demacia");
      expect(
        await overflowOf(page),
        `${viewport.name}: picker closed overflow`,
      ).toBeLessThanOrEqual(0);

      // Ranked is always visible; as guest it explains the account need without a dead end.
      await page.getByTestId("mode-ranked").click();
      await expect(page.getByTestId("ranked-locked")).toContainText("Ranked needs an account");
      await expect(page.getByTestId("ranked-locked")).toContainText(
        "Ranked uses your account and rating. Sign in to play Ranked — Casual works without an account.",
      );
      await expect(page.getByTestId("signin-ranked")).toHaveAttribute("href", "/login");
      expect(await page.getByTestId("quick-match").count()).toBe(0);
      await page.getByTestId("play-casual").click();
      await expect(page.getByTestId("mode-casual")).toHaveAttribute("aria-checked", "true");
      await expect(page.getByTestId("mode-casual")).toBeFocused();
      await expect(page.getByTestId("quick-match")).toBeVisible();

      for (const theme of ["light", "dark"] as const) {
        await page.evaluate(
          (next) => document.documentElement.setAttribute("data-theme", next),
          theme,
        );
        expect(await overflowOf(page), `${viewport.name} ${theme}: overflow`).toBeLessThanOrEqual(
          0,
        );
      }
      await testInfo.attach(`hub-${viewport.name}`, {
        body: await page.screenshot({ fullPage: true }),
        contentType: "image/png",
      });
    } finally {
      await context.close();
    }
  });
}

test("casual queue: live status, timer, Hide/Show in flow and Cancel search", async ({
  browser,
}, testInfo) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const page = await context.newPage();
    await page.goto("/online");
    await page.getByTestId("quick-match").click();

    const status = page.getByTestId("queue-status");
    await expect(status).toHaveText("Searching for a Casual opponent…");
    await expect(status).toHaveAttribute("role", "status");
    await expect(status).toHaveAttribute("aria-live", "polite");
    await expect(status).toHaveAttribute("aria-atomic", "true");
    await expect(page.getByTestId("queue-timer")).toHaveAttribute("role", "timer");
    await expect(page.getByTestId("queue-timer")).toHaveAttribute(
      "aria-label",
      /^Elapsed \d+:\d{2}$/,
    );
    const before = await page.getByTestId("queue-timer").getAttribute("aria-label");
    await page.waitForTimeout(1150);
    const after = await page.getByTestId("queue-timer").getAttribute("aria-label");
    expect(after, "timer advances while searching").not.toBe(before);
    expect(
      await page
        .getByTestId("queue-status")
        .evaluate((node) => node.contains(document.querySelector('[role="timer"]'))),
    ).toBe(false);
    await expect(page.getByText("Usually under a minute.")).toBeVisible();
    await expect(page.getByTestId("queue-panel")).toContainText(
      "Cancel search to change your deck or mode.",
    );

    await page.getByTestId("queue-hide").click();
    await expect(page.getByTestId("queue-bar")).toBeVisible();
    await expect(page.getByTestId("find-panel")).toHaveCount(0);
    await expect(page.getByTestId("queue-status")).toHaveText("Searching for a Casual opponent…");
    await expect(page.getByText("Casual · No rating")).toBeVisible();
    await expect(page.getByTestId("queue-show")).toBeFocused();
    await expect(page.getByTestId("open-private")).toBeVisible();
    await testInfo.attach("hub-queue-hidden", {
      body: await page.screenshot(),
      contentType: "image/png",
    });

    await page.getByTestId("queue-show").click();
    await expect(page.getByTestId("queue-panel")).toBeVisible();
    await expect(page.getByTestId("queue-hide")).toBeFocused();

    await page.getByTestId("queue-cancel").click();
    await expect(page.getByTestId("quick-match")).toBeVisible();
    await expect(page.getByTestId("online-hub-notice")).toHaveText("Search cancelled.");
    await expect(page.getByTestId("queue-error")).toHaveCount(0);
    await expect(page).toHaveURL(/\/online$/);
  } finally {
    await context.close();
  }
});

test("two contexts pair from Find Casual match and land in the room", async ({ browser }) => {
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    const pageA = await desktop.newPage();
    const pageB = await mobile.newPage();
    await Promise.all([pageA.goto("/online"), pageB.goto("/online")]);
    await pageA.getByTestId("quick-match").click();
    await expect(pageA.getByTestId("queue-status")).toBeVisible();
    await pageB.getByTestId("quick-match").tap();
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    await expect(pageB).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    expect(pageA.url().split("/").at(-1)).toBe(pageB.url().split("/").at(-1));
    await expect(pageA.getByTestId("match-table")).toBeVisible();
    await expect(pageB.getByTestId("match-table")).toBeVisible();
  } finally {
    await desktop.close();
    await mobile.close();
  }
});

test("network error keeps deck and mode and Retry starts the search again", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const page = await context.newPage();
    await page.addInitScript(() => {
      (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
        "ws://127.0.0.1:1/ws";
    });
    await page.goto("/online");
    await page.getByTestId("mode-casual").click();
    await page.getByTestId("quick-match").click();
    const alert = page.getByTestId("queue-error");
    await expect(alert).toHaveText(
      /Could not reach the game server.*Check your connection and try again\./,
    );
    await expect(alert).toHaveAttribute("role", "alert");
    await expect(page.getByTestId("selected-deck-name")).toHaveText("Annie – Dark Child");
    await expect(page.getByTestId("mode-casual")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByText("Your deck and mode are kept.")).toBeVisible();

    await page.evaluate((url) => {
      (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
        url;
    }, fixture.wsUrl);
    await page.getByTestId("retry-match").click();
    await expect(page.getByTestId("queue-status")).toHaveText("Searching for a Casual opponent…");
    await page.getByTestId("queue-cancel").click();
    await expect(page.getByTestId("quick-match")).toBeVisible();
  } finally {
    await context.close();
  }
});

test("private room create, copy invite, join by code, invalid code errors and watch", async ({
  browser,
}, testInfo) => {
  const contextA = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const contextB = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const contextC = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    const pageC = await contextC.newPage();

    await pageA.goto("/online");
    await openPrivateRoom(pageA);
    await expect(pageA.getByRole("heading", { level: 1 })).toHaveText("Private room");
    await pageA.getByTestId("online-join").click();
    await expect(pageA.getByTestId("join-error")).toHaveText(
      "Enter a room code (4–16 uppercase letters and digits).",
    );
    await expect(pageA.getByTestId("online-join-code")).toBeFocused();
    await expect(pageA.getByTestId("online-join-code")).toHaveAttribute("aria-invalid", "true");

    await pageA.getByTestId("online-create-name").fill("Ana");
    await openRoomOptions(pageA);
    await pageA.getByTestId("online-seed").fill("7");
    await pageA.getByTestId("online-create").click();
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
    await expect(pageA.getByTestId("online-lobby")).toBeVisible();

    await pageA.getByTestId("online-copy-invite").click();
    await expect(pageA.getByTestId("online-copy-invite")).toHaveText("Link copied");
    const copied = await pageA.evaluate(() => navigator.clipboard.readText());
    expect(copied).toContain(`/online/room/${code}`);

    await pageB.goto("/online");
    await openPrivateRoom(pageB);
    await pageB.getByTestId("online-join-name").fill("Bia");
    await pageB.getByTestId("online-join-code").fill("ABC");
    await pageB.getByTestId("online-join").click();
    await expect(pageB.getByTestId("join-error")).toHaveText(
      "Enter a room code (4–16 uppercase letters and digits).",
    );
    await expect(pageB.getByTestId("online-join-code")).toBeFocused();
    await pageB.getByTestId("online-join-code").fill(code);
    await pageB.getByTestId("online-join").click();
    await expect(pageB).toHaveURL(new RegExp(`/online/room/${code}$`));
    await expect(pageB.getByTestId("online-lobby")).toBeVisible();
    await expect(pageA.getByTestId("online-seat-p2")).toContainText("Bia");

    await pageC.goto("/online");
    await pageC.getByTestId("join-room-inline").click();
    await expect(pageC.getByTestId("join-error-inline")).toHaveText(
      "Enter a room code (4–16 uppercase letters and digits).",
    );
    await expect(pageC.getByTestId("join-code-inline")).toBeFocused();
    await pageC.getByTestId("watch-room").click();
    await expect(pageC.getByTestId("watch-entry-error")).toHaveText(
      "Enter a room code (4–16 uppercase letters and digits).",
    );
    await expect(pageC.getByTestId("watch-room-code-input")).toBeFocused();
    await pageC.getByTestId("watch-room-code-input").fill(code);
    await pageC.getByTestId("watch-room").click();
    await expect(pageC).toHaveURL(new RegExp(`/online/watch/${code}$`));
    await expect(pageC.getByTestId("online-watch-lobby")).toBeVisible();

    await testInfo.attach("hub-private-lobby", {
      body: await pageA.screenshot(),
      contentType: "image/png",
    });
    await pageA.goto("/online");
    await pageA.getByTestId("open-private").click();
    await pageA.getByTestId("back-home").click();
    await expect(pageA.getByRole("heading", { level: 1 })).toHaveText("Play online");
  } finally {
    await contextA.close();
    await contextB.close();
    await contextC.close();
  }
});

test("landscape and tablet hub keeps no horizontal overflow and functional targets", async ({
  browser,
}) => {
  const context: BrowserContext = await browser.newContext({
    viewport: { width: 844, height: 390 },
  });
  try {
    const page = await context.newPage();
    await page.goto("/online");
    expect(await overflowOf(page)).toBeLessThanOrEqual(0);
    await page.getByTestId("quick-match").click();
    await expect(page.getByTestId("queue-panel")).toBeVisible();
    expect(await overflowOf(page)).toBeLessThanOrEqual(0);
    await auditTouchTargets(page, "landscape queue");
    await page.getByTestId("queue-cancel").click();
    await expect(page.getByTestId("quick-match")).toBeVisible();
  } finally {
    await context.close();
  }
});
