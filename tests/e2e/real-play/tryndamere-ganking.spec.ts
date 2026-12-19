import { expect } from "@playwright/test";
import {
  endTurn,
  passChain,
  playFromHand,
  regionCards,
  startMatch,
} from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 1;

// #831: Tryndamere - Wrathful prints [Ganking] ("I can move from battlefield to battlefield").
// Seed 1 + tryndamere: Tryndamere is in the opening hand; played on turn 4, moved from Your Base
// to Altar to Unity on turn 5, then on turn 6 it can Standard Move to another battlefield
// (Trifarian War Camp) instead of only returning to Your Base. Everything is played from the hand.
test("Tryndamere - Wrathful moves from one battlefield to another with Ganking (#831)", async ({
  page,
  proof,
}) => {
  test.setTimeout(120_000);
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/831",
  });
  proof.seed = SEED;
  await startMatch(page, { deck: "tryndamere", seed: SEED, skipAnimation: true });

  for (let turn = 1; turn <= 3; turn++) await endTurn(page);
  await playFromHand(page, "Tryndamere - Wrathful");
  const baseCard = async () =>
    (await regionCards(page, "Your Base")).find((label) =>
      label.startsWith("Tryndamere - Wrathful"),
    ) ?? "";
  await expect.poll(baseCard).toContain("Ganking");
  proof.note(`Turn 4 Your Base: ${await baseCard()}`);

  await endTurn(page);
  await page
    .getByRole("button", { name: /^Move Tryndamere/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Move here: Altar to Unity" }).click();
  await page.getByRole("button", { name: "Pass Focus" }).click();
  await passChain(page);
  await endTurn(page);

  const altarCard = async () =>
    (await regionCards(page, /Altar to Unity/)).find((label) =>
      label.startsWith("Tryndamere - Wrathful"),
    ) ?? "";
  await expect.poll(altarCard).toContain("ready");
  const atAltar = await altarCard();
  proof.note(`Turn 6 Altar to Unity before the battlefield-to-battlefield Move: ${atAltar}`);
  expect(atAltar).toContain("Ganking");
  await proof.shot("1-tryndamere-at-altar");

  await page
    .getByRole("button", { name: /^Move Tryndamere/ })
    .first()
    .click();
  const destinations = await page
    .getByRole("button", { name: /^Move here:/ })
    .evaluateAll((els) => els.map((el) => el.getAttribute("aria-label") ?? ""));
  proof.note(`Destinations from Altar to Unity: ${destinations.join(" | ")}`);
  expect(destinations).toContain("Move here: Trifarian War Camp");
  expect(destinations).toContain("Move here: Your Base");
  await proof.shot("2-ganking-destinations");
  await proof.check(
    "Ganking battlefield destination",
    page.getByRole("button", { name: "Move here: Trifarian War Camp" }),
    {
      expected: "Move here: Trifarian War Camp",
      observed: destinations.includes("Move here: Trifarian War Camp")
        ? "Move here: Trifarian War Camp"
        : destinations.join(" | "),
    },
  );

  await page.getByRole("button", { name: "Move here: Trifarian War Camp" }).click();
  const atTrifarian = page
    .getByRole("region", { name: "Battlefield Trifarian War Camp" })
    .getByRole("img", { name: /^Tryndamere - Wrathful,/ });
  await expect(atTrifarian).toBeVisible();
  await expect(atTrifarian).toHaveAccessibleName(/Ganking/);
  await expect(atTrifarian).toHaveAccessibleName(/exhausted/);
  const movedLabel = (await atTrifarian.getAttribute("aria-label")) ?? "";
  proof.note(`After Move here: Trifarian War Camp: ${movedLabel}`);
  expect(
    (await regionCards(page, /Altar to Unity/)).some((label) =>
      label.startsWith("Tryndamere - Wrathful"),
    ),
  ).toBe(false);
  await proof.check("Tryndamere - Wrathful at Trifarian War Camp", atTrifarian, {
    expected: "Tryndamere - Wrathful at Trifarian War Camp, exhausted, Ganking",
    observed: movedLabel,
  });
  await proof.shot("3-tryndamere-moved-to-trifarian-war-camp");
});
