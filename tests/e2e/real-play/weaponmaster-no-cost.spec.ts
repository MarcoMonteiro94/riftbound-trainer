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

const SEED = 8;

// #787: Garen deck with Nazuman Ntofo (Equip [1]) and Veteran Poro (Weaponmaster).
// Seed 8 opens with both plus Daring Poro. Turn 1 Nazuman stays in the Base; turn 2
// Daring Poro (2) and Veteran Poro (2) spend every ready Rune: no pool and no ready
// Rune can pay the Equip [1], so Weaponmaster must not offer the prompt and no Gear
// attaches.
test("Weaponmaster is not offered when no Equip cost can be paid", async ({ page, proof }) => {
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/787",
  });
  proof.seed = SEED;
  await startMatch(page, { deck: "garen-weaponmaster", seed: SEED });

  await playFromHand(page, "Nazuman Ntofo");
  await endTurn(page);
  await playFromHand(page, "Daring Poro");
  await playFromHand(page, "Veteran Poro");
  await passChain(page);

  const decision = page.getByTestId("decision");
  await expect(decision).toContainText("No decision pending.");
  await expect(decision).not.toContainText("Weaponmaster");
  const cards = await regionCards(page, "Your Base");
  proof.note(`Base after Veteran Poro: ${JSON.stringify(cards)}`);
  const gear = cards.find((label) => label.startsWith("Nazuman Ntofo")) ?? "";
  proof.note(`Nazuman Ntofo label: ${gear}`);
  await proof.check(
    "Nazuman Ntofo stays unequipped",
    page.getByRole("region", { name: "Your Base" }).getByRole("img", { name: /^Nazuman Ntofo/ }),
    {
      expected: "Nazuman Ntofo … unequipped (no Weaponmaster prompt, no Equip paid)",
      observed: gear,
    },
  );
  expect(cards.some((label) => label.startsWith("Veteran Poro"))).toBe(true);
  expect(gear).not.toContain("attached");
  expect(cards.join(" | ")).not.toContain("with Nazuman Ntofo attached");
  await proof.shot("no-weaponmaster-prompt");
});
