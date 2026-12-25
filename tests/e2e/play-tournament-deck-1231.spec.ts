import { expect, test, type Page } from "@playwright/test";
import { TOURNAMENT_DECKS } from "../../src/lib/sim/cards";
import { endTurn } from "../../scripts/play/driver";
import { passSetup, pinOneGame } from "./helpers";
import { chooseMode, deckTile, openOpponentDeckWindow, openPlay } from "./support/play";

test.beforeEach(({ page }) => pinOneGame(page));

// #1231: choosing a tournament deck as the Opponent deck on /play starts a real
// bot match with that legend and the bot plays cards from the chosen list,
// on desktop (1440x900) and phone (390x844).

// #1524: the Vex list is the ninth deck; the bot plays it like any other.
const CASES = [
  { id: "kennen-heart-of-the-tempest", tile: "Kennen, Heart of the Tempest", placing: "1st" },
  { id: "vex-gloomist", tile: "Vex, Gloomist", placing: "31st" },
] as const;

const header = (page: Page) => page.getByTestId("match-header");
const action = (page: Page) => page.getByTestId("chain-action");

async function waitForMyTurn(page: Page, timeoutMs = 30_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const mine = await header(page)
      .getByText(/Your turn · Main/)
      .isVisible();
    if (
      mine &&
      (await action(page).isEnabled()) &&
      (await action(page).textContent()) === "End Turn"
    ) {
      return;
    }
    if (
      !mine &&
      (await action(page)
        .isEnabled()
        .catch(() => false))
    ) {
      const text =
        (await action(page)
          .textContent()
          .catch(() => "")) ?? "";
      if (text !== "End Turn")
        await action(page)
          .click({ timeout: 2_000 })
          .catch(() => {});
    } else await page.waitForTimeout(50);
  }
  throw new Error("The bot never handed the turn back.");
}

async function readLog(page: Page): Promise<string> {
  const boardLog = page.getByRole("button", { name: "Board log" });
  const opened = await boardLog.isVisible().catch(() => false);
  if (opened) await boardLog.click();
  const more = page.getByRole("button", { name: "Show earlier turns" });
  if (await more.isVisible().catch(() => false)) await more.click();
  const text = await page.getByTestId("turn-log").innerText();
  const close = page.getByRole("button", { name: "Close log" });
  if (opened && (await close.isVisible().catch(() => false))) await close.click();
  return text;
}

function botPlayedDeckCard(log: string, cards: ReadonlySet<string>): string | null {
  for (const match of log.matchAll(/Bot played ([^\n]+)/g)) {
    const played = match[1]!.trim();
    for (const name of cards) {
      if (played === name || played.startsWith(`${name} `) || played.startsWith(`${name},`)) {
        return name;
      }
    }
  }
  return null;
}

for (const { id, tile, placing } of CASES) {
  test(`a tournament deck chosen on /play (${tile}) is the bot's legend and the bot plays its cards`, async ({
    page,
  }, testInfo) => {
    const DECK = TOURNAMENT_DECKS.find((deck) => deck.id === id)!;
    const cards = new Set([DECK.champion, ...DECK.mainDeck.map((entry) => entry.name)]);
    test.setTimeout(90_000);
    await openPlay(page);
    await chooseMode(page, "Bot");
    const deckWindow = await openOpponentDeckWindow(page);

    for (const name of ["All", "Yours", "Starter", "Tournament"]) {
      await expect(deckWindow.getByRole("button", { name, exact: true })).toBeVisible();
    }
    await deckWindow.getByRole("button", { name: "Tournament", exact: true }).click();
    const deck = deckTile(page, DECK.id);
    await expect(deck).toContainText(tile);
    await expect(deck).toContainText(`${placing}, Las Vegas Regional`);
    await deck.click();

    await expect(page.getByTestId("play-opponent")).toContainText(`Bot with ${tile.split(",")[0]}`);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await testInfo.attach("play-tournament-opponent", {
      body: await page.screenshot(),
      contentType: "image/png",
    });

    await page.getByRole("link", { name: "Play vs Bot" }).click();
    await expect(page).toHaveURL(new RegExp(`[?&]p2=${DECK.id}`));
    await expect(page.getByTestId("match-table")).toBeVisible();

    await passSetup(page);
    const keep = page.getByRole("button", { name: "Keep hand" });
    await expect(keep).toBeVisible();
    await keep.click();
    const start = page.getByRole("button", { name: "Start game" });
    const turn = header(page).getByText(/^Turn \d/);
    await expect(start.or(turn)).toBeVisible();
    if (await start.isVisible()) await start.click();
    await expect(turn).toBeVisible();

    // The opponent's Legend Zone is the tournament deck's legend.
    const legend = page.getByRole("region", { name: "Bot's Legend" });
    await expect(legend).toBeVisible();
    const legendCards = await legend
      .getByRole("img")
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label") ?? ""));
    expect(legendCards.join(" | ")).toContain(DECK.legend);

    await page.getByLabel("Skip animation").check();
    let played: string | null = null;
    let log = "";
    for (let turnIndex = 0; turnIndex < 4 && played === null; turnIndex++) {
      await waitForMyTurn(page);
      log = await readLog(page);
      played = botPlayedDeckCard(log, cards);
      if (played !== null) break;
      if (
        await page
          .getByTestId("game-result")
          .isVisible()
          .catch(() => false)
      )
        break;
      await endTurn(page);
    }
    expect(played, `Turn log:\n${log}`).not.toBeNull();
    testInfo.annotations.push({
      type: "observed",
      description: `Opponent legend: ${DECK.legend}; Bot played ${played} from ${DECK.name}`,
    });

    // Reload resumes the match with the same opponent deck and legend.
    await page.reload();
    await expect(page.getByTestId("match-table")).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`[?&]p2=${DECK.id}`));
    const reloadedLegend = await page
      .getByRole("region", { name: "Bot's Legend" })
      .getByRole("img")
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label") ?? ""));
    expect(reloadedLegend.join(" | ")).toContain(DECK.legend);
    await testInfo.attach("play-tournament-match", {
      body: await page.screenshot(),
      contentType: "image/png",
    });
  });
}
