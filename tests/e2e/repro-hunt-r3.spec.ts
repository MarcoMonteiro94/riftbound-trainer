import { expect, test } from "@playwright/test";
import {
  chainAction,
  endTurn,
  escapeRe,
  handCard,
  playFromHand,
  regionCards,
  startMatch,
} from "../../scripts/play/driver";

test.use({
  video: "retain-on-failure",
  trace: "retain-on-failure",
  screenshot: "only-on-failure",
});

type Page = Parameters<typeof endTurn>[0];

async function setupChronobreak(page: Page, testInfo: { project: { name: string } }) {
  await page.addInitScript(() => window.localStorage.setItem("riftbound.skipBotAnimation", "true"));
  await startMatch(page, {
    deck: "ekko-breach",
    seed: 20,
    skipAnimation: testInfo.project.name !== "mobile",
  });
  await playFromHand(page, "Ravenbloom Student");
  await endTurn(page);
  await playFromHand(page, "Icevale Archer");
  await endTurn(page);
  for (let i = 0; i < 6; i++) {
    if (
      await handCard(page, "Chronobreak")
        .isEnabled()
        .catch(() => false)
    )
      break;
    await endTurn(page);
  }
}

interface PlayChronobreakOptions {
  readonly pay: number;
  /** Unit name to pick for the banish when the engine asks (1 of 2, 2 of 3…). */
  readonly choose?: string;
  /** Which remaining banished unit to play back first when the order is chosen. */
  readonly order?: string;
  /** Destination for each unit replayed, in play order (default "Base"). */
  readonly destinations?: readonly string[];
}

async function playChronobreak(page: Page, options: PlayChronobreakOptions) {
  const trace = { destinations: [] as string[], banishPrompts: 0, orderPrompts: 0 };
  await handCard(page, "Chronobreak").click();
  await page.waitForTimeout(300);
  const auto = page.getByRole("button", { name: /^Auto pay for Chronobreak/ });
  if ((await auto.isVisible().catch(() => false)) && (await auto.isEnabled().catch(() => false))) {
    await auto.click();
  } else {
    const confirmPlay = page.getByRole("button", { name: "Confirm play" });
    if (await confirmPlay.isVisible().catch(() => false)) await confirmPlay.click();
  }
  await page.waitForTimeout(400);
  let started = false;
  for (let step = 0; step < 80; step++) {
    const decision = page.getByTestId("decision");
    const text = (await decision.innerText({ timeout: 500 }).catch(() => ""))
      .replace(/\s+/g, " ")
      .trim();
    const actionText =
      (await chainAction(page)
        .textContent({ timeout: 500 })
        .catch(() => "")) ?? "";
    if (started && text.includes("No decision pending") && actionText.trim() === "End Turn") break;
    const amount = decision.getByRole("spinbutton", { name: "Amount" });
    if (await amount.isVisible().catch(() => false)) {
      await amount.fill(String(options.pay));
      await page.waitForTimeout(100);
      await decision
        .getByRole("button", { name: "Confirm", exact: true })
        .click({ timeout: 2_000 });
      await page.waitForTimeout(300);
      started = true;
      continue;
    }
    const confirmOrder = decision.getByRole("button", { name: "Confirm order" });
    if (await confirmOrder.isVisible().catch(() => false)) {
      await confirmOrder.click({ timeout: 2_000 });
      await page.waitForTimeout(250);
      continue;
    }
    const no = decision.getByRole("button", { name: "No", exact: true });
    if (await no.isVisible().catch(() => false)) {
      await no.click({ timeout: 2_000 });
      await page.waitForTimeout(250);
      continue;
    }
    const destination = options.destinations?.[trace.destinations.length] ?? "Base";
    const destinationButton = decision.getByRole("button", { name: destination, exact: true });
    if (await destinationButton.isVisible().catch(() => false)) {
      await destinationButton.click({ timeout: 2_000 });
      trace.destinations.push(destination);
      await page.waitForTimeout(300);
      continue;
    }
    if (/banish \d+ unit/i.test(text) && /chosen/.test(text)) {
      trace.banishPrompts += 1;
      const name = options.choose ?? "Ravenbloom Student";
      const tablePick = page
        .getByRole("button", { name: new RegExp(`^Choose ${escapeRe(name)}`) })
        .first();
      if (await tablePick.isVisible().catch(() => false)) {
        await tablePick.click({ timeout: 2_000 });
      } else {
        await decision.getByRole("button", { name, exact: true }).first().click({ timeout: 2_000 });
      }
      await page.waitForTimeout(100);
      const confirm = decision.getByRole("button", { name: "Confirm", exact: true });
      if (await confirm.isEnabled().catch(() => false)) await confirm.click({ timeout: 2_000 });
      await page.waitForTimeout(200);
      continue;
    }
    if (/choose \d+ unit/i.test(text) && /chosen/.test(text)) {
      trace.orderPrompts += 1;
      const name = options.order ?? options.choose ?? "Ravenbloom Student";
      const pick = decision.getByRole("button", { name, exact: true }).first();
      if (!(await pick.isVisible().catch(() => false))) {
        const list = decision.getByRole("button", { name: "List", exact: true });
        if (await list.isVisible().catch(() => false)) {
          await list.click({ timeout: 2_000 });
          await page.waitForTimeout(150);
        }
      }
      await pick.click({ timeout: 2_000 });
      await page.waitForTimeout(100);
      const confirm = decision.getByRole("button", { name: "Confirm", exact: true });
      if (await confirm.isEnabled().catch(() => false)) await confirm.click({ timeout: 2_000 });
      await page.waitForTimeout(200);
      continue;
    }
    const action = chainAction(page);
    if (
      actionText.trim() !== "" &&
      actionText.trim() !== "End Turn" &&
      (await action.isEnabled().catch(() => false))
    ) {
      await action.click({ timeout: 2_000 });
      await page.waitForTimeout(200);
      continue;
    }
    await page.waitForTimeout(150);
  }
  return trace;
}

async function turnLog(page: Page): Promise<string> {
  return (
    await page
      .getByTestId("turn-log")
      .innerText()
      .catch(() => "")
  )
    .replace(/\s+/g, " ")
    .trim();
}

const readyUnits = (labels: readonly string[]) =>
  labels.filter((label) => /Ravenbloom Student|Icevale Archer/.test(label));
const isExhausted = (label: string) => label.includes("exhausted");
const isReady = (label: string) => label.includes("ready");

test("Chronobreak paid 0 Power banishes nothing", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await setupChronobreak(page, testInfo);
  const before = readyUnits(await regionCards(page, "Your Base"));
  expect(before).toHaveLength(2);
  const trace = await playChronobreak(page, { pay: 0 });
  const after = readyUnits(await regionCards(page, "Your Base"));
  const log = await turnLog(page);
  console.log("CHRONO_PAY0_BEFORE", JSON.stringify(before));
  console.log("CHRONO_PAY0_AFTER", JSON.stringify(after), "TRACE", JSON.stringify(trace));
  expect(trace.destinations).toHaveLength(0);
  expect(after).toHaveLength(2);
  expect(after.every(isReady)).toBe(true);
  expect(log).toContain("You played Chronobreak");
  expect(log).toContain("You paid");
  expect(log).not.toContain("was banished");
});

test("Chronobreak paid 1 Power banishes and replays the chosen unit", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  await setupChronobreak(page, testInfo);
  const before = readyUnits(await regionCards(page, "Your Base"));
  const trace = await playChronobreak(page, {
    pay: 1,
    choose: "Ravenbloom Student",
    destinations: ["Base"],
  });
  const after = readyUnits(await regionCards(page, "Your Base"));
  const log = await turnLog(page);
  console.log("CHRONO_PAY1_BEFORE", JSON.stringify(before));
  console.log("CHRONO_PAY1_AFTER", JSON.stringify(after), "TRACE", JSON.stringify(trace));
  expect(trace.banishPrompts).toBe(1);
  expect(trace.destinations).toEqual(["Base"]);
  expect(after).toHaveLength(2);
  expect(isExhausted(after.find((label) => label.startsWith("Ravenbloom Student"))!)).toBe(true);
  expect(isReady(after.find((label) => label.startsWith("Icevale Archer"))!)).toBe(true);
  expect(log).toContain("Ravenbloom Student was banished");
  expect(log).toContain("You played Ravenbloom Student");
  expect(log).not.toContain("Icevale Archer was banished");
});

test("BUG: Chronobreak paid 2 Power banishes and replays 2 units", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await setupChronobreak(page, testInfo);
  const before = readyUnits(await regionCards(page, "Your Base"));
  expect(before).toHaveLength(2);
  expect(before.every(isReady)).toBe(true);
  await testInfo.attach("chronobreak-before.png", {
    body: await page.screenshot(),
    contentType: "image/png",
  });
  const trace = await playChronobreak(page, {
    pay: 2,
    order: "Ravenbloom Student",
    destinations: ["Base", "Base"],
  });
  const after = readyUnits(await regionCards(page, "Your Base"));
  const log = await turnLog(page);
  console.log("CHRONO_PAY2_BEFORE", JSON.stringify(before));
  console.log("CHRONO_PAY2_AFTER", JSON.stringify(after), "TRACE", JSON.stringify(trace));
  console.log("CHRONO_PAY2_LOG", log);
  await testInfo.attach("chronobreak-after.png", {
    body: await page.screenshot(),
    contentType: "image/png",
  });
  expect(trace.orderPrompts).toBe(1);
  expect(trace.destinations).toEqual(["Base", "Base"]);
  expect(after).toHaveLength(2);
  expect(after.every(isExhausted)).toBe(true);
  expect(log).toContain("Ravenbloom Student was banished");
  expect(log).toContain("Icevale Archer was banished");
  expect(log.match(/You played Ravenbloom Student/g)).toHaveLength(1);
  expect(log.match(/You played Icevale Archer/g)).toHaveLength(1);
  expect(log.indexOf("You played Ravenbloom Student")).toBeLessThan(
    log.indexOf("You played Icevale Archer"),
  );
});

test("Chronobreak paid more Power than units banishes and replays all of them", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  await setupChronobreak(page, testInfo);
  const trace = await playChronobreak(page, {
    pay: 3,
    order: "Icevale Archer",
    destinations: ["Base", "Base"],
  });
  const after = readyUnits(await regionCards(page, "Your Base"));
  const log = await turnLog(page);
  console.log("CHRONO_OVER_BEFORE", JSON.stringify(await regionCards(page, "Your Base")));
  console.log("CHRONO_OVER_AFTER", JSON.stringify(after), "TRACE", JSON.stringify(trace));
  console.log("CHRONO_OVER_LOG", log);
  expect(trace.banishPrompts).toBe(0);
  expect(trace.orderPrompts).toBe(1);
  expect(trace.destinations).toEqual(["Base", "Base"]);
  expect(after).toHaveLength(2);
  expect(after.every(isExhausted)).toBe(true);
  expect(log).toMatch(/You paid 5: 2 Energy \+ .*Power/);
  expect(log).toContain("Ravenbloom Student was banished");
  expect(log).toContain("Icevale Archer was banished");
  expect(log.indexOf("You played Icevale Archer")).toBeLessThan(
    log.indexOf("You played Ravenbloom Student"),
  );
});
