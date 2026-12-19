import { expect, type Page } from "@playwright/test";
import {
  answer,
  endTurn,
  handLabels,
  playFromHand,
  startMatch,
  type DeckFile,
} from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 1;

// Bot deck: Gust (3) plus 12 distinct cards costing 7+ (never payable on its second turn with
// 5 runes), so Gust is the bot's only play once the player's unit reaches a battlefield. The
// legend (Draven, fury/chaos) and champion (cost 6) keep the list legal and unplayable early.
const BOT_DECK: DeckFile = {
  legend: "Draven - Glorious Executioner",
  champion: "Draven - Audacious",
  mainDeck: [
    { name: "Gust", count: 3 },
    { name: "Angler Wyrm", count: 3 },
    { name: "Baron Nashor", count: 3 },
    { name: "Beast Below", count: 3 },
    { name: "Downwell", count: 3 },
    { name: "Drakehound Packmaster", count: 3 },
    { name: "Dunebreaker", count: 3 },
    { name: "Eclipse Dragon", count: 3 },
    { name: "Inviolus Vox", count: 3 },
    { name: "Maduli the Gatekeeper", count: 3 },
    { name: "Magma Wurm", count: 3 },
    { name: "Mindsplitter", count: 3 },
    { name: "Ocean Drake", count: 3 },
  ],
  runes: [{ name: "Fury Rune", count: 12 }],
  battlefields: ["Zaun Warrens", "Ruined Monastery", "Minefield"],
};

const logText = async (page: Page): Promise<string> =>
  (await page
    .getByTestId("turn-log")
    .innerText()
    .catch(() => "")) ?? "";

const battlefieldCards = async (page: Page): Promise<string[]> =>
  page
    .getByRole("region", { name: /^Battlefield / })
    .getByRole("img")
    .evaluateAll((els) => els.map((el) => el.getAttribute("aria-label") ?? "").filter(Boolean));

// #826: o bot heurístico não jogava feitiços cujo efeito cai em returnToHand/kill/banish/
// ready/add/chooseMode/createDelayed/eachPlayer (valor 0 -> -1). Seed 1 + Azir (p1):
// Clockwork Keeper abre na mão e vai ao battlefield na vez 2; o bot (BOT_DECK com 3 Gust,
// level mestre) tem Gust na mão na vez 2 e devolve o Keeper para a mão do jogador. Tudo
// jogado pela UI, sem estado injetado.
test("the bot plays Gust to return the player's battlefield unit to hand", async ({
  page,
  proof,
}) => {
  test.setTimeout(180_000);
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/826",
  });
  proof.seed = SEED;
  await startMatch(page, {
    deck: "azir",
    opponent: BOT_DECK,
    seed: SEED,
    skipAnimation: true,
    level: "mestre",
  });

  const opening = await handLabels(page);
  proof.note(`Opening hand: ${opening.map((label) => label.replace(/^Select /, "")).join(" | ")}`);
  expect(opening.some((label) => label.startsWith("Select Clockwork Keeper,"))).toBe(true);

  await playFromHand(page, "Clockwork Keeper");
  await answer(page, false);
  await endTurn(page);

  await page
    .getByRole("button", { name: /^Move Clockwork Keeper/ })
    .first()
    .click();
  const moveHere = page.getByRole("button", { name: /^Move here:/ }).first();
  const battlefield = ((await moveHere.textContent()) ?? "").replace(/^Move here:\s*/, "").trim();
  await moveHere.click();
  const passFocus = page.getByRole("button", { name: "Pass Focus" });
  if (await passFocus.isVisible({ timeout: 1_500 }).catch(() => false)) await passFocus.click();

  await expect
    .poll(async () =>
      (await battlefieldCards(page)).some((label) => label.startsWith("Clockwork Keeper,")),
    )
    .toBe(true);
  proof.note(`Clockwork Keeper moved to ${battlefield}: ${await battlefieldCards(page)}`);
  await proof.shot("1-keeper-at-battlefield");

  await endTurn(page);

  // No celular o log fica na folha fechada atrás de "Board log".
  const boardLog = page.getByRole("button", { name: "Board log" });
  if (await boardLog.isVisible().catch(() => false)) await boardLog.click();
  const showEarlier = page.getByRole("button", { name: "Show earlier turns" });
  if (await showEarlier.isVisible().catch(() => false)) await showEarlier.click();
  await expect(page.getByTestId("turn-log")).toContainText("Bot played Gust");
  const log = await logText(page);
  proof.note(`Turn log after the bot's turn: ${log.replace(/\s+/g, " ").slice(-320)}`);
  expect(log).toContain("Bot played Gust");
  expect(log).toMatch(/Clockwork Keeper returned to your hand/i);
  const hand = await handLabels(page);
  const board = await battlefieldCards(page);
  proof.note(`Hand: ${hand.map((label) => label.replace(/^Select /, "")).join(" | ")}`);
  proof.note(`Battlefields after Gust: ${board.join(" | ")}`);
  expect(hand.some((label) => label.startsWith("Select Clockwork Keeper,"))).toBe(true);
  expect(board.some((label) => label.startsWith("Clockwork Keeper,"))).toBe(false);
  await proof.shot("2-gust-returned-keeper");
  await proof.check("Turn log line", page.getByTestId("turn-log"), {
    expected: "Bot played Gust · Clockwork Keeper returned to your hand",
    observed: log.replace(/\s+/g, " ").slice(-220),
    pad: 20,
  });
});
