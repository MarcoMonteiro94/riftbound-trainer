import { expect } from "@playwright/test";
import { endTurn, passChain, startMatch } from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 16;

// Legend com [Empower] (Akali - Rogue Assassin): a habilidade aparece no menu da Legend assim
// que há 3 de energia + 1 Power, sem nenhuma carta jogada. Na vez 2 do jogador (4 runes).
test("Akali Legend shows Empower in its ability menu and activates it", async ({ page, proof }) => {
  proof.seed = SEED;
  // Targetless ability (#768): with auto-resolve on, the bot's priority pass can collapse the
  // chain before this proof reads it; keep the chain open so the player resolves it (#882).
  await page.addInitScript(() =>
    window.localStorage.setItem("riftbound.autoResolveTriggers", "false"),
  );
  await startMatch(page, { deck: "akali", seed: SEED });
  // Vez 1: 3 runes? Sem energia suficiente o menu da Legend nem existe.
  await expect(page.getByRole("button", { name: /^Abilities of Akali/ })).toHaveCount(0);
  await endTurn(page);

  const legend = page.getByRole("button", { name: /^Abilities of Akali/ }).first();
  await legend.click();
  const empower = page.getByRole("button", { name: /^Activate: Empower/ }).first();
  await expect(empower).toBeVisible();
  proof.note(`Menu option: "${await empower.getAttribute("aria-label")}"`);
  await proof.shot("1-menu-open");
  await proof.check("Empower in the Legend menu", empower, {
    expected: "Activate: Empower (3 Energy, Rainbow)",
    observed: (await empower.getAttribute("aria-label")) ?? "",
    pad: 40,
  });

  await empower.click();
  await expect(page.getByText("Akali - Rogue Assassin · Ability").first()).toBeAttached();
  await passChain(page);
  await expect(page.getByRole("button", { name: /^Abilities of Akali/ })).toHaveCount(0);
  const legendLabel = await page
    .getByLabel(/Akali - Rogue Assassin/)
    .first()
    .getAttribute("aria-label");
  proof.note(`Legend after resolving: ${legendLabel}`);
  await proof.shot("2-empowered");
});
