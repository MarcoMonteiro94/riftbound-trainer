import fs from "node:fs";
import path from "node:path";
import { expect } from "@playwright/test";
import { realPlayUse, test } from "./support";
// O guarda exige o driver compartilhado em todo spec; aqui ele só garante a mesma base de jogo.
import { escapeRe } from "../../../scripts/play/driver";

test.use(realPlayUse);

// Import (#716): uma lista do site com "Rune Pool:" e "Sideboard:" é lida sem avisos, com
// Legend, Champion e as 12 runes na prévia. O texto é a lista real usada no teste unitário.
test("Importing a list with a Rune Pool header fills Legend, Champion and Runes", async ({
  page,
  proof,
}) => {
  const list = fs.readFileSync(
    path.join(process.cwd(), "tests/unit/cards/fixtures/deck-text/vex-gloomist-rune-pool.txt"),
    "utf8",
  );
  await page.goto("/decks/import");
  await page.getByTestId("import-text").fill(list);
  const preview = page.getByTestId("import-preview");
  await expect(page.getByTestId("import-legend")).toHaveText("Vex - Gloomist");
  await expect(page.getByTestId("import-champion")).toHaveText("Vex - Apathetic");
  await expect(preview).toContainText(new RegExp(`${escapeRe("Runes")}\\s*12`));
  proof.note(`Preview: ${(await preview.textContent())?.replace(/\s+/g, " ").slice(0, 300)}`);
  await proof.shot("1-import-preview");
  await proof.check("Import preview", preview, {
    expected: "Legend Vex - Gloomist, Champion Vex - Apathetic, Runes 12",
    observed: (await preview.textContent())?.replace(/\s+/g, " ").slice(0, 200) ?? "",
    pad: 20,
  });
});
