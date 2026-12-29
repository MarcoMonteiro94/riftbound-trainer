import { expect, type Page } from "@playwright/test";
import {
  answer,
  answerChainWindow,
  chainAction,
  endTurn,
  handCard,
  mightOf,
  playFromHand,
  regionCards,
  startMatch,
  turnNumber,
} from "../../../scripts/play/driver";
import { withMetaCards } from "../../../scripts/play/meta";
import { HUNT_BOT_POROBOT_DECK, HUNT_FIORA_DECK, loadMetaTemplate } from "./decks";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 40;

const ravenbloomAt = async (page: Page, region: string | RegExp): Promise<string> =>
  (await regionCards(page, region)).find((label) => label.startsWith("Ravenbloom Student")) ?? "";

async function castDredgeUp(page: Page): Promise<void> {
  await handCard(page, "Dredge Up").click();
  const pay = page
    .getByRole("button", { name: /Auto pay for Dredge Up/ })
    .or(page.getByRole("button", { name: "Confirm play" }));
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    if (
      (await pay.count()) > 0 &&
      (await pay
        .first()
        .isEnabled()
        .catch(() => false))
    ) {
      await pay.first().click();
      return;
    }
    await page.waitForTimeout(50);
  }
  throw new Error("Dredge Up never offered its play button.");
}

async function confirmOrder(page: Page): Promise<void> {
  const confirm = page.getByTestId("decision").getByRole("button", { name: "Confirm order" });
  await expect(confirm).toBeVisible({ timeout: 5_000 });
  await expect(confirm).toBeEnabled();
  await confirm.click();
}

// #1285: Auto resolve resolves the whole Chain of the player, not only one lone trigger.
// Seed 40 with the HUNT_FIORA_DECK: two Ravenbloom Students leave the hand on turns 1 and 2,
// Abandoned Hall is one of the battlefields, and Dredge Up is in hand on turn 3. Moving one
// Student to the Hall and playing Dredge Up resolves the spell first (420.4.a), then puts the
// three triggers on the Chain (the Hall trigger and both Student triggers). Nothing clicks
// Resolve: the order prompt is the first decision, then the Chain resolves by itself until the
// Hall's optional prompt, and again after the answer. The proof reads both Students' Might from
// the board before and after.
test("a spell with two own triggers resolves its whole Chain without Resolve, stopping at decisions", async ({
  page,
  proof,
}) => {
  test.setTimeout(120_000);
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/1285",
  });
  proof.seed = SEED;
  await startMatch(page, {
    deck: HUNT_FIORA_DECK,
    opponent: HUNT_BOT_POROBOT_DECK,
    seed: SEED,
    level: "facil",
  });

  await playFromHand(page, "Ravenbloom Student");
  await expect.poll(() => ravenbloomAt(page, "Your Base")).toContain("2 Might");
  await endTurn(page);

  await playFromHand(page, "Ravenbloom Student");
  await expect
    .poll(
      async () =>
        (await regionCards(page, "Your Base")).filter((l) => l.startsWith("Ravenbloom Student"))
          .length,
    )
    .toBe(2);
  await endTurn(page);

  // Turn 3: one Student moves to Abandoned Hall so the Hall trigger asks its optional prompt.
  await page
    .getByRole("button", { name: /^Move Ravenbloom Student/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Move here: Abandoned Hall" }).click();
  const passFocus = page.getByRole("button", { name: "Pass Focus" });
  if (await passFocus.isVisible({ timeout: 1_500 }).catch(() => false)) await passFocus.click();
  await expect.poll(async () => (await ravenbloomAt(page, /Abandoned Hall/)).length > 0).toBe(true);
  await expect.poll(() => chainAction(page).textContent()).toBe("End Turn");

  const baseBefore = mightOf(await ravenbloomAt(page, "Your Base"));
  const hallBefore = mightOf(await ravenbloomAt(page, /Abandoned Hall/));
  expect(baseBefore).toBe(2);
  expect(hallBefore).toBe(2);
  proof.note(
    `Before Dredge Up: Base Ravenbloom ${baseBefore} Might, Hall Ravenbloom ${hallBefore} Might`,
  );
  await proof.shot("1-before-spell");

  await castDredgeUp(page);
  // First decision: order the three own triggers of the spell (2 Students + Hall).
  await confirmOrder(page);
  // No Resolve click: the Chain advances to the Hall's optional prompt.
  const decision = page.getByTestId("decision");
  await expect(decision).toContainText(
    "Abandoned Hall: give a unit they control here +1 Might this turn?",
    { timeout: 20_000 },
  );
  const log = await page
    .getByTestId("turn-log")
    .innerText()
    .catch(() => "");
  expect(log.replace(/\s+/g, " ")).not.toContain("Resolved");
  proof.note("Watched the Chain resolve to the Abandoned Hall optional prompt without Resolve.");
  await proof.shot("2-hall-decision");
  // Os 3 gatilhos ficam na Chain só 350 ms (AUTO_RESOLVE_DELAY_MS) antes de o primeiro sair: um
  // observador guarda o que ela mostrar, em vez de contar com a leitura chegar a tempo.
  await page.evaluate(() => {
    const seen: { title: string; body: string }[] = [];
    Object.assign(window, { chainSeen: seen });
    const read = () => {
      for (const chain of document.querySelectorAll('section[aria-label="Chain"]')) {
        const title = chain.querySelector("h2")?.textContent?.trim() ?? "";
        seen.push({ title, body: chain.textContent ?? "" });
      }
    };
    new MutationObserver(read).observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
    });
    read();
  });
  await answer(page, true);

  // The rest of the Chain resolves on its own; no Resolve click ever happens.
  await expect(chainAction(page)).toHaveText("End Turn", { timeout: 20_000 });
  await expect.poll(async () => mightOf(await ravenbloomAt(page, "Your Base"))).toBe(3);
  await expect.poll(async () => mightOf(await ravenbloomAt(page, /Abandoned Hall/))).toBe(4);
  // Sem Skip animation, o jogador vê os itens na Chain antes de eles saírem.
  const withThree = await page.evaluate(
    () =>
      (window as unknown as { chainSeen: { title: string; body: string }[] }).chainSeen.find(
        ({ title }) => title === "Chain 3",
      )?.body ?? "",
  );
  expect(withThree).toContain("Ravenbloom Student");
  proof.note(
    "Chain showed 3 items (Abandoned Hall and both Ravenbloom triggers) after Dredge Up resolved (420.4.a).",
  );
  const baseAfter = mightOf(await ravenbloomAt(page, "Your Base"));
  const hallAfter = mightOf(await ravenbloomAt(page, /Abandoned Hall/));
  // O log continua na ordem: os dois gatilhos dos Students antes do gatilho do Hall.
  const resolvedLog = (await page.getByTestId("turn-log").innerText()).replace(/\s+/g, " ");
  const ravenBuffs = [...resolvedLog.matchAll(/Ravenbloom Student gave \+1 Might/g)].map(
    (match) => match.index ?? -1,
  );
  const hallBuff = resolvedLog.indexOf("Abandoned Hall gave +1 Might");
  expect(ravenBuffs.length).toBeGreaterThanOrEqual(2);
  expect(hallBuff).toBeGreaterThan(Math.max(...ravenBuffs));
  proof.note(
    `Log order: Ravenbloom buffs at ${ravenBuffs.join(", ")}, Hall buff at ${hallBuff}; ${resolvedLog.slice(hallBuff - 80, hallBuff + 80)}`,
  );
  proof.note(
    `After Dredge Up: Base Ravenbloom ${baseAfter} Might, Hall Ravenbloom ${hallAfter} Might`,
  );
  await proof.shot("3-chain-resolved");
  await proof.check(
    "Ravenbloom Student in Base",
    page
      .getByRole("region", { name: "Your Base" })
      .getByRole("img", { name: /^Ravenbloom Student/ }),
    { expected: "3 Might (+1 from its own trigger)", observed: `${baseAfter} Might`, pad: 30 },
  );
  await proof.check(
    "Ravenbloom Student at Abandoned Hall",
    page
      .getByRole("region", { name: /Abandoned Hall/ })
      .getByRole("img", { name: /^Ravenbloom Student/ }),
    {
      expected: "4 Might (+1 trigger, +1 Abandoned Hall)",
      observed: `${hallAfter} Might`,
      pad: 30,
    },
  );
  expect(baseAfter).toBe(baseBefore! + 1);
  expect(hallAfter).toBe(hallBefore! + 2);
});

// #1285: the opponent's item on top of the Chain does not auto-pass while the player has a
// legal Reaction in hand. Seed 4 + meta-azir (Not So Fast and Steel Paws in hand) vs the
// meta-kennen bot on Hard: after Steel Paws enters, the bot plays something that chooses it,
// and the game waits at our Priority with Not So Fast still playable.
test("the opponent's item waits when a Reaction is playable in hand", async ({ page, proof }) => {
  test.setTimeout(120_000);
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/1285",
  });
  proof.seed = 4;
  const template = loadMetaTemplate("meta-azir");
  const deck = withMetaCards(template, "Not So Fast", "Steel Paws");
  await startMatch(page, {
    deck,
    opponent: loadMetaTemplate("meta-kennen"),
    seed: 4,
    level: "dificil",
    skipAnimation: true,
  });

  // Steel Paws (the friendly unit the bot's action will choose) enters the Base.
  const steelPaws = handCard(page, "Steel Paws");
  for (let turn = 0; turn < 6 && (await steelPaws.count()) > 0; turn += 1) {
    if (await steelPaws.isEnabled().catch(() => false)) {
      await steelPaws.click();
      const pay = page
        .getByRole("button", { name: /Auto pay for Steel Paws/ })
        .or(page.getByRole("button", { name: "Confirm play" }));
      const deadline = Date.now() + 5_000;
      while (Date.now() < deadline) {
        if (
          (await pay.count()) > 0 &&
          (await pay
            .first()
            .isEnabled()
            .catch(() => false))
        ) {
          await pay.first().click();
          break;
        }
        await page.waitForTimeout(50);
      }
      const no = page.getByTestId("decision").getByRole("button", { name: "No", exact: true });
      if (await no.isVisible({ timeout: 800 }).catch(() => false)) await no.click();
      break;
    }
    await endTurn(page);
  }
  await expect
    .poll(async () =>
      (await regionCards(page, "Your Base")).some((l) => l.startsWith("Steel Paws")),
    )
    .toBe(true);

  const reaction = handCard(page, "Not So Fast");
  for (let turn = 0; turn < 4; turn += 1) {
    const before = await turnNumber(page);
    const end = chainAction(page);
    if (((await end.textContent().catch(() => "")) ?? "").trim() !== "End Turn") break;
    await end.click().catch(() => {});
    const deadline = Date.now() + 25_000;
    while (Date.now() < deadline) {
      if (await reaction.isEnabled({ timeout: 300 }).catch(() => false)) {
        const action = chainAction(page);
        await expect(action).toBeEnabled();
        const label = ((await action.textContent()) ?? "").trim();
        expect(["Pass", "Resolve"]).toContain(label);
        // More than the auto-resolve pace: a wrong auto-pass would already have resolved it.
        await page.waitForTimeout(1_200);
        await expect(reaction).toBeEnabled();
        expect(["Pass", "Resolve"]).toContain(((await action.textContent()) ?? "").trim());
        const log = await page
          .getByTestId("turn-log")
          .innerText()
          .catch(() => "");
        proof.note(
          `Bot window waiting with Not So Fast playable (${label}); log tail: ${log.replace(/\s+/g, " ").slice(-160)}`,
        );
        await proof.shot("reaction-waits");
        return;
      }
      const action = chainAction(page);
      const label = ((await action.textContent().catch(() => "")) ?? "").trim();
      if (label !== "End Turn" && (await action.isEnabled().catch(() => false))) {
        await page.waitForTimeout(60);
        if (await reaction.isEnabled({ timeout: 300 }).catch(() => false)) continue;
        if (await answerChainWindow(page)) {
          await page.waitForTimeout(80);
          continue;
        }
      }
      if (label === "End Turn" && (await turnNumber(page)) > before) break;
      await page.waitForTimeout(80);
    }
  }
  throw new Error("Not So Fast never became playable during the bot's turn.");
});
