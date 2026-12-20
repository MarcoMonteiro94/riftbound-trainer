/**
 * E2E #1032: craft do fluxo de entrada Online — hub, sala privada (criar/entrar),
 * lobby esperando oponente com código/link e watch. Conferido em desktop 1440,
 * mobile 390/360 e paisagem 844, dark/light: sem overflow, cards empilhados no
 * celular, alvos >= 44px, link de convite visível e rótulo de copiar estável.
 */

import { expect, test, type Locator, type Page } from "@playwright/test";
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

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

async function boxOf(locator: Locator, label: string): Promise<Box> {
  const box = await locator.boundingBox();
  expect(box, `${label}: boundingBox`).not.toBeNull();
  return box!;
}

async function overflowX(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

function expectInside(box: Box, container: Box, label: string): void {
  expect(box.x, `${label}: left`).toBeGreaterThanOrEqual(container.x - 0.5);
  expect(box.x + box.width, `${label}: right`).toBeLessThanOrEqual(
    container.x + container.width + 0.5,
  );
}

async function auditTouchTargets(page: Page, label: string): Promise<void> {
  const controls = await page.evaluate(() => {
    const root = document.querySelector("main");
    if (root === null) return [];
    const rows: { name: string; w: number; h: number }[] = [];
    const selector = 'button, a[href], input, select, summary, [role="button"], [role="radio"]';
    for (const element of root.querySelectorAll<HTMLElement>(selector)) {
      if (!element.checkVisibility()) continue;
      const style = getComputedStyle(element);
      if (style.display === "none" || style.visibility === "hidden") continue;
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      rows.push({
        name: (
          element.getAttribute("data-testid") ??
          element.getAttribute("aria-label") ??
          element.textContent ??
          ""
        )
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 50),
        w: rect.width,
        h: rect.height,
      });
    }
    return rows;
  });
  for (const control of controls) {
    expect(control.w, `${label}: ${control.name} width < 44`).toBeGreaterThanOrEqual(43.5);
    expect(control.h, `${label}: ${control.name} height < 44`).toBeGreaterThanOrEqual(43.5);
  }
}

test("hub entry is clean at desktop, phone and landscape in dark and light", async ({
  browser,
}) => {
  const context = await newAuthedContext(browser, { viewport: { width: 1440, height: 900 } });
  try {
    const page = await context.newPage();
    await page.goto("/online?seed=7");
    const privateCard = page.getByRole("region", { name: "Private room" });
    const watchCard = page.getByRole("region", { name: "Watch a match" });
    const findPanel = page.getByTestId("find-panel");

    for (const viewport of VIEWPORTS) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      for (const theme of ["dark", "light"] as const) {
        await page.evaluate(
          (next) => document.documentElement.setAttribute("data-theme", next),
          theme,
        );
        const label = `${viewport.name} ${theme}`;
        expect(await overflowX(page), `${label}: horizontal overflow`).toBeLessThanOrEqual(0);
        expect(await page.locator("main").count(), `${label}: one main`).toBe(1);
        await expect(page.getByRole("heading", { level: 1 })).toHaveText("Play online");

        for (const card of [privateCard, watchCard, findPanel]) {
          const box = await boxOf(card, `${label}: ${card}`);
          expect(box.x, `${label}: card starts on screen`).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width, `${label}: card ends on screen`).toBeLessThanOrEqual(
            viewport.width + 0.5,
          );
        }

        const privateBox = await boxOf(privateCard, `${label}: private card`);
        const watchBox = await boxOf(watchCard, `${label}: watch card`);
        if (viewport.width <= 720) {
          expect(
            watchBox.y,
            `${label}: watch card stacks under private room`,
          ).toBeGreaterThanOrEqual(privateBox.y + privateBox.height - 0.5);
          expect(Math.abs(watchBox.x - privateBox.x), `${label}: same left edge`).toBeLessThan(1);
        } else {
          expect(Math.abs(watchBox.y - privateBox.y), `${label}: cards share a row`).toBeLessThan(
            2,
          );
          expect(watchBox.x, `${label}: watch is the right card`).toBeGreaterThan(privateBox.x);
        }

        const joinInput = await boxOf(page.getByTestId("join-code-inline"), `${label}: join input`);
        expectInside(joinInput, privateBox, `${label}: join input`);
        const watchInput = await boxOf(
          page.getByTestId("watch-room-code-input"),
          `${label}: watch input`,
        );
        expectInside(watchInput, watchBox, `${label}: watch input`);
        const cta = await boxOf(page.getByTestId("quick-match"), `${label}: CTA`);
        expect(cta.height, `${label}: CTA height`).toBeGreaterThanOrEqual(44);
        expect(cta.height, `${label}: CTA height`).toBeLessThanOrEqual(52);
        expectInside(cta, await boxOf(findPanel, `${label}: find panel`), `${label}: CTA`);
      }
      await expect(page.getByTestId("account-chip")).toBeVisible();
      await auditTouchTargets(page, `${viewport.name} hub`);
    }
  } finally {
    await context.close();
  }
});

test("private room view and waiting lobby show the invite link without layout shift", async ({
  browser,
}) => {
  const contextA = await newAuthedContext(browser, {
    viewport: { width: 1440, height: 900 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const contextB = await newAuthedContext(browser, { viewport: { width: 390, height: 844 } });
  try {
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    await pageA.goto("/online?seed=7");
    await openPrivateRoom(pageA);

    const createCard = pageA.getByRole("region", { name: "Create a room" });
    const joinCard = pageA.getByRole("region", { name: "Join with code" });
    await expect(createCard).toBeVisible();
    await expect(joinCard).toBeVisible();
    for (const viewport of [
      { name: "desktop", width: 1440, height: 900, stacked: false },
      { name: "mobile", width: 390, height: 844, stacked: true },
      { name: "small", width: 360, height: 740, stacked: true },
      { name: "landscape", width: 844, height: 390, stacked: false },
    ] as const) {
      await pageA.setViewportSize({ width: viewport.width, height: viewport.height });
      expect(await overflowX(pageA), `${viewport.name} private: overflow`).toBeLessThanOrEqual(0);
      const createBox = await boxOf(createCard, `${viewport.name}: create card`);
      const joinBox = await boxOf(joinCard, `${viewport.name}: join card`);
      if (viewport.stacked) {
        expect(joinBox.y, `${viewport.name}: join stacks under create`).toBeGreaterThanOrEqual(
          createBox.y + createBox.height - 0.5,
        );
      } else {
        expect(
          Math.abs(joinBox.y - createBox.y),
          `${viewport.name}: cards share a row`,
        ).toBeLessThan(2);
        expect(joinBox.x, `${viewport.name}: join is the right card`).toBeGreaterThan(createBox.x);
      }
      for (const id of [
        "online-create-name",
        "online-join-name",
        "online-join-code",
        "online-create",
        "online-join",
      ]) {
        const box = await boxOf(pageA.getByTestId(id), `${viewport.name}: ${id}`);
        expect(box.x + box.width, `${viewport.name}: ${id} right`).toBeLessThanOrEqual(
          viewport.width + 0.5,
        );
      }
      await auditTouchTargets(pageA, `${viewport.name} private`);
    }

    await pageA.setViewportSize({ width: 1440, height: 900 });
    await pageA.getByTestId("online-create-name").fill("Ana");
    await openRoomOptions(pageA);
    await pageA.getByTestId("online-seed").fill("7");
    await pageA.getByTestId("online-create").click();
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
    await expect(pageA.getByTestId("online-lobby")).toBeVisible();
    const invite = pageA.getByRole("region", { name: "Invite" });
    await expect(invite).toBeVisible();
    await expect(pageA.getByTestId("online-invite-url")).toContainText(`/online/room/${code}`);
    await expect(pageA.getByTestId("online-lobby-source")).toContainText("Seed 7");

    for (const viewport of [
      { name: "desktop", width: 1440, height: 900 },
      { name: "mobile", width: 390, height: 844 },
      { name: "small", width: 360, height: 740 },
    ] as const) {
      await pageA.setViewportSize({ width: viewport.width, height: viewport.height });
      for (const theme of ["dark", "light"] as const) {
        await pageA.evaluate(
          (theme) => document.documentElement.setAttribute("data-theme", theme),
          theme,
        );
        expect(
          await overflowX(pageA),
          `${viewport.name} ${theme} lobby: overflow`,
        ).toBeLessThanOrEqual(0);
      }
      const inviteBox = await boxOf(invite, `${viewport.name}: invite card`);
      expect(inviteBox.x + inviteBox.width, `${viewport.name}: invite right`).toBeLessThanOrEqual(
        viewport.width + 0.5,
      );
      const urlBox = await boxOf(
        pageA.getByTestId("online-invite-url"),
        `${viewport.name}: invite url`,
      );
      expectInside(urlBox, inviteBox, `${viewport.name}: invite url`);
      await auditTouchTargets(pageA, `${viewport.name} lobby`);
    }

    const copy = pageA.getByTestId("online-copy-invite");
    const before = await boxOf(copy, "copy before");
    await copy.click();
    await expect(copy).toHaveText("Link copied");
    const after = await boxOf(copy, "copy after");
    expect(Math.abs(after.width - before.width), "copy label keeps its width").toBeLessThan(0.5);
    await expect(
      pageA.locator('[role="status"][aria-live="polite"]'),
      "copied state is announced",
    ).toContainText("Invite link copied.");
    expect(await pageA.evaluate(() => navigator.clipboard.readText())).toContain(
      `/online/room/${code}`,
    );

    // Opponent joins from the phone: the waiting lobby keeps both seats readable.
    await pageB.goto(`/online/room/${code}`);
    await expect(pageB.getByTestId("online-lobby")).toBeVisible();
    await expect(pageA.getByTestId("online-seat-p2")).toContainText("Player 2");
    await expect(pageA.getByTestId("online-lobby-status")).toContainText("Your opponent is here");
    for (const width of [390, 1440]) {
      await pageA.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      expect(await overflowX(pageA), `${width} waiting lobby: overflow`).toBeLessThanOrEqual(0);
      const seatA = await boxOf(pageA.getByTestId("online-seat-p1"), `${width}: seat p1`);
      const seatB = await boxOf(pageA.getByTestId("online-seat-p2"), `${width}: seat p2`);
      expect(seatA.x + seatA.width, `${width}: seat p1 inside viewport`).toBeLessThanOrEqual(
        width + 0.5,
      );
      expect(seatB.x + seatB.width, `${width}: seat p2 inside viewport`).toBeLessThanOrEqual(
        width + 0.5,
      );
    }
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test("watch lobby is clean and inside the viewport on phone and desktop", async ({ browser }) => {
  const host = await newAuthedContext(browser, { viewport: { width: 1440, height: 900 } });
  const spectator = await newAuthedContext(browser, { viewport: { width: 390, height: 844 } });
  try {
    const pageA = await host.newPage();
    const pageC = await spectator.newPage();
    await pageA.goto("/online?seed=7");
    await openPrivateRoom(pageA);
    await pageA.getByTestId("online-create-name").fill("Ana");
    await pageA.getByTestId("online-create").click();
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();

    await pageC.goto(`/online/watch/${code}`);
    await expect(pageC.getByTestId("online-watch-lobby")).toBeVisible();
    await expect(pageC.getByTestId("online-watch-lobby")).toContainText("Match not started yet");
    await expect(pageC.getByTestId("watch-room-code")).toHaveText(code);
    for (const viewport of [
      { name: "mobile", width: 390, height: 844 },
      { name: "desktop", width: 1440, height: 900 },
    ] as const) {
      await pageC.setViewportSize({ width: viewport.width, height: viewport.height });
      for (const theme of ["dark", "light"] as const) {
        await pageC.evaluate(
          (theme) => document.documentElement.setAttribute("data-theme", theme),
          theme,
        );
        expect(
          await overflowX(pageC),
          `${viewport.name} ${theme} watch: overflow`,
        ).toBeLessThanOrEqual(0);
      }
      const card = await boxOf(pageC.getByTestId("online-watch-lobby"), `${viewport.name}: watch`);
      expect(card.x, `${viewport.name}: watch card left`).toBeGreaterThanOrEqual(0);
      expect(card.x + card.width, `${viewport.name}: watch card right`).toBeLessThanOrEqual(
        viewport.width + 0.5,
      );
      await auditTouchTargets(pageC, `${viewport.name} watch`);
    }
  } finally {
    await host.close();
    await spectator.close();
  }
});
