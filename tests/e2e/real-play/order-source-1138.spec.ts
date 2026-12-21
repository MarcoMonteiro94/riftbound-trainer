import { expect, type Page } from "@playwright/test";
import {
  chainAction,
  endTurn,
  handCard,
  handLabels,
  startMatch,
} from "../../../scripts/play/driver";
import { withMetaCards } from "../../../scripts/play/meta";
import { loadMetaTemplate } from "./decks";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 3;

const logText = async (page: Page): Promise<string> =>
  (await page
    .getByTestId("turn-log")
    .innerText()
    .catch(() => "")) ?? "";

interface DecisionInfo {
  readonly text: string;
  readonly lead: string;
  readonly buttons: readonly {
    readonly label: string;
    readonly disabled: boolean;
    readonly pressed: string | null;
    readonly visible: boolean;
  }[];
}

async function decisionInfo(page: Page): Promise<DecisionInfo | null> {
  const decision = page.getByTestId("decision");
  if (!(await decision.isVisible().catch(() => false))) return null;
  const text = ((await decision.innerText().catch(() => "")) ?? "").replace(/\s+/g, " ").trim();
  if (!text || /No decision pending/i.test(text)) return null;
  const lead = (
    (await decision
      .locator("p:not([data-decision-kicker])")
      .first()
      .innerText()
      .catch(() => "")) ?? ""
  ).trim();
  const buttons = await decision.getByRole("button").evaluateAll((els) =>
    els.map((el) => ({
      label: (el.getAttribute("aria-label") ?? el.textContent ?? "").trim().replace(/\s+/g, " "),
      disabled: (el as HTMLButtonElement).disabled,
      pressed: el.getAttribute("aria-pressed"),
      visible: (el as HTMLElement).checkVisibility(),
    })),
  );
  return { text, lead, buttons };
}

/** Resolves the open decision through the real panel, recording every prompt text it saw. */
async function solve(
  page: Page,
  options: {
    yes: boolean;
    pick?: string;
    seen: string[];
    leads: string[];
    onPrompt?: (info: DecisionInfo) => Promise<void>;
  },
): Promise<boolean> {
  const decision = page.getByTestId("decision");
  if (!(await decision.isVisible().catch(() => false))) return false;
  const info = await decisionInfo(page);
  if (!info) return false;
  if (options.seen.at(-1) !== info.text) options.seen.push(info.text);
  if (info.lead !== "" && options.leads.at(-1) !== info.lead) {
    options.leads.push(info.lead);
    await options.onPrompt?.(info);
  }

  const yes = decision.getByRole("button", { name: "Yes", exact: true });
  if (await yes.isVisible().catch(() => false)) {
    await decision.getByRole("button", { name: options.yes ? "Yes" : "No", exact: true }).click();
    return true;
  }
  const confirm = decision.getByRole("button", { name: /^Confirm(\s|$)/ });
  const confirmReady =
    (await confirm.isVisible().catch(() => false)) &&
    (await confirm.isEnabled().catch(() => false));
  if (options.pick !== undefined) {
    const pick = decision.getByRole("button", { name: options.pick, exact: true }).first();
    if (await pick.isVisible().catch(() => false)) {
      if ((await pick.getAttribute("aria-pressed")) === "true" && confirmReady) {
        await confirm.first().click();
        return true;
      }
      if ((await pick.getAttribute("aria-pressed")) !== "true") {
        await pick.click();
        return true;
      }
    } else if (info.text.includes("choose 1 card")) {
      const list = decision.getByRole("button", { name: "List", exact: true });
      if (await list.isVisible().catch(() => false)) {
        await list.click();
        return true;
      }
    }
  }
  if (confirmReady) {
    await confirm.first().click();
    return true;
  }
  const ignored =
    /^(Confirm|Cancel|No|Yes|Pass|Resolve|Clear|Back|Minimize|More:|Less:|Choose runes|Setup|Show decision)$/i;
  for (let i = 0; i < info.buttons.length; i++) {
    const button = info.buttons[i]!;
    if (!button.visible || button.disabled || ignored.test(button.label)) continue;
    if (button.pressed === "true") continue;
    await decision.getByRole("button").nth(i).click();
    return true;
  }
  const onTable = page.locator('button[data-pick="eligible"]');
  for (let i = 0; i < (await onTable.count()); i++) {
    const button = onTable.nth(i);
    if (
      (await button.isVisible().catch(() => false)) &&
      (await button.isEnabled().catch(() => false))
    ) {
      await button.click();
      return true;
    }
  }
  return false;
}

async function settle(
  page: Page,
  options: {
    yes: boolean;
    pick?: string;
    seen: string[];
    leads: string[];
    onPrompt?: (info: DecisionInfo) => Promise<void>;
  },
): Promise<void> {
  for (let i = 0; i < 40; i++) {
    if (await solve(page, options)) {
      await page.waitForTimeout(120);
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
      await page.waitForTimeout(140);
      continue;
    }
    const focus = page.getByRole("button", { name: "Pass Focus" });
    if (
      (await focus.isVisible().catch(() => false)) &&
      (await focus.isEnabled().catch(() => false))
    ) {
      await focus.click();
      await page.waitForTimeout(120);
      continue;
    }
    break;
  }
}

async function playWhenReady(
  page: Page,
  name: string,
  options: {
    yes: boolean;
    pick?: string;
    seen: string[];
    leads: string[];
    onPrompt?: (info: DecisionInfo) => Promise<void>;
  },
  maxTurns = 10,
): Promise<boolean> {
  for (let turn = 0; turn < maxTurns; turn++) {
    const card = handCard(page, name);
    if ((await card.count()) === 0) return (await logText(page)).includes(`You played ${name}`);
    if (await card.isEnabled().catch(() => false)) {
      await card.click();
      await page.waitForTimeout(250);
      for (let step = 0; step < 40; step++) {
        if (await solve(page, options)) {
          await page.waitForTimeout(100);
          continue;
        }
        const log = await logText(page);
        if (log.includes(`You played ${name}`)) break;
        const autoPay = page.getByRole("button", { name: `Auto pay for ${name}` });
        const confirmPlay = page.getByRole("button", { name: "Confirm play" });
        const play = page.getByRole("button", { name: /^Play$/ });
        let clicked = false;
        for (const locator of [autoPay, confirmPlay, play]) {
          if (
            (await locator
              .first()
              .isVisible()
              .catch(() => false)) &&
            (await locator
              .first()
              .isEnabled()
              .catch(() => false))
          ) {
            await locator.first().click();
            clicked = true;
            await page.waitForTimeout(180);
            break;
          }
        }
        if (!clicked) await page.waitForTimeout(180);
      }
      await settle(page, options);
      return (await logText(page)).includes(`You played ${name}`);
    }
    await endTurn(page);
  }
  return false;
}

// #1138: two triggers of the same player ordered together in `orderItems`. The older
// pending trigger (Nasus - Curator of the Sands) is finalized first, so its cost prompt
// ("ready up to 2 runes") must name Nasus, not the newest item on the Chain (The Empyrean).
test("orderItems cost prompt names the oldest pending trigger being finalized (#1138)", async ({
  page,
  proof,
}) => {
  test.setTimeout(120_000);
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/1138",
  });
  proof.seed = SEED;
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });

  const deck = withMetaCards(loadMetaTemplate("meta-nasus"), "The Empyrean", "Forecaster");
  await startMatch(page, { deck, seed: SEED, skipAnimation: true });
  const opening = await handLabels(page);
  proof.note(
    `Opening hand: ${opening.map((label) => label.replace(/^Select /, "").split(",")[0]).join(" | ")}`,
  );
  expect(opening.some((label) => label.startsWith("Select Forecaster,"))).toBe(true);
  expect(opening.some((label) => label.startsWith("Select The Empyrean,"))).toBe(true);

  const seen: string[] = [];
  const leads: string[] = [];
  let capturedLead: string | null = null;
  const onPrompt = async (info: DecisionInfo) => {
    if (capturedLead !== null || !info.lead.includes("ready up to 2 runes")) return;
    capturedLead = info.lead;
    proof.note(`Nasus cost prompt lead on screen: ${info.lead}`);
    await page.waitForTimeout(150);
    await proof.check("Nasus cost prompt lead", page.getByTestId("decision"), {
      expected: "Nasus - Curator of the Sands: ready up to 2 runes",
      observed: info.lead,
    });
    await proof.shot("nasus-ready-runes-prompt");
  };
  const options = { yes: true, seen, leads, onPrompt };
  expect(await playWhenReady(page, "Forecaster", { ...options, yes: false })).toBe(true);
  expect(await playWhenReady(page, "The Empyrean", { ...options, pick: "Temporal Breach" })).toBe(
    true,
  );

  const order = seen.find((text) => text.includes("Put the items in order."));
  expect(order, "the two triggers of the same player are ordered").toBeDefined();
  expect(order).toContain("Nasus - Curator of the Sands");
  expect(order).toContain("The Empyrean");

  const nasusYesNo = seen.find((text) =>
    text.includes("Nasus - Curator of the Sands: exhaust me to ready up to 2 runes?"),
  );
  expect(nasusYesNo, "Nasus asks its optional exhaust cost").toBeDefined();

  const leadForRunes = leads.find((lead) => lead.includes("ready up to 2 runes")) ?? "";
  proof.note(`Order prompt: ${order?.slice(0, 160)}`);
  proof.note(
    `Nasus cost prompt lead observed: ${(capturedLead ?? leadForRunes) || "not observed"}`,
  );
  expect(capturedLead ?? leadForRunes).toBe("Nasus - Curator of the Sands: ready up to 2 runes");
  expect(errors).toEqual([]);
});
