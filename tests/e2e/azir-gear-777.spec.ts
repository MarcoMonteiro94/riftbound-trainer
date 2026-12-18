import { expect, test } from "@playwright/test";

// #777, played from the hand against the bot, with no injected state: an Azir deck saved
// locally (the way a player imports one) and a fixed seed whose opening hand has Soul Sword.
// Azir's Sand Soldier gets Weaponmaster, the Gear attaches to it and its Might shows the
// printed "+1" on top of the token's 2. The Sand Soldier has no print in the card source
// (RiftHunt lists only text mentions), so it renders as a named token tile, not a card image.
const GEAR = [
  "Doran's Shield",
  "Soul Sword",
  "Guardian Angel",
  "Hand Hammer",
  "Protector's Shield",
  "Brutalizer",
  "Sacred Shears",
];
const list = {
  legend: "Azir - Emperor of the Sands",
  champion: "Azir - Sovereign",
  mainDeck: [
    { name: "Azir - Sovereign", count: 2 },
    ...GEAR.map((name) => ({ name, count: 3 })),
    { name: "Clockwork Keeper", count: 3 },
    { name: "Apprentice Smith", count: 3 },
    { name: "Sunlit Guardian", count: 3 },
    { name: "Royal Entourage", count: 3 },
    { name: "Honest Broker", count: 3 },
    { name: "Vanguard Captain", count: 1 },
  ],
  runes: [
    { name: "Calm Rune", count: 6 },
    { name: "Order Rune", count: 6 },
  ],
  battlefields: ["Abandoned Hall", "Altar to Unity", "Aspirant's Climb"],
};

test("Azir plays Soul Sword, makes a Sand Soldier and Weaponmaster attaches it (+1 Might)", async ({
  page,
}, testInfo) => {
  await page.addInitScript((deck) => {
    window.localStorage.setItem(
      "riftbound.localDecks",
      JSON.stringify([{ id: "local-azir", name: "Azir", list: deck, updatedAt: 1, isLegal: true }]),
    );
  }, list);
  await page.goto("/practice?seed=6&p1=local-azir&first=p1&setup=auto&level=facil");
  await page.getByRole("button", { name: "Keep hand" }).click();
  await page.getByRole("button", { name: "Start game" }).click();

  const base = page.getByRole("region", { name: "Your Base" });
  const decision = page.getByTestId("decision");

  await page.getByRole("button", { name: /^Select Soul Sword/ }).click();
  await page.getByRole("button", { name: "Confirm play" }).click();
  await expect(base.getByRole("img", { name: /^Soul Sword, gear/ })).toBeVisible();

  await page.getByRole("button", { name: /^Abilities of Azir/ }).click();
  await page
    .getByRole("button", { name: /^Activate: Play a 2 Might Sand Soldier unit token to your base/ })
    .click();

  await expect(decision).toContainText(
    "Sand Soldier (Weaponmaster): attach up to 1 Equipment to it",
  );
  await expect(
    base.getByRole("img", { name: /^Sand Soldier, unit, cost 0, 2 Might/ }),
  ).toBeVisible();
  // Desktop lists the choice in the decision panel; the phone picks it on the table.
  const pick =
    testInfo.project.name === "desktop"
      ? decision.getByRole("button", { name: /Soul Sword \(in your Base, unequipped\)/ })
      : page.getByRole("button", { name: /^Choose Soul Sword/ });
  await pick.click();
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(decision).toContainText("No decision pending.");

  // The Gear is attached and its Might Bonus is on the unit: 2 + 1.
  await expect(
    base.getByRole("img", {
      name: /^Sand Soldier, unit, cost 0, 3 Might, .*Weaponmaster, with Soul Sword attached$/,
    }),
  ).toBeVisible();
  await expect(base.getByRole("img", { name: /^Soul Sword, gear.*attached$/ })).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath(`azir-sand-soldier-gear-${testInfo.project.name}.png`),
  });
});
