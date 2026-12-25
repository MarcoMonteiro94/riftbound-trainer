import { expect, test, type Page } from "@playwright/test";
import { STARTER_DECKS } from "../../src/lib/sim/cards";
import { NON_BETA_AUTH_STATE_PATH } from "./support/auth-state";
import {
  chooseMode,
  deckTile,
  dismissFirstTimeNotice,
  goButton,
  openDeckWindow,
  openHistory,
  openOpponentDeckWindow,
  openPlay,
} from "./support/play";

// #1301: os estados da mesa do /play e o que cada tamanho de tela promete.

const MODES = ["Online", "Friend", "Bot", "Same device"] as const;

const annie = STARTER_DECKS[0]!;
/** 24 cartas no main: falta completar. */
const shortList = {
  legend: annie.legend,
  champion: annie.champion,
  mainDeck: [{ name: annie.mainDeck[0]!.name, count: 3 }],
  runes: annie.runes,
  battlefields: annie.battlefields,
};

const LONG_NAME = "Annie Burn With A Very Long Deck Name That Keeps Going Past The Card";

async function seedShortDeck(page: Page, name = "Half Built"): Promise<void> {
  await page.addInitScript(
    ({ list, deckName }) => {
      window.localStorage.setItem(
        "riftbound.localDecks",
        JSON.stringify([{ id: "local-short", name: deckName, list, updatedAt: 1, isLegal: false }]),
      );
      window.localStorage.setItem("riftbound.play.equippedDeck", "local-short");
    },
    { list: shortList, deckName: name },
  );
}

/** O que, numa metade, ficou cortado ou debaixo do botão dourado. */
const crowded = (page: Page) =>
  page.evaluate(() => {
    const go = document.querySelector('[data-testid="play-go"]')!.getBoundingClientRect();
    const found: string[] = [];
    for (const id of ["play-you", "play-opponent"]) {
      const half = document.querySelector(`[data-testid="${id}"]`)!;
      const box = half.getBoundingClientRect();
      for (const el of half.querySelectorAll("h2, a, button, [role=group]")) {
        const rect = el.getBoundingClientRect();
        if (rect.height < 2) continue;
        const name = `${id}: ${el.textContent?.trim()}`;
        if (rect.top < box.top - 1 || rect.bottom > box.bottom + 1) found.push(`${name} is cut`);
        const across = rect.right > go.left && rect.left < go.right;
        if (across && rect.bottom > go.top + 1 && rect.top < go.bottom - 1) {
          found.push(`${name} is under the button`);
        }
      }
    }
    return found;
  });

const sidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("an incomplete deck says what is missing and cannot start", async ({ page }) => {
  await seedShortDeck(page);
  await openPlay(page);
  const you = page.getByTestId("play-you");
  await expect(you).toContainText(/\d+ of 40 cards\./);
  await expect(you.getByRole("link", { name: /^Add \d+$/ })).toHaveAttribute(
    "href",
    "/decks/local/local-short",
  );
  for (const mode of MODES) {
    await chooseMode(page, mode);
    await expect(goButton(page)).toBeDisabled();
  }

  await chooseMode(page, "Bot");
  const bot = await openOpponentDeckWindow(page);
  await expect(deckTile(page, "local-short")).toBeDisabled();
  await bot.getByRole("button", { name: "Close", exact: true }).click();

  const mine = await openDeckWindow(page);
  await deckTile(page, "annie").click();
  await expect(mine).toHaveCount(0);
  await expect(goButton(page)).not.toBeDisabled();
});

test("windows hold the focus and give it back", async ({ page }) => {
  await openPlay(page);
  const opener = page
    .getByTestId("play-you")
    .getByRole("button", { name: "Change deck", exact: true });

  await opener.click();
  const dialog = page.getByRole("dialog", { name: "Choose your deck" });
  await expect(dialog).toBeFocused();
  for (let i = 0; i < 40; i += 1) {
    await page.keyboard.press("Tab");
    expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press("Shift+Tab");
  expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();

  await opener.click();
  await page.mouse.click(4, 4);
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test("History opens in a window, also with nothing to list", async ({ page }) => {
  await openPlay(page);
  const history = await openHistory(page);
  await expect(history).toContainText("No matches yet.");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("play-history")).toBeFocused();
});

test("a session that expired while the table was open asks to sign in", async ({ page }) => {
  await openPlay(page);
  await page.route("**/api/session", (route) => route.fulfill({ status: 401 }));
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  const expired = page.getByTestId("play-expired");
  await expect(expired.getByRole("heading", { name: "Your session expired" })).toBeVisible();
  await expect(expired.getByRole("link", { name: "Sign in" })).toHaveAttribute(
    "href",
    "/login?next=%2Fplay",
  );
});

test.describe("loading", () => {
  test.use({ serviceWorkers: "block" });

  test("the skeleton holds the title, the table and the button in place", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "sets its own viewports");
    await page.addInitScript(() =>
      window.localStorage.setItem("riftbound.play.tutorialDismissed", "1"),
    );
    const scripts = "**/_next/static/**/*.js";
    const boxes = async (loading: boolean) => {
      const parts = {
        title: page.getByRole("heading", { level: 1, name: "Play" }),
        tabs: loading
          ? page.getByTestId("play-skeleton-tabs")
          : page.getByRole("group", { name: "Play against" }),
        table: page.getByTestId(loading ? "play-skeleton-table" : "prematch"),
        button: page.getByTestId(loading ? "play-skeleton-go" : "play-go"),
      };
      // Com a fonte de reserva os links medem outra largura.
      await page.evaluate(() => document.fonts.ready);
      const found: Record<string, number[]> = {};
      for (const [name, part] of Object.entries(parts)) {
        const box = (await part.boundingBox())!;
        found[name] = [box.x, box.y, box.width, box.height].map(Math.round);
      }
      return found;
    };
    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 1024, height: 768 },
      { width: 390, height: 844 },
      { width: 844, height: 390 },
    ]) {
      await page.setViewportSize(viewport);
      // Sem o JavaScript da página, o que fica na tela é o esqueleto do servidor.
      await page.route(scripts, (route) => route.abort());
      await page.goto("/play");
      await expect(page.getByTestId("play-loading")).toHaveCount(1);
      await expect(page.getByTestId("play-loading")).toBeVisible();
      const before = await boxes(true);
      await page.unroute(scripts);
      await openPlay(page);
      expect(await boxes(false), `${viewport.width}x${viewport.height}`).toEqual(before);
    }
  });
});

test("no sideways scroll and no clipped name at any size, in both themes", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "sets its own viewports");
  await seedShortDeck(page, LONG_NAME);
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 1024, height: 768 },
    { width: 768, height: 1024 },
    { width: 390, height: 844 },
    { width: 360, height: 740 },
    { width: 844, height: 390 },
  ]) {
    await page.setViewportSize(viewport);
    await openPlay(page);
    for (const theme of ["dark", "light"]) {
      await page.evaluate(
        (next) => document.documentElement.setAttribute("data-theme", next),
        theme,
      );
      for (const mode of MODES) {
        await chooseMode(page, mode);
        const where = `${viewport.width}x${viewport.height} ${theme} ${mode}`;
        expect(await sidewaysScroll(page), where).toBeLessThanOrEqual(0);
        const name = page.getByTestId("play-you").getByRole("heading", { level: 2 });
        expect(
          await name.evaluate((el) => {
            const rect = el.getBoundingClientRect();
            return rect.left >= 0 && rect.right <= window.innerWidth;
          }),
          `${where}: deck name on screen`,
        ).toBe(true);
      }
    }
  }
});

test("phone held upright: deck, opponent and button fit without scrolling", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone layout check");
  // With the first-visit notice on top of the table, and after Not now.
  for (const notice of [true, false]) {
    for (const viewport of [
      { width: 360, height: 535 },
      { width: 360, height: 640 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(viewport);
      await openPlay(page);
      const notNow = page.getByRole("button", { name: "Not now" });
      if (!notice && (await notNow.isVisible())) await dismissFirstTimeNotice(page);
      await expect(page.getByTestId("guided-tutorial")).toHaveCount(notice ? 1 : 0);
      for (const mode of MODES) {
        await chooseMode(page, mode);
        const where = `${viewport.width}x${viewport.height} ${mode}${notice ? " (notice)" : ""}`;
        const bar = (await page.getByTestId("mobile-tab-bar").boundingBox())!;
        const header = (await page.getByTestId("site-header").boundingBox())!;
        expect(await page.evaluate(() => window.scrollY), where).toBe(0);
        for (const part of ["play-you", "play-go", "play-opponent"]) {
          const box = (await page.getByTestId(part).boundingBox())!;
          expect(box.y, `${where}: ${part} below the header`).toBeGreaterThanOrEqual(
            header.y + header.height - 1,
          );
          expect(box.y + box.height, `${where}: ${part} above the tab bar`).toBeLessThanOrEqual(
            bar.y + 1,
          );
        }
        expect(await crowded(page), where).toEqual([]);
      }
    }
  }
});

test("phone on its side with the first time notice: the three controls fit", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone layout check");
  for (const viewport of [
    { width: 844, height: 390 },
    { width: 740, height: 360 },
  ]) {
    await page.setViewportSize(viewport);
    await openPlay(page);
    await expect(page.getByText("First time?")).toBeVisible();
    for (const mode of ["Bot", "Friend"] as const) {
      await chooseMode(page, mode);
      const panel = page.getByTestId("play-opponent");
      const bottom = await panel.evaluate((el) => el.getBoundingClientRect().bottom);
      for (const button of await panel.getByRole("button").filter({ visible: true }).all()) {
        const label = `${viewport.width}x${viewport.height} ${mode} ${await button.textContent()}`;
        const box = (await button.boundingBox())!;
        expect(box.height, label).toBeGreaterThanOrEqual(44);
        expect(box.y + box.height, label).toBeLessThanOrEqual(bottom - 6);
        expect(await button.evaluate((el) => el.scrollWidth - el.clientWidth), label).toBe(0);
      }
      expect(await crowded(page), `${viewport.width}x${viewport.height} ${mode}`).toEqual([]);
    }
  }
});

test("phone on its side: you on the left, the opponent on the right", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone layout check");
  await page.setViewportSize({ width: 844, height: 390 });
  await openPlay(page);
  const you = (await page.getByTestId("play-you").boundingBox())!;
  const go = (await goButton(page).boundingBox())!;
  const them = (await page.getByTestId("play-opponent").boundingBox())!;
  expect(you.x + you.width).toBeLessThanOrEqual(them.x + 1);
  expect(go.x).toBeGreaterThanOrEqual(you.x);
  expect(await sidewaysScroll(page)).toBeLessThanOrEqual(0);

  // Ranked diz o formato mesmo com o aviso de primeira vez ocupando altura (#1488).
  await page.getByRole("button", { name: "Ranked", exact: true }).click();
  await expect(
    page.getByTestId("play-opponent").getByText("Best of 3").filter({ visible: true }),
  ).toBeInViewport({ ratio: 1 });
});

test.describe("non-beta account", () => {
  test.use({ storageState: NON_BETA_AUTH_STATE_PATH });

  test("has no Ranked and no Leaderboard, and plays Casual", async ({ page }) => {
    await page.addInitScript(() => window.localStorage.setItem("riftbound.play.mode", "ranked"));
    await openPlay(page);
    await expect(page.getByTestId("play-hub")).toHaveAttribute("data-mode", "casual");
    await expect(page.getByTestId("play-hub")).not.toContainText("Ranked");
    await expect(page.getByTestId("play-leaderboard-link")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Find Casual match" })).toBeEnabled();
  });
});
