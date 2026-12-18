import { expect } from "@playwright/test";
import {
  chainAction,
  chooseTarget,
  endTurn,
  observe,
  passChain,
  playFromHand,
  startMatch,
} from "../../../scripts/play/driver";
import { expectChainEmpty } from "../helpers";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

// #829: Temporal Breach and Chronobreak read `ownerOf` of a banished token after
// the token ceased to exist (186.1), crashing the engine. Each test plays a real
// match from the hand (fixed deck + seed), puts a Mech token on a battlefield,
// banishes it and checks the chain resolves and the game stays in the Main Phase.

async function prepareMechOnBattlefield(page: import("@playwright/test").Page): Promise<void> {
  // Turn 2: play Iterative Design (Mech token to the Base).
  await endTurn(page);
  await playFromHand(page, "Iterative Design");
  await passChain(page);
  await endTurn(page);
  // Turn 3: move the ready Mech token to a battlefield and close the Showdown.
  await page
    .getByRole("button", { name: /^Move Mech/ })
    .first()
    .click();
  await page
    .getByRole("button", { name: /^Move here/ })
    .first()
    .click();
  const passFocus = page.getByRole("button", { name: "Pass Focus" });
  if (await passFocus.isVisible().catch(() => false)) await passFocus.click();
  await expect(page.getByRole("img", { name: /^Mech, unit/ })).toHaveCount(1);
}

async function expectCleanResolution(
  page: import("@playwright/test").Page,
  errors: readonly string[],
  proof: {
    note(text: string): void;
    shot(name: string): Promise<void>;
    check: (
      name: string,
      element: import("@playwright/test").Locator,
      values: { expected: string; observed: string; pad?: number },
    ) => Promise<void>;
  },
): Promise<void> {
  await expect(page.getByTestId("error-boundary")).toHaveCount(0);
  await expect(page.getByRole("img", { name: /^Mech, unit/ })).toHaveCount(0);
  await expectChainEmpty(page);
  await expect(page.getByTestId("match-header")).toContainText("Your turn · Main");
  await expect(chainAction(page)).toHaveText("End Turn");
  const snap = await observe(page);
  proof.note(
    `After resolution: turn ${snap.turn}, seq ${snap.seq}, hand ${snap.hand.length} cards, base ${snap.base.length} cards`,
  );
  await proof.shot("2-after-resolution");
  await proof.check("Board after resolution", page.getByTestId("match-table"), {
    expected: "Mech token gone, chain empty, Your turn · Main phase, no error boundary",
    observed: `Mech count 0; chain empty; header "Your turn · Main phase"; error-boundary 0; errors ${errors.length}`,
  });
  expect(errors).toEqual([]);
}

test("Temporal Breach banishes a token without crashing", async ({ page, proof }) => {
  proof.seed = 17;
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });
  await startMatch(page, { deck: "ekko-breach", seed: 17, skipAnimation: true });
  await prepareMechOnBattlefield(page);
  proof.note("Mech token moved to a battlefield; Base shows no Mech");
  await proof.shot("1-token-on-battlefield");

  await page.waitForFunction(() => {
    const button = [...document.querySelectorAll("button")].find((el) =>
      /^Select Temporal Breach,/.test(el.getAttribute("aria-label") ?? ""),
    );
    return button !== undefined && !(button as HTMLButtonElement).disabled;
  });
  await playFromHand(page, "Temporal Breach");
  const decision = page.getByTestId("decision");
  await expect(decision).toContainText("Temporal Breach: banish 1 unit");
  await chooseTarget(page, "Mech");
  await proof.shot("1b-target-chosen");
  await passChain(page);
  await expectCleanResolution(page, errors, proof);
});

test("Chronobreak banishes a friendly token without crashing", async ({ page, proof }) => {
  proof.seed = 3;
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });
  await startMatch(page, { deck: "ekko-breach", seed: 3, skipAnimation: true });
  await prepareMechOnBattlefield(page);
  proof.note("Mech token moved to a battlefield; Base shows no Mech");
  await proof.shot("1-token-on-battlefield");

  await page.waitForFunction(() => {
    const button = [...document.querySelectorAll("button")].find((el) =>
      /^Select Chronobreak,/.test(el.getAttribute("aria-label") ?? ""),
    );
    return button !== undefined && !(button as HTMLButtonElement).disabled;
  });
  await playFromHand(page, "Chronobreak");
  const amount = page.getByTestId("decision").getByRole("spinbutton", { name: "Amount" });
  await expect(amount).toBeVisible();
  await amount.fill("1");
  await page.getByTestId("decision").getByRole("button", { name: "Confirm" }).click();
  await proof.shot("1b-paid-one-power");
  await passChain(page);
  await expectCleanResolution(page, errors, proof);
});
