import { expect, type Page } from "@playwright/test";
import {
  chooseTarget,
  endTurn,
  handCard,
  passChain,
  playFromHand,
  regionCards,
  startMatch,
} from "../../../scripts/play/driver";
import { HUNT_BOT_POROBOT_DECK, HUNT_FIORA_DECK, HUNT_MIRROR_DECK, HUNT_STUN_DECK } from "./decks";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const ISSUE_1247 = "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/1247";
const ISSUE_1248 = "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/1248";
const ISSUE_1249 = "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/1249";
const ISSUE_1260 = "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/1260";

async function waitEnabled(page: Page, name: string, maxTurns = 8): Promise<boolean> {
  for (let i = 0; i < maxTurns; i++) {
    const card = handCard(page, name);
    if ((await card.count()) > 0 && (await card.isEnabled().catch(() => false))) return true;
    await endTurn(page);
  }
  return false;
}

async function castWithAutoPay(page: Page, name: string): Promise<void> {
  await handCard(page, name).click();
  const auto = page.getByRole("button", {
    name: new RegExp(`^Auto pay for ${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`),
  });
  const confirmPlay = page.getByRole("button", { name: "Confirm play" });
  if ((await auto.isVisible().catch(() => false)) && (await auto.isEnabled().catch(() => false))) {
    await auto.click();
  } else if (await confirmPlay.isVisible().catch(() => false)) {
    await confirmPlay.click();
  }
  await page.waitForTimeout(400);
}

// #1247: Mirror Image copies a unit gear (Patched Porobot) into a 2-Might Reflection token.
test("Mirror Image copies a unit gear (Patched Porobot) with 2 Might", async ({
  page,
  proof,
}, testInfo) => {
  test.setTimeout(120_000);
  test.info().annotations.push({ type: "issue", description: ISSUE_1247 });
  proof.seed = 22;
  await page.addInitScript(() => window.localStorage.setItem("riftbound.skipBotAnimation", "true"));
  await startMatch(page, {
    deck: HUNT_MIRROR_DECK,
    seed: 22,
    skipAnimation: testInfo.project.name !== "mobile",
  });
  await playFromHand(page, "Patched Porobot");
  await expect
    .poll(async () => (await regionCards(page, "Your Base")).join(" | "))
    .toContain("Patched Porobot");
  const before = await regionCards(page, "Your Base");
  proof.note(`Before Mirror Image — Your Base: ${before.join(" | ")}`);
  await proof.shot("1-patcher-porobot-on-base");

  await endTurn(page);
  expect(await waitEnabled(page, "Mirror Image")).toBe(true);
  await castWithAutoPay(page, "Mirror Image");
  const decision = page.getByTestId("decision");
  const target = decision
    .getByRole("button", { name: /Patched Porobot/ })
    .or(page.getByRole("button", { name: /^Choose Patched Porobot/ }))
    .first();
  if (await target.isVisible().catch(() => false)) {
    await target.click();
    const confirm = page.getByRole("button", { name: "Confirm", exact: true });
    if (await confirm.isVisible().catch(() => false)) await confirm.click();
  }
  await passChain(page);
  await expect
    .poll(async () => (await regionCards(page, "Your Base")).length)
    .toBeGreaterThanOrEqual(2);
  const base = await regionCards(page, "Your Base");
  const copies = base.filter((label) => label.startsWith("Patched Porobot"));
  proof.note(`After Mirror Image — Your Base: ${base.join(" | ")}`);
  expect(copies).toHaveLength(2);
  const copied = copies.find((label) => label.includes("Temporary"));
  expect(copied).toBeDefined();
  expect(copied).toContain("2 Might");
  expect(copied).not.toContain("Reflection");
  await proof.check(
    "Reflection token copies Patched Porobot",
    page
      .getByRole("region", { name: "Your Base" })
      .getByRole("img", { name: /^Patched Porobot.*Temporary/ })
      .first(),
    {
      expected: "Patched Porobot, gear, cost 2, 2 Might, ready, Temporary",
      observed: copied!.replace(/, Temporary$/, ", Temporary"),
      pad: 24,
    },
  );
  await proof.shot("2-after-mirror-image-copy");
});

// #1248: Fiora - Worthy triggers when a unit gear becomes Mighty (Patched Porobot 2 -> 5).
test("Fiora - Worthy triggers when a unit gear becomes Mighty", async ({
  page,
  proof,
}, testInfo) => {
  test.setTimeout(180_000);
  test.info().annotations.push({ type: "issue", description: ISSUE_1248 });
  proof.seed = 22;
  await page.addInitScript(() => window.localStorage.setItem("riftbound.skipBotAnimation", "true"));
  await startMatch(page, {
    deck: HUNT_FIORA_DECK,
    seed: 22,
    skipAnimation: testInfo.project.name !== "mobile",
  });
  await endTurn(page);
  await playFromHand(page, "Fiora - Worthy");
  await expect
    .poll(async () => (await regionCards(page, "Your Base")).join(" | "))
    .toContain("Fiora - Worthy");
  for (let i = 0; i < 8; i++) {
    await endTurn(page);
    const runes = await page.getByRole("region", { name: "You: Runes", exact: true }).innerText();
    const m = /(\d+)\s+ready/i.exec(runes.replace(/\s+/g, " "));
    const ready = Number(m?.[1] ?? 0);
    const poro = handCard(page, "Patched Porobot");
    const glory = handCard(page, "Call to Glory");
    if (
      ready >= 6 &&
      (await poro.isEnabled().catch(() => false)) &&
      (await glory.isEnabled().catch(() => false))
    )
      break;
  }
  await playFromHand(page, "Patched Porobot");
  await expect
    .poll(async () => (await regionCards(page, "Your Base")).join(" | "))
    .toContain("Patched Porobot, gear, cost 2, 2 Might, exhausted");
  const before = await regionCards(page, "Your Base");
  proof.note(`Before Call to Glory — Your Base: ${before.join(" | ")}`);
  await proof.shot("1-patcher-porobot-before-call-to-glory");

  await castWithAutoPay(page, "Call to Glory");
  await chooseTarget(page, "Patched Porobot");
  await page.waitForTimeout(300);
  const resolve = page.getByRole("button", { name: "Resolve", exact: true });
  if (
    (await resolve.isVisible().catch(() => false)) &&
    (await resolve.isEnabled().catch(() => false))
  ) {
    await resolve.click();
  }
  await page.waitForTimeout(700);
  const afterCast = await regionCards(page, "Your Base");
  const decisionText = (
    await page
      .getByTestId("decision")
      .innerText()
      .catch(() => "")
  ).replace(/\s+/g, " ");
  const logText = (
    await page
      .getByTestId("turn-log")
      .innerText()
      .catch(() => "")
  ).replace(/\s+/g, " ");
  proof.note(`After Call to Glory — Your Base: ${afterCast.join(" | ")}`);
  proof.note(`Decision: ${decisionText.slice(0, 240)}`);
  proof.note(`Log tail: ${logText.slice(-240)}`);
  expect(afterCast.join(" | ")).toContain("5 Might");
  expect(decisionText).toMatch(/Fiora - Worthy/);
  await proof.shot("2-fiora-worthy-trigger-prompt");

  const yes = page.getByRole("button", { name: "Yes", exact: true });
  const canPay =
    (await yes.isVisible().catch(() => false)) && (await yes.isEnabled().catch(() => false));
  if (canPay) {
    await yes.click();
    await passChain(page);
    await expect
      .poll(async () =>
        (await regionCards(page, "Your Base"))
          .find((label) => label.startsWith("Patched Porobot"))
          ?.includes("ready"),
      )
      .toBe(true);
  }
  const finalBase = await regionCards(page, "Your Base");
  proof.note(
    `After answering Fiora (${canPay ? "Yes" : "Yes unavailable"}) — Your Base: ${finalBase.join(" | ")}`,
  );
  const patched = finalBase.find((label) => label.startsWith("Patched Porobot")) ?? "";
  expect(canPay ? patched.includes("ready") : patched.includes("exhausted")).toBe(true);
  await proof.shot("3-after-fiora-trigger");
});

// #1249: Back Off stuns Patched Porobot (unit gear) while Gangplank - Naval is in the match.
test("Back Off stuns a unit gear when Gangplank - Naval is in the match", async ({
  page,
  proof,
}, testInfo) => {
  test.setTimeout(120_000);
  test.info().annotations.push({ type: "issue", description: ISSUE_1249 });
  test.info().annotations.push({ type: "issue", description: ISSUE_1260 });
  proof.seed = 1;
  await page.addInitScript(() => window.localStorage.setItem("riftbound.skipBotAnimation", "true"));
  await startMatch(page, {
    deck: HUNT_STUN_DECK,
    seed: 1,
    opponent: HUNT_BOT_POROBOT_DECK,
    skipAnimation: testInfo.project.name !== "mobile",
  });
  await endTurn(page);
  const botBaseBefore = await regionCards(page, /Bot's Base/i);
  expect(botBaseBefore.some((label) => label.startsWith("Patched Porobot"))).toBe(true);
  proof.note(`Before Back Off — Bot's Base: ${botBaseBefore.join(" | ")}`);
  await proof.shot("1-bot-unit-gear-before-back-off");

  await castWithAutoPay(page, "Back Off");
  await chooseTarget(page, "Patched Porobot");
  await page.waitForTimeout(300);
  // Abandoned Hall's "when a player plays a spell" trigger asks first; decline it so Back Off resolves.
  const no = page.getByRole("button", { name: "No", exact: true });
  if ((await no.isVisible().catch(() => false)) && (await no.isEnabled().catch(() => false))) {
    await no.click();
    await page.waitForTimeout(250);
  }
  await passChain(page);
  await page.waitForTimeout(500);
  const botBaseAfter = await regionCards(page, /Bot's Base/i);
  const logText = (
    await page
      .getByTestId("turn-log")
      .innerText()
      .catch(() => "")
  ).replace(/\s+/g, " ");
  const patched = botBaseAfter.find((label) => label.startsWith("Patched Porobot")) ?? "";
  proof.note(`After Back Off — Bot's Base: ${botBaseAfter.join(" | ")}`);
  proof.note(`Log tail: ${logText.slice(-300)}`);
  expect(patched).toContain("stunned");
  expect(logText).toMatch(/Patched Porobot was stunned/);
  await proof.check(
    "Back Off stuns Patched Porobot (unit gear)",
    page
      .getByRole("region", { name: /Bot's Base/i })
      .getByRole("img", { name: /^Patched Porobot.*stunned/ })
      .first(),
    {
      expected: "Patched Porobot, gear, cost 2, 2 Might, exhausted, stunned",
      observed: patched,
      pad: 24,
    },
  );
  const stunnedCard = page
    .getByRole("region", { name: /Bot's Base/i })
    .getByRole("img", { name: /^Patched Porobot.*stunned/ })
    .first();
  const stunBadge = stunnedCard.locator("xpath=..").locator("[data-stunned-badge]");
  await expect(stunBadge, "stunned badge is visible on the board").toBeVisible();
  await expect(stunBadge).toContainText("Stunned");
  await expect(stunBadge.locator("svg")).toHaveCount(1);
  const geometry = await stunnedCard.evaluate((cardEl) => {
    const rect = (el: Element | null) => {
      if (el === null) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    };
    const control = cardEl.parentElement!;
    const badge = control.querySelector("[data-stunned-badge]")!;
    const caption = cardEl.querySelector("[data-exhausted-caption]")!;
    const name = caption.firstElementChild!;
    const might = caption.querySelector("[data-caption-might]")!;
    return {
      badge: rect(badge)!,
      card: rect(cardEl)!,
      caption: rect(caption)!,
      name: rect(name)!,
      might: rect(might)!,
    };
  });
  const overlaps = (
    a: { x: number; y: number; width: number; height: number },
    b: { x: number; y: number; width: number; height: number },
  ) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  expect(overlaps(geometry.badge, geometry.caption), "badge clear of the caption").toBe(false);
  expect(overlaps(geometry.badge, geometry.name), "badge clear of the name").toBe(false);
  expect(overlaps(geometry.badge, geometry.might), "badge clear of Might").toBe(false);
  const inside =
    geometry.badge.x >= geometry.card.x &&
    geometry.badge.y >= geometry.card.y &&
    geometry.badge.x + geometry.badge.width <= geometry.card.x + geometry.card.width &&
    geometry.badge.y + geometry.badge.height <= geometry.card.y + geometry.card.height;
  expect(inside, "badge inside the turned card").toBe(true);
  proof.note(`Stunned badge on Patched Porobot: ${JSON.stringify(geometry)}`);
  await proof.shot("2-after-back-off-stun");

  // The Ending Cleanup removes Stunned; its badge disappears with it.
  await endTurn(page);
  await expect(
    page.locator('[data-area="opponent"] [data-stunned-badge]'),
    "no Stunned badge after cleanup",
  ).toHaveCount(0);
  await proof.shot("3-stun-expired");
});
