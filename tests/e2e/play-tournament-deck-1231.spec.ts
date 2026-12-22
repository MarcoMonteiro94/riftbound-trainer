import { expect, test, type Page } from "@playwright/test";
import { TOURNAMENT_DECKS } from "../../src/lib/sim/cards";
import { endTurn } from "../../scripts/play/driver";
import { passSetup } from "./helpers";

// #1231: choosing a tournament deck as the Opponent deck on /play starts a real
// bot match with that legend and the bot plays cards from the chosen list,
// on desktop (1440x900) and phone (390x844).

const DECK = TOURNAMENT_DECKS.find((deck) => deck.id === "kennen-heart-of-the-tempest")!;
const DECK_CARDS = new Set([DECK.champion, ...DECK.mainDeck.map((entry) => entry.name)]);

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

function botPlayedDeckCard(log: string): string | null {
  for (const match of log.matchAll(/Bot played ([^\n]+)/g)) {
    const played = match[1]!.trim();
    for (const name of DECK_CARDS) {
      if (played === name || played.startsWith(`${name} `) || played.startsWith(`${name},`)) {
        return name;
      }
    }
  }
  return null;
}

test("a tournament deck chosen on /play is the bot's legend and the bot plays its cards", async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  await page.goto("/play");
  const setup = page.getByTestId("prematch");
  await expect(setup).toBeVisible();

  const groups = await setup
    .locator("#setup-opponent optgroup")
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("label")));
  expect(groups).toEqual(["Starters", "Tournament decks", "Your decks"]);

  const select = setup.locator("#setup-opponent");
  const option = await select
    .locator(`option[value="${DECK.id}"]`)
    .evaluate((node) => node.textContent ?? "");
  expect(option).toContain("Kennen – Heart of the Tempest");
  expect(option).toContain("1st");
  expect(option).toContain("Las Vegas Regional Championship 2026");

  await select.selectOption(DECK.id);
  const detail = setup.getByTestId("setup-opponent-tournament");
  await expect(detail).toContainText("Kennen - Heart of the Tempest");
  await expect(detail).toContainText("1st");
  await expect(detail).toContainText("Las Vegas Regional Championship 2026");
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
    played = botPlayedDeckCard(log);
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
