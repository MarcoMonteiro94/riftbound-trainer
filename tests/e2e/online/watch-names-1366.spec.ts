/**
 * E2E do #1366: quem assiste vê o nome dos jogadores (placas, placar, log,
 * turno, desconexão e resultado) e nenhum "Player 1"/"Player 2", em desktop,
 * celular e paisagem, dark e light. Com `WATCH_NAMES_SHOTS_DIR`, salva as
 * imagens de aceite.
 */

import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { newAuthedContext, openPrivateRoom, selectLobbyDeck, startOnlineFixture } from "./fixture";
import { passSetup } from "./setup";

const HOST = "SilverParry";
const GUEST = "Bartholomew Maximilian";
const SHOTS = process.env.WATCH_NAMES_SHOTS_DIR;
const VIEWPORTS = [
  { name: "1440x900", width: 1440, height: 900 },
  { name: "390x844", width: 390, height: 844 },
  { name: "844x390", width: 844, height: 390 },
] as const;

/** Every text a person or a screen reader gets from the watch page. */
const everyText = (page: Page) =>
  page.getByTestId("online-watch").evaluate((root) => {
    const texts = [root.textContent ?? ""];
    for (const node of root.querySelectorAll("*")) {
      for (const attribute of ["aria-label", "title", "data-label", "data-title", "data-detail"]) {
        texts.push(node.getAttribute(attribute) ?? "");
      }
    }
    return texts.join("\n");
  });

/** The two-line desktop score shows whole and covers nothing below it. */
async function expectDesktopScoreFits(page: Page): Promise<void> {
  for (const size of [
    { width: 1440, height: 900 },
    { width: 1280, height: 720 },
  ]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(250);
    const problems = await page.getByTestId("spectator-header").evaluate((header) => {
      const found: string[] = [];
      const score = header.querySelector('[aria-label="Score"]')!;
      const victory = score.lastElementChild as HTMLElement;
      const box = (node: Element) => node.getBoundingClientRect();
      const crosses = (a: DOMRect, b: DOMRect) =>
        a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      const code = header.querySelector('[data-testid="watch-room-code"]')!;
      const seat = [...header.children].find((node) => node.textContent === "Spectator")!;
      if (crosses(box(score), box(code))) found.push("score crosses the room code");
      if (crosses(box(score), box(seat))) found.push("score crosses the Spectator tag");
      const outer = box(score);
      const inner = box(victory);
      if (inner.top < outer.top || inner.bottom > outer.bottom) found.push("First to 8 cut");
      const hit = document.elementFromPoint(
        inner.left + inner.width / 2,
        inner.top + inner.height / 2,
      );
      if (hit !== victory) found.push("First to 8 is covered");
      for (const id of ["spectator-focus-hero", "log-section"]) {
        const below = document.querySelector(`[data-testid="${id}"]`)!;
        if (crosses(box(header), box(below))) found.push(`header covers ${id}`);
      }
      return found;
    });
    expect(problems, `${size.width}x${size.height}`).toEqual([]);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

async function shoot(page: Page, state: string): Promise<void> {
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    for (const theme of ["dark", "light"] as const) {
      await page.evaluate(
        (next) => document.documentElement.setAttribute("data-theme", next),
        theme,
      );
      await page.waitForTimeout(250);
      const scroll = await page.evaluate(() => ({
        x: document.documentElement.scrollWidth - window.innerWidth,
        y: document.documentElement.scrollHeight - window.innerHeight,
      }));
      expect(scroll, `${state} ${viewport.name} ${theme}: page scroll`).toEqual({ x: 0, y: 0 });
      if (SHOTS) {
        await page.screenshot({
          path: path.join(SHOTS, `${state}-${viewport.name}-${theme}.png`),
        });
      }
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test("a spectator reads both players' names everywhere, never Player 1 or Player 2", async ({
  browser,
}) => {
  test.setTimeout(150_000);
  const fixture = await startOnlineFixture({
    env: { ONLINE_ACTION_TIMEOUT_MS: "300000", ONLINE_DISCONNECT_GRACE_MS: "15000" },
  });
  const contextA = await newAuthedContext(browser);
  const contextB = await newAuthedContext(browser);
  const contextC = await newAuthedContext(browser, { viewport: { width: 1440, height: 900 } });
  try {
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    const pageC = await contextC.newPage();

    await pageA.goto("/online?seed=7");
    await openPrivateRoom(pageA);
    await pageA.getByTestId("online-create-name").fill(HOST);
    await pageA.getByTestId("online-create").click();
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
    await selectLobbyDeck(pageA, "starter:annie");

    await pageB.goto("/online");
    await openPrivateRoom(pageB);
    await pageB.getByTestId("online-join-name").fill(GUEST);
    await pageB.getByTestId("online-join-code").fill(code);
    await pageB.getByTestId("online-join").click();
    await expect(pageB.getByTestId("online-lobby")).toBeVisible();
    await selectLobbyDeck(pageB, "starter:garen");

    await pageA.getByTestId("online-ready").click();
    await pageB.getByTestId("online-ready").click();
    await expect(pageA.getByTestId("match-table")).toBeVisible();
    await passSetup(
      [
        { page: pageA, toss: "second" },
        { page: pageB, toss: "second" },
      ],
      { steps: 60 },
    );
    await pageC.goto(`/online/watch/${code}`);
    await expect(pageC.getByTestId("spectator-table")).toBeVisible();

    // Plates and score, including the screen reader labels.
    await expect(pageC.getByTestId("player-plate-you").getByTestId("player-name")).toHaveText(HOST);
    await expect(pageC.getByTestId("player-plate-opponent").getByTestId("player-name")).toHaveText(
      GUEST,
    );
    const header = pageC.getByTestId("spectator-header");
    await expect(header.getByRole("group", { name: `${HOST}: 0 of 8 points` })).toBeVisible();
    await expect(header.getByRole("group", { name: `${GUEST}: 0 of 8 points` })).toBeVisible();
    await expect(header.getByTitle(GUEST, { exact: true })).toHaveText(GUEST);
    // Turn and log.
    await expect(pageC.getByTestId("turn-block")).toHaveAttribute(
      "data-detail",
      new RegExp(`^(${HOST}|${GUEST}) · `),
    );
    await expect(pageC.getByTestId("turn-log")).toContainText(HOST);
    expect(await everyText(pageC)).not.toMatch(/Player [12]/);
    await expectDesktopScoreFits(pageC);
    await shoot(pageC, "playing");

    // A player drops: the name stays, in the notice and on the plate.
    await contextB.close();
    await expect(pageC.getByTestId("watch-presence-p2")).toContainText(`${GUEST} disconnected.`, {
      timeout: 10_000,
    });
    await expect(pageC.getByTestId("player-plate-opponent").getByTestId("player-name")).toHaveText(
      GUEST,
    );
    expect(await everyText(pageC)).not.toMatch(/Player [12]/);

    const result = pageC.getByTestId("watch-result");
    await expect(result).toBeVisible({ timeout: 30_000 });
    await expect(result).toContainText(`${HOST} wins`);
    await expect(result).toContainText(`${GUEST} conceded.`);
    await expect(result).toContainText(new RegExp(`Final score: ${HOST} \\d+ – \\d+ ${GUEST}`));
    expect(await everyText(pageC)).not.toMatch(/Player [12]/);
    await shoot(pageC, "result");
  } finally {
    for (const context of [contextA, contextB, contextC]) {
      await context.close().catch(() => undefined);
    }
    await fixture.stop();
  }
});
