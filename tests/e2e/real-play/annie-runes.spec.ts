import { expect } from "@playwright/test";
import { passChain, playFromHand, startMatch } from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 3;

// Annie - Dark Child: "At the end of your turn, ready 2 runes". A decisão escolhe até 2 runes
// exaustas (stepper por tipo de rune) e elas voltam a ficar prontas. Seed 3 + annie: Mystic
// Poro (custo 2) gasta as 2 runes da vez 1.
test("Annie readies two runes at the end-of-turn decision", async ({ page, proof }) => {
  proof.seed = SEED;
  await startMatch(page, { deck: "annie", seed: SEED });
  await playFromHand(page, "Mystic Poro");
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await passChain(page);
  await page.getByRole("button", { name: /^End Turn/ }).click();

  const decision = page.getByTestId("decision");
  await expect(decision).toContainText("Annie - Dark Child: ready up to 2 runes");
  const runes = page.getByRole("heading", { name: /Runes.*exhausted/i }).last();
  proof.note(`Before: ${(await runes.textContent())?.replace(/\s+/g, " ")}`);
  await proof.shot("1-decision");
  const more = page.getByRole("button", { name: "More: Fury Rune" });
  if (await more.isVisible()) {
    await more.click();
    await more.click();
  } else {
    // Celular: o painel não lista, escolhe-se as runes na mesa.
    const onTable = page.getByRole("button", { name: /^Choose Fury Rune, exhausted/ });
    await onTable.nth(0).click();
    await onTable.nth(1).click();
  }
  await expect(decision).toContainText("2 of up to 2 chosen");
  // O bot joga a vez dele na hora: grava cada texto do contador de runes para pegar o estado
  // logo após o Confirm, antes da vez seguinte.
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { __runeTexts: string[] }).__runeTexts = seen;
    const read = () => {
      const heads = [...document.querySelectorAll("h3")]
        .map((h) => h.textContent?.replace(/\s+/g, " ").trim() ?? "")
        .filter((t) => /^Runes/i.test(t));
      const mine = heads[heads.length - 1];
      if (mine && seen[seen.length - 1] !== mine) seen.push(mine);
    };
    new MutationObserver(read).observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
  await decision.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __runeTexts: string[] }).__runeTexts))
    .toContain("Runes · 2 ready · 0 exhausted");
  const seen = await page.evaluate(
    () => (window as unknown as { __runeTexts: string[] }).__runeTexts,
  );
  proof.note(`Rune counter after Confirm: ${seen.join(" → ")}`);
  await proof.check("Runes after Annie's decision", runes, {
    expected: "Runes · 2 ready · 0 exhausted right after Confirm",
    observed: seen.join(" → "),
    pad: 60,
  });
});
