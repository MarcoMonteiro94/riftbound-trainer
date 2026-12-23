/**
 * E2E #1005/#1302: `/online` é a mesa do Play (fila Casual/Ranked, status ao
 * vivo, timer, Cancel, erro com Try again, paridade de duas abas) e a sala com
 * amigo fica em `/online?view=room` (criar, convite, código e watch), com
 * medidas de mobile/paisagem/alvos.
 */

import { expect, test, type Page } from "@playwright/test";
import {
  newAuthedContext,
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

test("/online is the Play table: deck change and Ranked at desktop, mobile, small and landscape", async ({
  browser,
}) => {
  const context = await newAuthedContext(browser, { viewport: { width: 1440, height: 900 } });
  try {
    const page = await context.newPage();
    await page.goto("/online");
    const you = page.getByTestId("play-you");
    const ranked = page
      .getByRole("group", { name: "Match type" })
      .getByRole("button", { name: /^Ranked/ });
    const casual = page
      .getByRole("group", { name: "Match type" })
      .getByRole("button", { name: /^Casual/ });

    for (const [index, viewport] of VIEWPORTS.entries()) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Play");
      await expect(you.getByRole("heading")).toHaveText(
        index === 0 ? "Annie, Dark Child" : "Garen, Might of Demacia",
      );
      await expect(casual).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByTestId("play-go")).toContainText("Find Casual match");
      expect(await overflowOf(page), `${viewport.name}: horizontal overflow`).toBeLessThanOrEqual(
        0,
      );

      const ctaBox = await page.getByTestId("play-go").boundingBox();
      expect(ctaBox, `${viewport.name}: CTA box`).not.toBeNull();
      if (viewport.name === "mobile" || viewport.name === "small") {
        expect(
          ctaBox!.y + ctaBox!.height,
          `${viewport.name}: CTA below first fold`,
        ).toBeLessThanOrEqual(viewport.height);
      }

      const targets = await auditTouchTargets(page, `${viewport.name} table`);
      expect(targets, `${viewport.name}: interactive controls`).toBeGreaterThan(3);

      if (viewport.name === "desktop") {
        await expect(
          page.getByTestId("site-sidebar").getByRole("link", { name: "Play", exact: true }),
        ).toHaveAttribute("aria-current", "page");
        await you.getByRole("button", { name: "Change deck", exact: true }).click();
        await page.getByTestId("deck-tile-garen").click();
        await expect(you.getByRole("heading")).toHaveText("Garen, Might of Demacia");
      }

      await ranked.click();
      await expect(page.getByTestId("play-go")).toContainText("Find Ranked match");
      await casual.click();
      await expect(casual).toHaveAttribute("aria-pressed", "true");

      for (const theme of ["light", "dark"] as const) {
        await page.evaluate(
          (next) => document.documentElement.setAttribute("data-theme", next),
          theme,
        );
        expect(await overflowOf(page), `${viewport.name} ${theme}: overflow`).toBeLessThanOrEqual(
          0,
        );
      }
    }
  } finally {
    await context.close();
  }
});

test("casual queue: live status, timer, locked table, landscape and Cancel search", async ({
  browser,
}) => {
  const context = await newAuthedContext(browser, { viewport: { width: 1440, height: 900 } });
  try {
    const page = await context.newPage();
    await page.goto("/online");
    await page.getByTestId("play-go").click();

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
      await status.evaluate((node) => node.contains(document.querySelector('[role="timer"]'))),
    ).toBe(false);
    await expect(page.getByText("Usually under a minute.")).toBeVisible();
    const modes = page.getByRole("group", { name: "Play against" }).getByRole("button");
    for (const mode of await modes.all()) await expect(mode).toBeDisabled();
    await expect(
      page.getByTestId("play-you").getByRole("button", { name: "Change deck" }),
    ).toHaveCount(0);

    await page.setViewportSize({ width: 844, height: 390 });
    expect(await overflowOf(page), "landscape queue overflow").toBeLessThanOrEqual(0);
    await auditTouchTargets(page, "landscape queue");
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.getByTestId("queue-cancel").click();
    await expect(page.getByTestId("play-go")).toBeVisible();
    await expect(page.getByTestId("play-announcement")).toHaveText("Search cancelled.");
    await expect(page.getByTestId("play-notice")).toHaveCount(0);
    await expect(page).toHaveURL(/\/online$/);
  } finally {
    await context.close();
  }
});

test("two contexts pair from Find Casual match and land in the room", async ({ browser }) => {
  const desktop = await newAuthedContext(browser, { viewport: { width: 1440, height: 900 } });
  const mobile = await newAuthedContext(browser, {
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    const pageA = await desktop.newPage();
    const pageB = await mobile.newPage();
    await Promise.all([pageA.goto("/online"), pageB.goto("/online")]);
    await pageA.getByTestId("play-go").click();
    await expect(pageA.getByTestId("queue-status")).toBeVisible();
    await pageB.getByTestId("play-go").tap();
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

test("server down keeps deck and mode and Try again starts the search again", async ({
  browser,
}) => {
  const context = await newAuthedContext(browser, { viewport: { width: 1440, height: 900 } });
  try {
    const page = await context.newPage();
    await page.addInitScript(() => {
      (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
        "ws://127.0.0.1:1/ws";
    });
    await page.goto("/online");
    await page.getByTestId("play-go").click();
    const alert = page.getByTestId("play-notice");
    await expect(alert).toContainText(
      "Couldn’t reach the game server. Your deck and mode are kept.",
    );
    await expect(alert).toHaveAttribute("role", "alert");
    await expect(page.getByTestId("play-you").getByRole("heading")).toHaveText("Annie, Dark Child");
    await expect(page.getByTestId("play-type-casual")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("retry-match")).toHaveText("Try again");

    await page.evaluate((url) => {
      (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
        url;
    }, fixture.wsUrl);
    await page.getByTestId("retry-match").click();
    await expect(page.getByTestId("queue-status")).toHaveText("Searching for a Casual opponent…");
    await page.getByTestId("queue-cancel").click();
    await expect(page.getByTestId("play-go")).toBeVisible();
  } finally {
    await context.close();
  }
});

test("private room create, copy invite, join by code, invalid code errors and watch", async ({
  browser,
}) => {
  const contextA = await newAuthedContext(browser, {
    viewport: { width: 1440, height: 900 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const contextB = await newAuthedContext(browser, { viewport: { width: 1440, height: 900 } });
  const contextC = await newAuthedContext(browser, { viewport: { width: 1440, height: 900 } });
  try {
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    const pageC = await contextC.newPage();

    await pageA.goto("/online?view=room");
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

    await pageB.goto("/online?view=room");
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

    await pageC.goto("/online?view=room");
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

    await pageA.goto("/online?view=room");
    await pageA.getByTestId("open-private").click();
    await pageA.getByTestId("back-home").click();
    await expect(pageA.getByRole("heading", { level: 1 })).toHaveText("Play online");
  } finally {
    await contextA.close();
    await contextB.close();
    await contextC.close();
  }
});
