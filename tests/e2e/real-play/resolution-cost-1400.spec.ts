import { expect, type Page } from "@playwright/test";
import {
  answer,
  endTurn,
  playFromHand,
  regionCards,
  startMatch,
} from "../../../scripts/play/driver";
import { PORTAL_DECK, VIKTOR_DECK } from "./decks";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 5;

/** O cabeçalho das runas; o diálogo da pergunta o esconde da árvore acessível. */
const runes = (page: Page) =>
  page
    .getByRole("region", { name: "You: Runes", includeHidden: true })
    .getByRole("heading", { includeHidden: true });

// #1400: "you may pay [body] to ready a unit here" com o Rune Pool vazio.
test("Portable Portal asks for [body] and recycles a rune to ready the unit", async ({
  page,
  proof,
}, testInfo) => {
  test.setTimeout(120_000);
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/1400",
  });
  proof.seed = SEED;
  await startMatch(page, {
    deck: PORTAL_DECK,
    opponent: VIKTOR_DECK,
    seed: SEED,
    skipAnimation: true,
  });
  await playFromHand(page, "Pit Rookie");
  await expect.poll(async () => (await regionCards(page, "Your Base")).join()).toContain("Rookie");
  await endTurn(page);

  // Move o Pit Rookie para um battlefield vazio: conquista, e a unidade fica exhausted.
  await page.getByRole("button", { name: /^Move Pit Rookie/ }).click();
  await page
    .getByRole("button", { name: /^Move here/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Pass Focus" }).click();
  // Monastery of Hirana pergunta ao conquistar; sem buff, só há "No".
  await answer(page, false);
  const portal = page.getByRole("button", { name: /^Select Portable Portal.*, playable$/ });
  await expect(portal).toBeVisible();
  await expect
    .poll(async () => (await regionCards(page, "Battlefield Monastery of Hirana")).join())
    .toContain("exhausted");
  await portal.click();
  // 4 runas antes do Portal.
  await expect(runes(page)).toHaveText("Runes · 4 ready · 0 exhausted");
  await page.getByRole("button", { name: "Play here: Monastery of Hirana" }).click();
  const question = page.getByRole("group", { name: "Yes or no" });
  const lead = question.getByText(/Portable Portal: pay/);
  await expect(lead).toContainText("ready a unit here");
  const viewport = page.viewportSize()!;
  // #1400/#1414: a pergunta cabe sem corte e os dois botões ficam na tela.
  const overflow = await lead.evaluate((element) => ({
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
    scrollHeight: element.scrollHeight,
    clientHeight: element.clientHeight,
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 1);
  expect(overflow.scrollHeight).toBeLessThanOrEqual(overflow.clientHeight + 1);
  const yes = question.getByRole("button", { name: "Yes" });
  await expect(yes).toBeEnabled();
  await expect(question.getByRole("button", { name: "No", exact: true })).toBeVisible();
  for (const name of ["Yes", "No"] as const) {
    const box = await question.getByRole("button", { name, exact: true }).boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width + 0.5);
    expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height + 0.5);
  }
  await proof.shot("2-payment-question");
  await page.screenshot({
    path: testInfo.outputPath(`portal-question-${viewport.width}.png`),
  });

  // O Portal custou 2 Energy com as runas já exhausted: nada no pool para o [body].
  await expect(runes(page)).toHaveText("Runes · 2 ready · 2 exhausted");
  await yes.click();
  const ready = async () =>
    (await regionCards(page, "Battlefield Monastery of Hirana")).find((label) =>
      label.includes("Pit Rookie"),
    ) ?? "";
  await expect.poll(ready).toMatch(/Pit Rookie.*, ready/);
  // Uma runa exhausted foi reciclada.
  await expect(runes(page)).toHaveText("Runes · 2 ready · 1 exhausted");
  proof.note(`Pit Rookie: ${await ready()}; ${await runes(page).textContent()}`);
  await proof.shot("3-unit-ready-rune-recycled");
});
