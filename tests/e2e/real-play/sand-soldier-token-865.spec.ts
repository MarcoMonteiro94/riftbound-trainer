import { expect } from "@playwright/test";
import {
  activateAbility,
  chooseTarget,
  passChain,
  playFromHand,
  mightOf,
  regionCards,
  startMatch,
} from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 1;

// #865: the official gallery has no public Sand Soldier token print, so the board draws a
// token frame with its name, type and Might over the creator card art (Azir - Emperor of the
// Sands) cropped as the backdrop. Seed 1 + the Azir deck opens with Doran's Shield; playing
// it unlocks Azir's ability, which creates the Sand Soldier in the Base.
test("Sand Soldier shows Azir's art behind its name, type and Might", async ({ page, proof }) => {
  proof.seed = SEED;
  await startMatch(page, { deck: "azir", seed: SEED, skipAnimation: true });
  const base = page.getByRole("region", { name: "Your Base" });
  const soldier = base.getByRole("img", { name: /^Sand Soldier/ });

  await playFromHand(page, "Doran's Shield");
  await activateAbility(page, "Azir", "Play a 2 Might Sand Soldier");
  await chooseTarget(page, "Doran's Shield");
  await passChain(page);

  await expect(soldier).toBeVisible();
  const label = (await regionCards(page, "Your Base")).find((l) => l.startsWith("Sand Soldier"));
  expect(label, "Sand Soldier in the Base").toContain("Sand Soldier");
  const might = mightOf(label!);
  expect(might, "Sand Soldier Might in its accessible name").not.toBeNull();

  const placeholder = soldier.getByTestId("token-placeholder");
  await expect(placeholder).toBeVisible();
  await expect(placeholder).toContainText("Sand Soldier");
  await expect(placeholder).toContainText("Unit token");
  await expect(soldier).toContainText(String(might));

  const backdrop = placeholder.getByTestId("token-backdrop-art");
  await expect(backdrop).toBeVisible();
  await expect
    .poll(async () => backdrop.evaluate((el) => (el as HTMLImageElement).naturalWidth), {
      timeout: 10_000,
    })
    .toBeGreaterThan(100);

  const cardBox = (await soldier.boundingBox())!;
  const artBox = (await backdrop.boundingBox())!;
  const inner = (await placeholder.boundingBox())!;
  expect(artBox.width).toBeGreaterThan(cardBox.width * 0.5);
  expect(artBox.height).toBeGreaterThan(cardBox.height * 0.5);
  expect(inner.width).toBeLessThanOrEqual(cardBox.width + 1);
  expect(inner.height).toBeLessThanOrEqual(cardBox.height + 1);

  proof.note(`Sand Soldier token: ${label}; creator art ${await backdrop.getAttribute("src")}`);
  await proof.shot("sand-soldier-token");
});
