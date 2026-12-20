import { expect } from "@playwright/test";
import { handLabels, startMatch } from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 1;

// Rematch (#666): "New game" sorteia outra seed (mãos novas); "Replay same shuffle" mantém a seed.
test("New game changes the seed and Replay same shuffle keeps it", async ({ page, proof }) => {
  proof.seed = SEED;
  await startMatch(page, { deck: "azir", seed: SEED });
  const firstHand = await handLabels(page);
  const seedOf = () => new URL(page.url()).searchParams.get("seed");
  expect(seedOf()).toBe(String(SEED));

  const concede = async () => {
    const concedeButton = page.getByRole("button", { name: "Concede", exact: true });
    if (!(await concedeButton.isVisible())) {
      await page.getByRole("button", { name: /^Menu/ }).first().click();
    }
    await concedeButton.click();
    await page.getByRole("button", { name: "Concede game" }).click();
    await expect(page.getByTestId("game-result")).toBeVisible();
    await expect(page.getByText("You conceded.")).toBeVisible();
  };

  const begin = async () => {
    await page.getByRole("button", { name: "Keep hand" }).click();
    const start = page.getByRole("button", { name: "Start game" });
    const turn = page.locator("header").getByText(/^Turn \d/);
    await expect(start.or(turn)).toBeVisible();
    if (await start.isVisible()) await start.click();
    await expect(turn).toBeVisible();
  };

  await concede();
  await page.getByRole("button", { name: "Replay same shuffle" }).first().click();
  await begin();
  await expect.poll(() => handLabels(page)).toEqual(firstHand);
  proof.note(`Replay same shuffle: seed ${seedOf()}, same opening hand`);

  await concede();
  await page.getByRole("button", { name: "New game" }).first().click();
  await begin();
  await expect.poll(seedOf).not.toBe(String(SEED));
  const newSeed = seedOf();
  const newHand = await handLabels(page);
  proof.note(`New game: seed ${SEED} -> ${newSeed}`);
  expect(newHand.join("|")).not.toBe(firstHand.join("|"));
  await proof.shot("new-game-new-seed");
  await proof.check("New game hand", page.getByRole("list", { name: "Cards in your hand" }), {
    expected: `A different seed than ${SEED} and a different opening hand`,
    observed: `seed ${newSeed}; hand ${newHand.join(", ")}`,
    pad: 20,
  });
});
