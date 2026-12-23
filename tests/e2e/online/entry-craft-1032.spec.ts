/**
 * E2E #1032: craft do fluxo de entrada Online — mesa do modo Friend (criar/entrar),
 * sala esperando o amigo com código/link (#1303) e watch. Conferido em desktop 1440,
 * mobile 390/360 e paisagem 844, dark/light: sem overflow, nada fora da tela,
 * alvos >= 44px e botão de copiar estável.
 */

import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  newAuthedContext,
  startOnlineFixture,
  type OnlineFixture,
  createRoom,
  openFriendTable,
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
    const selector =
      'button, a[href], input:not([type="checkbox"]), select, summary, [role="button"], [role="radio"]';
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

test("friend table entry is clean at desktop, phone and landscape in dark and light", async ({
  browser,
}) => {
  const context = await newAuthedContext(browser, { viewport: { width: 1440, height: 900 } });
  try {
    const page = await context.newPage();
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto("/online?seed=7");
      await openFriendTable(page);
      const wide = viewport.width >= 980;
      for (const theme of ["dark", "light"] as const) {
        await page.evaluate(
          (next) => document.documentElement.setAttribute("data-theme", next),
          theme,
        );
        const label = `${viewport.name} ${theme}`;
        expect(await overflowX(page), `${label}: horizontal overflow`).toBeLessThanOrEqual(0);
        expect(await page.locator("main").count(), `${label}: one main`).toBe(1);
        const table = await boxOf(page.getByTestId("prematch"), `${label}: table`);
        expect(table.x, `${label}: table starts on screen`).toBeGreaterThanOrEqual(0);
        expect(table.x + table.width, `${label}: table ends on screen`).toBeLessThanOrEqual(
          viewport.width + 0.5,
        );
        const create = await boxOf(page.getByTestId("play-go"), `${label}: create`);
        expectInside(create, table, `${label}: create`);
        if (wide) {
          const input = await boxOf(
            page.getByTestId("room-code-input").filter({ visible: true }),
            `${label}: code input`,
          );
          expectInside(input, table, `${label}: code input`);
        } else {
          await page.getByRole("button", { name: "I have a code" }).click();
          const sheet = await boxOf(page.getByRole("dialog"), `${label}: code window`);
          const input = await boxOf(
            page.getByTestId("room-code-input").filter({ visible: true }),
            `${label}: code input`,
          );
          expectInside(input, sheet, `${label}: code input`);
          await page.getByRole("button", { name: "Close" }).click();
        }
      }
      // O checkbox conta pela área do rótulo, medido à parte.
      await auditTouchTargets(page, `${viewport.name} entry`);
    }
  } finally {
    await context.close();
  }
});

test("waiting room shows the code and copy button without layout shift", async ({ browser }) => {
  const contextA = await newAuthedContext(browser, {
    viewport: { width: 1440, height: 900 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const contextB = await newAuthedContext(browser, { viewport: { width: 390, height: 844 } });
  try {
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    await pageA.goto("/online?seed=7");
    await createRoom(pageA, { name: "Ana" });
    const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
    await expect(pageA.getByTestId("online-lobby")).toHaveAttribute("data-seed", "7");

    for (const viewport of VIEWPORTS) {
      await pageA.setViewportSize({ width: viewport.width, height: viewport.height });
      for (const theme of ["dark", "light"] as const) {
        await pageA.evaluate(
          (theme) => document.documentElement.setAttribute("data-theme", theme),
          theme,
        );
        const label = `${viewport.name} ${theme} room`;
        expect(await overflowX(pageA), `${label}: overflow`).toBeLessThanOrEqual(0);
        for (const id of ["online-room-code", "online-copy-invite", "online-leave"]) {
          const box = await boxOf(pageA.getByTestId(id), `${label}: ${id}`);
          expect(box.x, `${label}: ${id} left`).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width, `${label}: ${id} right`).toBeLessThanOrEqual(
            viewport.width + 0.5,
          );
        }
      }
      await auditTouchTargets(pageA, `${viewport.name} room`);
    }

    await pageA.setViewportSize({ width: 1440, height: 900 });
    const copy = pageA.getByTestId("online-copy-invite");
    await expect(copy).toBeVisible();
    const before = await boxOf(copy, "copy before");
    await copy.click();
    await expect(copy).toHaveText("Copied");
    const after = await boxOf(copy, "copy after");
    expect(Math.abs(after.width - before.width), "copy label keeps its width").toBeLessThan(0.5);
    await expect(
      pageA
        .locator('[role="status"][aria-live="polite"]')
        .filter({ hasText: "Invite link copied" }),
      "copied state is announced",
    ).toContainText("Invite link copied.");
    expect(await pageA.evaluate(() => navigator.clipboard.readText())).toContain(
      `/online/room/${code}`,
    );

    // Opponent joins from the phone: both sides stay inside the viewport.
    await pageB.goto(`/online/room/${code}`);
    await expect(pageB.getByTestId("online-lobby")).toBeVisible();
    await expect(pageA.getByTestId("online-seat-p2")).toHaveAttribute("data-connected", "true");
    await expect(pageA.getByTestId("online-lobby-status")).toContainText("is here");
    for (const width of [390, 1440]) {
      await pageA.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      expect(await overflowX(pageA), `${width} waiting room: overflow`).toBeLessThanOrEqual(0);
      for (const id of ["online-seat-p1", "online-seat-p2"]) {
        const seat = await boxOf(pageA.getByTestId(id), `${width}: ${id}`);
        expect(seat.x + seat.width, `${width}: ${id} inside viewport`).toBeLessThanOrEqual(
          width + 0.5,
        );
      }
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
    await createRoom(pageA, { name: "Ana" });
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
