import { expect, type Locator, type Page } from "@playwright/test";
import {
  answerChainWindow,
  chainAction,
  endTurn,
  escapeRe,
  handCard,
  handLabels,
  regionCards,
  startMatch,
  turnNumber,
} from "../../../scripts/play/driver";
import { withMetaCards } from "../../../scripts/play/meta";
import { IDLE_BOT_DECK, loadMetaTemplate } from "./decks";
import { META_TOP_CASES, type MetaCardCase } from "./meta-cases";
import { CUSTOM_FLOWS } from "./meta-flows";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const logText = async (page: Page): Promise<string> =>
  (await page
    .getByTestId("turn-log")
    .innerText()
    .catch(() => "")) ?? "";

/**
 * The log collapses earlier turns when a new one starts, and the bot can end its turn right
 * after your Reaction resolves: open them before reading the proof. The button is clicked
 * from the DOM because the phone keeps the log in a closed sheet.
 */
async function matchLog(page: Page): Promise<string> {
  const earlier = page.locator("button", { hasText: "Show earlier turns" });
  if ((await earlier.count()) > 0)
    await earlier.first().evaluate((button) => (button as HTMLButtonElement).click());
  return logText(page);
}

const matchSeq = async (page: Page): Promise<number> =>
  Number(await page.getByTestId("match-table").getAttribute("data-seq"));

async function waitSeqAfter(page: Page, before: number): Promise<void> {
  await page.waitForFunction(
    (previous) => {
      const value = document.querySelector('[data-testid="match-table"]')?.getAttribute("data-seq");
      return Number(value) > previous;
    },
    before,
    { timeout: 2_000, polling: "raf" },
  );
}

async function clickAndWaitSeq(page: Page, target: Locator): Promise<void> {
  const before = await matchSeq(page);
  await target.click();
  await waitSeqAfter(page, before);
}

type DecisionResult = "acted" | "opened" | false;

/** Resolve uma decisão aberta: sim/não pelo caso, candidatos + Confirm para o resto. */
async function solveDecision(page: Page, yes: boolean): Promise<DecisionResult> {
  const decision = page.getByTestId("decision");
  const decisionVisible = await decision.isVisible().catch(() => false);
  if (decisionVisible) {
    const text = (await decision.innerText().catch(() => "")) ?? "";
    if (/No decision pending/i.test(text)) return false;
    const yesButton = decision.getByRole("button", { name: "Yes", exact: true });
    if (await yesButton.isVisible().catch(() => false)) {
      await decision.getByRole("button", { name: yes ? "Yes" : "No", exact: true }).click();
      return "acted";
    }
    const confirm = decision.getByRole("button", { name: /^Confirm(\s|$)/ });
    if (
      (await confirm.isVisible().catch(() => false)) &&
      (await confirm.isEnabled().catch(() => false))
    ) {
      await confirm.first().click();
      return "acted";
    }
    // Opções do painel (descarte, modos, alvos no desktop), antes da mesa.
    const ignored =
      /^(Confirm|Cancel|No|Yes|Pass|Resolve|Clear|Back|Minimize|More:|Less:|Choose runes|Setup|Show decision)$/i;
    const buttons = decision.getByRole("button");
    for (let i = 0; i < (await buttons.count()); i++) {
      const button = buttons.nth(i);
      if (!(await button.isVisible().catch(() => false))) continue;
      if (!(await button.isEnabled().catch(() => false))) continue;
      const label = (
        (await button.getAttribute("aria-label")) ??
        (await button.textContent()) ??
        ""
      ).trim();
      if (ignored.test(label)) continue;
      if ((await button.getAttribute("aria-pressed")) === "true") continue;
      await button.click();
      return "opened";
    }
  }

  // No celular (e em prompts de alvo) a escolha é feita tocando a carta na mesa.
  const onTable = page.locator('button[data-pick="eligible"]');
  for (let i = 0; i < (await onTable.count()); i++) {
    const button = onTable.nth(i);
    if (!(await button.isVisible().catch(() => false))) continue;
    if (!(await button.isEnabled().catch(() => false))) continue;
    await button.click();
    return "opened";
  }
  if (decisionVisible) {
    // No celular uma escolha de vários alvos termina dobrada: abre para o Confirm.
    const show = decision.getByRole("button", { name: "Show decision" });
    if (
      (await show.isVisible().catch(() => false)) &&
      (await show.isEnabled().catch(() => false))
    ) {
      await show.evaluate((el) => (el as HTMLButtonElement).click());
      return "opened";
    }
  }
  return false;
}

/** Resolve decisões e a chain até a ação voltar a ser "End Turn" (ou a vez acabar). */
async function settle(page: Page, yes: boolean, maxSteps = 20): Promise<void> {
  for (let i = 0; i < maxSteps; i++) {
    const before = await matchSeq(page);
    const result = await solveDecision(page, yes);
    if (result === "acted") {
      await waitSeqAfter(page, before);
      continue;
    }
    if (result === "opened") {
      await page.waitForTimeout(100);
      continue;
    }
    const action = chainAction(page);
    const label = (await action.textContent().catch(() => "")) ?? "";
    if (
      (await action.isEnabled().catch(() => false)) &&
      label !== "End Turn" &&
      (await action.isVisible().catch(() => false))
    ) {
      await action
        .evaluate((el) => {
          const button = el as HTMLButtonElement;
          if (!button.disabled && button.textContent !== "End Turn") button.click();
        })
        .catch(() => {});
      await waitSeqAfter(page, before);
      continue;
    }
    const focus = page.getByRole("button", { name: "Pass Focus" });
    if (
      (await focus.isVisible().catch(() => false)) &&
      (await focus.isEnabled().catch(() => false))
    ) {
      await clickAndWaitSeq(page, focus);
      continue;
    }
    break;
  }
}

/** Espera a carta ficar jogável na mão (endTurn enquanto o custo/runa não chega) e joga. */
async function playWhenReady(
  page: Page,
  name: string,
  yes: boolean,
  maxTurns = 8,
): Promise<boolean> {
  for (let turn = 0; turn < maxTurns; turn++) {
    const card = handCard(page, name);
    if ((await card.count()) === 0) {
      if ((await logText(page)).includes(`You played ${name}`)) return true;
      return false;
    }
    if (await card.isEnabled().catch(() => false)) {
      await card.click();
      await page.waitForTimeout(250);
      // Pode haver decisão de "as you play" antes do Confirm; resolve enquanto aparecer.
      for (let step = 0; step < 24; step++) {
        const before = await matchSeq(page);
        const result = await solveDecision(page, yes);
        if (result === "acted") {
          await waitSeqAfter(page, before);
          continue;
        }
        if (result === "opened") {
          await page.waitForTimeout(100);
          continue;
        }
        const log = await logText(page);
        if (log.includes(`You played ${name}`)) break;
        const autoPay = page.getByRole("button", { name: `Auto pay for ${name}` });
        const confirmPlay = page.getByRole("button", { name: "Confirm play" });
        const play = page.getByRole("button", { name: /^Play$/ });
        const playHere = page.getByRole("button", { name: /^Play here:/ });
        let clickedHere = false;
        for (let i = 0; i < (await playHere.count()); i++) {
          const button = playHere.nth(i);
          if (
            (await button.isVisible().catch(() => false)) &&
            (await button.isEnabled().catch(() => false))
          ) {
            await clickAndWaitSeq(page, button);
            clickedHere = true;
            break;
          }
        }
        if (clickedHere) continue;
        if (
          (await confirmPlay.isVisible().catch(() => false)) &&
          (await confirmPlay.isEnabled().catch(() => false))
        ) {
          await clickAndWaitSeq(page, confirmPlay);
        } else if (
          (await autoPay.isVisible().catch(() => false)) &&
          (await autoPay.isEnabled().catch(() => false))
        ) {
          await clickAndWaitSeq(page, autoPay);
        } else if (
          (await play.isVisible().catch(() => false)) &&
          (await play.isEnabled().catch(() => false))
        ) {
          await clickAndWaitSeq(page, play);
        } else {
          await page.waitForTimeout(60);
        }
      }
      await settle(page, yes);
      if ((await logText(page)).includes(`You played ${name}`)) return true;
      // Alguns feitiços resolvem/entram sem a linha "You played" no turno corrente (fade/trash):
      // nesses casos a carta saiu da mão e a decisão/chain já assentou.
      if ((await handCard(page, name).count()) === 0) return true;
      return false;
    }
    await endTurn(page);
  }
  return false;
}

/** Espera a janela do bot em que uma reação na mão fica jogável e responde antes de passar. */
async function interceptReaction(page: Page, name: string, effect: string): Promise<void> {
  const reaction = handCard(page, name);
  for (let turn = 0; turn < 4; turn++) {
    const before = await turnNumber(page);
    const end = chainAction(page);
    if ((await end.textContent().catch(() => "")) !== "End Turn") break;
    await end.click().catch(() => {});
    const deadline = Date.now() + 25_000;
    while (Date.now() < deadline) {
      if (await reaction.isEnabled({ timeout: 300 }).catch(() => false)) {
        await reaction.click();
        await page.waitForTimeout(400);
        for (let step = 0; step < 12; step++) {
          if (await solveDecision(page, false)) {
            await page.waitForTimeout(100);
            continue;
          }
          const confirmPlay = page.getByRole("button", { name: "Confirm play" });
          if (
            (await confirmPlay.isVisible().catch(() => false)) &&
            (await confirmPlay.isEnabled().catch(() => false))
          ) {
            await confirmPlay.click();
            await page.waitForTimeout(250);
            continue;
          }
          if (await answerChainWindow(page)) {
            await page.waitForTimeout(250);
          }
          if ((await logText(page)).includes(effect)) return;
          await page.waitForTimeout(120);
        }
        return;
      }
      const action = chainAction(page);
      const label = (await action.textContent().catch(() => "")) ?? "";
      if (label !== "End Turn" && (await action.isEnabled().catch(() => false))) {
        await page.waitForTimeout(60);
        if (
          await handCard(page, name)
            .isEnabled({ timeout: 300 })
            .catch(() => false)
        )
          continue;
        await action
          .evaluate((el) => {
            const button = el as HTMLButtonElement;
            if (!button.disabled && button.textContent !== "End Turn") button.click();
          })
          .catch(() => {});
        await page.waitForTimeout(60);
        continue;
      }
      if (label === "End Turn" && (await turnNumber(page)) > before) break;
      await page.waitForTimeout(80);
    }
  }
}

/** Joga o feitiço na mão e para com a chain aberta (sem resolver), para a reação responder. */
async function castAndHold(page: Page, name: string): Promise<void> {
  let ready = false;
  for (let turn = 0; turn < 10 && !ready; turn++) {
    const card = handCard(page, name);
    if (await card.isEnabled().catch(() => false)) {
      ready = true;
      await card.click();
      break;
    }
    await endTurn(page);
  }
  if (!ready) throw new Error(`${name} never became playable.`);
  await page.waitForTimeout(250);
  const confirmPlay = page.getByRole("button", { name: "Confirm play" });
  if (await confirmPlay.isVisible().catch(() => false)) await confirmPlay.click();
  for (let step = 0; step < 12; step++) {
    const before = await matchSeq(page);
    const result = await solveDecision(page, false);
    if (result === "acted") {
      await waitSeqAfter(page, before);
      continue;
    }
    if (result === "opened") {
      await page.waitForTimeout(100);
      continue;
    }
    if ((await logText(page)).includes(`You played ${name}`)) break;
    if (await confirmPlay.isVisible().catch(() => false)) {
      await clickAndWaitSeq(page, confirmPlay);
      continue;
    }
    await page.waitForTimeout(60);
  }
  if (!(await logText(page)).includes(`You played ${name}`))
    throw new Error(`${name} did not enter the chain.`);
}

async function playCustomFlow(page: Page, testCase: MetaCardCase): Promise<void> {
  const flow = CUSTOM_FLOWS[testCase.name];
  if (flow === undefined) throw new Error(`No custom flow for ${testCase.name}.`);
  const template = loadMetaTemplate(testCase.template);
  const deck = withMetaCards(template, testCase.name, testCase.helper, { extra: flow.extra });
  if (flow.caster !== undefined) {
    // #1285: Auto resolve passes your own spell's Priority, so the counter must hold the
    // Chain open like a player who wants to answer their own spell: switch it off first.
    await page.addInitScript(() =>
      window.localStorage.setItem("riftbound.autoResolveTriggers", "false"),
    );
  }
  await startMatch(page, {
    deck,
    seed: flow.seed,
    skipAnimation: true,
    ...(flow.opponent === undefined ? {} : { opponent: loadMetaTemplate(flow.opponent) }),
    ...(flow.level === undefined ? {} : { level: flow.level }),
  });
  if (testCase.helper !== undefined) {
    expect(await playWhenReady(page, testCase.helper, false, 6)).toBe(true);
  }
  if (flow.intercept === true) {
    await interceptReaction(page, testCase.name, testCase.effect ?? "");
    return;
  }
  for (let turn = 1; turn < (flow.waitTurns ?? 1); turn++) await endTurn(page);
  await castAndHold(page, flow.caster!);
  const counter = handCard(page, testCase.name);
  await expect(counter).toBeEnabled();
  await counter.click();
  await page.waitForTimeout(250);
  // A reação pede o feitiço/alvo da chain como decisão (lista ou mesa).
  for (let step = 0; step < 12; step++) {
    if (await solveDecision(page, false)) {
      await page.waitForTimeout(100);
      continue;
    }
    const log = await logText(page);
    if (log.includes(`You played ${testCase.name}`)) break;
    const confirmPlay = page.getByRole("button", { name: "Confirm play" });
    if (
      (await confirmPlay.isVisible().catch(() => false)) &&
      (await confirmPlay.isEnabled().catch(() => false))
    ) {
      await confirmPlay.click();
    }
    await page.waitForTimeout(120);
  }
  await settle(page, false);
}

async function runCase(
  page: Page,
  testCase: MetaCardCase,
  proof: { note: (text: string) => void },
): Promise<void> {
  if (testCase.custom !== undefined) {
    const flow = CUSTOM_FLOWS[testCase.name];
    proof.note(
      `deck ${testCase.template} + ${testCase.name} + ${flow?.caster ?? flow?.opponent ?? "?"}, seed ${flow?.seed ?? testCase.seed}`,
    );
    await playCustomFlow(page, testCase);
    let log = "";
    await expect
      .poll(async () => (log = await matchLog(page)))
      .toContain(`You played ${testCase.name}`);
    proof.note(`${testCase.name} flow log: ${log.replace(/\s+/g, " ").slice(-260)}`);
    if (testCase.effect !== undefined) await expect(log).toMatch(new RegExp(testCase.effect));
    return;
  }

  const template = loadMetaTemplate(testCase.template);
  const deck = withMetaCards(template, testCase.name, testCase.helper, {
    battlefield: testCase.battlefield,
  });
  proof.note(
    `deck ${testCase.template} (${deck.legend}) + ${testCase.name}, seed ${testCase.seed}`,
  );
  await startMatch(page, {
    deck,
    seed: testCase.seed,
    skipAnimation: true,
    ...(testCase.idleBot === true ? { opponent: IDLE_BOT_DECK } : {}),
  });

  if (testCase.battlefield === true) {
    const region = page.getByRole("region", { name: new RegExp(escapeRe(testCase.name)) }).first();
    await expect(region).toBeVisible();
    const label = (await region.getAttribute("aria-label")) ?? testCase.name;
    proof.note(`Battlefield on the real board: ${label}`);
    return;
  }

  const initialHand = await handLabels(page);
  expect(initialHand.some((label) => label.startsWith(`Select ${testCase.name},`))).toBe(true);

  if (testCase.helper !== undefined) {
    const helperPlayed = await playWhenReady(page, testCase.helper, false, 6);
    expect(helperPlayed, `helper ${testCase.helper} enters in time`).toBe(true);
  }
  const played = await playWhenReady(page, testCase.name, testCase.yes === true, 10);
  expect(played, `${testCase.name} is played from the hand`).toBe(true);

  const log = await logText(page);
  proof.note(`Turn ${await turnNumber(page)} log: ${log.replace(/\s+/g, " ").slice(-260)}`);

  if (testCase.board === true) {
    const base = (await regionCards(page, "Your Base")).join(" | ");
    proof.note(`Your Base: ${base}`);
    expect(base).toContain(testCase.name);
    if (testCase.label !== undefined)
      expect(base).toMatch(new RegExp(`${escapeRe(testCase.name)}[^|]*${testCase.label}`));
  }
  if (testCase.effect !== undefined) {
    await expect(log).toMatch(new RegExp(testCase.effect));
  }
  if (testCase.board !== true && testCase.effect === undefined) {
    expect(log).toContain(`You played ${testCase.name}`);
  }
}

for (const testCase of META_TOP_CASES) {
  test(`${testCase.sourceName} (${testCase.playrate}) is proved in a real match`, async ({
    page,
    proof,
  }) => {
    test.setTimeout(60_000);
    proof.seed = testCase.seed;
    await runCase(page, testCase, proof);
  });
}
