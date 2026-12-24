import { expect } from "@playwright/test";
import {
  endTurn,
  handCard,
  mightOf,
  passChain,
  playFromHand,
  regionCards,
  startMatch,
} from "../../../scripts/play/driver";
import { IDLE_BOT_DECK } from "./decks";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 8;
const BATTLEFIELD = "Aspirant's Climb";

// #830: Kato the Arm prints only [Deflect], not [Weaponmaster]. Played from the hand with an
// Equipment in the Base and resources to pay its Equip, Kato must not offer the Weaponmaster
// prompt; after moving to a battlefield, the friendly Daring Poro there gets Deflect (not
// Weaponmaster) and +3 Might (Kato's Might) this turn.
test("Kato the Arm grants only Deflect and no Weaponmaster", async ({ page, proof }) => {
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/830",
  });
  proof.seed = SEED;
  await startMatch(page, {
    deck: "kato",
    opponent: IDLE_BOT_DECK,
    seed: SEED,
    skipAnimation: true,
  });

  // Turn 1: Daring Poro enters the Base.
  await playFromHand(page, "Daring Poro");
  await endTurn(page);

  // Turn 2: Nazuman Ntofo stays unequipped in the Base; Daring Poro conquers our battlefield.
  await playFromHand(page, "Nazuman Ntofo");
  await page
    .getByRole("button", { name: /^Move Daring Poro/ })
    .first()
    .click();
  await page.getByRole("button", { name: `Move here: ${BATTLEFIELD}` }).click();
  await page.getByRole("button", { name: "Pass Focus" }).click();
  await expect(page.getByText("Controlled by you")).toBeVisible();
  await endTurn(page);

  // Turn 3: Kato enters the Base with Nazuman Ntofo available and 1 unequipped Rune left.
  await handCard(page, "Kato the Arm").click();
  await page.getByRole("button", { name: "Play here: Your Base" }).click();
  const base = page.getByRole("region", { name: "Your Base" });
  const kato = base.getByRole("img", { name: /^Kato the Arm/ });
  await expect(kato).toBeVisible();

  const decision = page.getByTestId("decision");
  await expect(decision).toContainText("No decision pending.");
  await expect(decision).not.toContainText("Weaponmaster");
  const katoLabel = (await kato.getAttribute("aria-label")) ?? "";
  const gearLabel =
    (await regionCards(page, "Your Base")).find((label) => label.startsWith("Nazuman Ntofo")) ?? "";
  proof.note(`Kato in the Base after being played: ${katoLabel}`);
  proof.note(
    `Decision after playing Kato: ${(await decision.textContent())?.replace(/\s+/g, " ").trim()}`,
  );
  proof.note(`Nazuman Ntofo in the Base: ${gearLabel}`);
  expect(katoLabel).toContain("Deflect 1");
  expect(katoLabel).not.toContain("Weaponmaster");
  expect(gearLabel).not.toContain("attached");
  await proof.shot("1-kato-played-no-weaponmaster");
  await proof.check("Kato the Arm in the Base", kato, {
    expected: "Kato the Arm, unit, cost 4, 3 Might, exhausted, Deflect 1",
    observed: katoLabel,
    pad: 60,
  });

  // Turn 4: Kato moves to the battlefield holding Daring Poro.
  await endTurn(page);
  const field = page.getByRole("region", { name: `Battlefield ${BATTLEFIELD}` });
  const poroAtField = async () =>
    (await regionCards(page, new RegExp(BATTLEFIELD))).find((label) =>
      label.startsWith("Daring Poro"),
    ) ?? "";
  const poroBefore = await poroAtField();
  proof.note(`Daring Poro before Kato moves: ${poroBefore}`);
  expect(mightOf(poroBefore)).toBe(2);
  expect(poroBefore).not.toContain("Deflect");
  expect(poroBefore).not.toContain("Weaponmaster");

  await page
    .getByRole("button", { name: /^Move Kato the Arm/ })
    .first()
    .click();
  await page.getByRole("button", { name: `Move here: ${BATTLEFIELD}` }).click();
  await passChain(page);
  await expect.poll(async () => mightOf(await poroAtField())).toBe(5);

  const poroAfter = await poroAtField();
  proof.note(`Daring Poro after Kato moves: ${poroAfter}`);
  await expect(field.getByRole("img", { name: /^Daring Poro/ })).toHaveAccessibleName(/Deflect 1/);
  await expect(field.getByRole("img", { name: /^Daring Poro/ })).not.toHaveAccessibleName(
    /Weaponmaster/,
  );
  expect(mightOf(poroAfter)).toBe(5);
  expect(poroAfter).toContain("Deflect 1");
  expect(poroAfter).not.toContain("Weaponmaster");
  const katoAtField = (await regionCards(page, new RegExp(BATTLEFIELD))).find((label) =>
    label.startsWith("Kato the Arm"),
  );
  expect(katoAtField).toContain("Deflect 1");
  expect(katoAtField).not.toContain("Weaponmaster");
  await proof.check(
    "Daring Poro after Kato moves",
    field.getByRole("img", { name: /^Daring Poro/ }),
    {
      expected: "Daring Poro, unit, cost 2, 5 Might, ready, Deflect 1, Assault 1",
      observed: poroAfter,
      pad: 60,
    },
  );
  await proof.shot("2-poro-deflect-five-might");
});
