import { expect, type Page } from "@playwright/test";
import {
  endTurn,
  passChain,
  playFromHand,
  regionCards,
  startMatch,
} from "../../../scripts/play/driver";
import { PASSIVE_BOT_DECK } from "./decks";
import { realPlayUse, test, type Proof } from "./support";

test.use(realPlayUse);

const DECK = "equipment-hit-1291";
const SEED = 7698;
const GEAR_POINT = 0.18;

interface Shape {
  readonly name: string;
  readonly width: number;
  readonly height: number;
}

const DESKTOP_SHAPES: readonly Shape[] = [{ name: "1440x900", width: 1440, height: 900 }];
const MOBILE_SHAPES: readonly Shape[] = [
  { name: "390x844", width: 390, height: 844 },
  { name: "844x390", width: 844, height: 390 },
];

function shapesFor(projectName: string): readonly Shape[] {
  return projectName === "mobile" ? MOBILE_SHAPES : DESKTOP_SHAPES;
}

async function setShape(page: Page, shape: Shape): Promise<void> {
  await page.setViewportSize({ width: shape.width, height: shape.height });
  await page.waitForTimeout(120);
}

async function defaultShape(page: Page, projectName: string): Promise<void> {
  await setShape(
    page,
    projectName === "mobile"
      ? { name: "390x844", width: 390, height: 844 }
      : { name: "1440x900", width: 1440, height: 900 },
  );
}

interface UnitMetrics {
  readonly area: string;
  readonly label: string;
  readonly cx: number;
  readonly cy: number;
  readonly hit: string;
  readonly button: string | null;
  readonly insideButton: boolean;
}

async function unitMetrics(page: Page, name: string): Promise<UnitMetrics | null> {
  return page.evaluate((unitName) => {
    const el = [...document.querySelectorAll<HTMLElement>("[data-card-id]")].find(
      (card) =>
        (card.getAttribute("aria-label") ?? "").startsWith(`${unitName}, unit`) &&
        card.closest('section[aria-label="Your Base"], section[aria-label^="Battlefield "]') !==
          null,
    );
    if (el === undefined) return null;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const hit = document.elementFromPoint(cx, cy);
    const button = hit?.closest("button") ?? null;
    return {
      area: el.closest("section")?.getAttribute("aria-label") ?? "",
      label: el.getAttribute("aria-label") ?? "",
      cx,
      cy,
      hit:
        hit === null
          ? "nothing"
          : `${hit.tagName.toLowerCase()}[${hit.textContent?.trim().slice(0, 30) ?? ""}]`,
      button: button?.getAttribute("aria-label") ?? null,
      insideButton: button !== null && (button === hit || button.contains(hit)),
    };
  }, name);
}

interface TagMetrics {
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly hitAreaHeight: number;
}

async function tagMetrics(page: Page, unitName: string): Promise<readonly TagMetrics[]> {
  return page.evaluate((name) => {
    const el = [...document.querySelectorAll<HTMLElement>("[data-card-id]")].find(
      (card) =>
        (card.getAttribute("aria-label") ?? "").startsWith(`${name}, unit`) &&
        card.closest('section[aria-label="Your Base"], section[aria-label^="Battlefield "]') !==
          null,
    );
    const slot = el?.closest("li");
    if (slot === null || slot === undefined) return [];
    return [...slot.querySelectorAll<HTMLElement>("[data-attached-to]")].map((tag) => {
      const rect = tag.getBoundingClientRect();
      const hitArea = tag.parentElement?.querySelector<HTMLElement>("[data-attached-hit]");
      return {
        label: tag.getAttribute("aria-label") ?? "",
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
        hitAreaHeight: hitArea?.getBoundingClientRect().height ?? 0,
      };
    });
  }, unitName);
}

async function expectCenterAction(
  page: Page,
  shapes: readonly Shape[],
  unitName: string,
  expected: RegExp,
  proof: Proof,
): Promise<UnitMetrics> {
  let last: UnitMetrics | null = null;
  for (const shape of shapes) {
    await setShape(page, shape);
    const metrics = await unitMetrics(page, unitName);
    expect(metrics, `${shape.name}: ${unitName} is on the board`).not.toBeNull();
    expect(metrics!.insideButton, `${shape.name}: centre hit ${metrics!.hit}`).toBe(true);
    expect(metrics!.button ?? "", `${shape.name}: centre button`).toMatch(expected);
    proof.note(`${shape.name}: centre of ${unitName} hits "${metrics!.button}"`);
    last = metrics;
  }
  return last!;
}

async function expectReadyUnitCentreSelects(
  page: Page,
  shapes: readonly Shape[],
  unitName: string,
  proof: Proof,
): Promise<void> {
  for (const shape of shapes) {
    await setShape(page, shape);
    const metrics = await unitMetrics(page, unitName);
    expect(metrics, `${shape.name}: ${unitName} is on the board`).not.toBeNull();
    expect(metrics!.insideButton, `${shape.name}: centre hit ${metrics!.hit}`).toBe(true);
    expect(metrics!.button ?? "", `${shape.name}: centre button`).toMatch(
      new RegExp(`^Move ${unitName},`),
    );
    await page.mouse.click(metrics!.cx, metrics!.cy);
    await expect(page.getByTestId("play-action")).toContainText("1 unit selected");
    await expect(page.getByRole("button", { name: /^Move here:/ }).first()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("play-action")).toHaveCount(0);
    proof.note(`${shape.name}: centre click on ${unitName} selected it for Move`);
  }
}

async function expectTagsOpen(
  page: Page,
  shapes: readonly Shape[],
  unitName: string,
  gearNames: readonly string[],
  proof: Proof,
  touch: boolean,
): Promise<void> {
  for (const shape of shapes) {
    await setShape(page, shape);
    const tags = await tagMetrics(page, unitName);
    expect(tags.map((tag) => tag.label.split(",")[0]).sort(), shape.name).toEqual(
      [...gearNames].sort(),
    );
    if (touch) {
      for (const tag of tags) {
        expect(
          tag.hitAreaHeight,
          `${shape.name}: ${tag.label} touch target`,
        ).toBeGreaterThanOrEqual(44);
      }
    }
    for (const tag of tags) {
      const gearName = tag.label.split(",")[0]!;
      const x = tag.x + Math.max(4, tag.width * GEAR_POINT);
      const y = tag.y + tag.height / 2;
      await page.mouse.click(x, y);
      const dialog = page.getByRole("dialog");
      await expect(dialog, `${shape.name}: ${gearName} opens from its label`).toHaveAttribute(
        "aria-label",
        `${gearName}, large preview`,
      );
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
    }
    proof.note(`${shape.name}: ${gearNames.length} Equipment label(s) open from their own labels`);
  }
}

async function equipToUnit(page: Page, unitName: string, gearName: string): Promise<void> {
  const equip = page.getByRole("button", { name: "Equip", exact: true });
  await expect(equip).toBeVisible();
  await equip.click();
  await expect
    .poll(async () => (await unitMetrics(page, unitName))?.label ?? "")
    .toContain(gearName);
  await expect
    .poll(async () => (await unitMetrics(page, unitName))?.label ?? "")
    .toMatch(/attached/);
}

async function settleShowdown(page: Page): Promise<void> {
  const action = page.getByTestId("chain-action");
  for (let i = 0; i < 80; i += 1) {
    const text = ((await action.textContent().catch(() => "")) ?? "").trim();
    if (text === "End Turn") return;
    const pass = page.getByRole("button", { name: "Pass Focus" });
    if (
      (await pass.isVisible().catch(() => false)) &&
      (await pass.isEnabled().catch(() => false))
    ) {
      await pass.click().catch(() => {});
    }
    await page.waitForTimeout(150);
  }
  throw new Error("The Showdown after a Move never closed.");
}

async function moveToFirstBattlefield(page: Page, unitName: string): Promise<string> {
  await page
    .getByRole("button", { name: new RegExp(`^Move ${unitName},`) })
    .first()
    .click();
  const destination = page.getByRole("button", { name: /^Move here: / }).first();
  const label = (await destination.getAttribute("aria-label")) ?? "";
  const battlefield = label.replace(/^Move here: /, "");
  await destination.click();
  await expect
    .poll(async () =>
      (await regionCards(page, `Battlefield ${battlefield}`)).some((card) =>
        card.startsWith(`${unitName}, unit`),
      ),
    )
    .toBe(true);
  return battlefield;
}

async function moveToBase(page: Page, unitName: string): Promise<void> {
  await page
    .getByRole("button", { name: new RegExp(`^Move ${unitName},`) })
    .first()
    .click();
  await page.getByRole("button", { name: "Move here: Your Base" }).click();
  await expect
    .poll(async () =>
      (await regionCards(page, "Your Base")).some((card) => card.startsWith(`${unitName}, unit`)),
    )
    .toBe(true);
}

// #1291: attached Equipment labels over the unit's centre must not steal the
// Move / Choose / Abilities click. 1, 2 and 3 Equipment on the same unit, ready
// and exhausted, in the Base and at a battlefield, at 390x844, 844x390 and 1440x900;
// every attached Equipment still opens its large preview from its own label and
// keeps a 44px touch target.
test("Equipment labels leave the unit centre clickable in every board state (#1291)", async ({
  page,
  proof,
}, testInfo) => {
  test.setTimeout(240_000);
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/1291",
  });
  proof.seed = SEED;
  const shapes = shapesFor(testInfo.project.name);
  const touch = testInfo.project.name === "mobile";
  const UNIT = "Steel Paws";

  await page.addInitScript(() => window.localStorage.setItem("riftbound.skipBotAnimation", "true"));
  await startMatch(page, {
    deck: DECK,
    opponent: PASSIVE_BOT_DECK,
    seed: SEED,
    skipAnimation: true,
  });

  // Turn 1: Steel Paws enters exhausted with Doran's Shield attached (Base, 1, exhausted).
  await playFromHand(page, UNIT);
  await playFromHand(page, "Doran's Shield");
  await equipToUnit(page, UNIT, "Doran's Shield");
  await expect
    .poll(async () => (await regionCards(page, "Your Base")).join(" | "))
    .toContain("with Doran's Shield attached");
  await expectTagsOpen(page, shapes, UNIT, ["Doran's Shield"], proof, touch);
  await defaultShape(page, testInfo.project.name);
  await endTurn(page);

  // Turn 2: Base, ready, 1 Equipment; moves to a battlefield exhausted with 1 Equipment.
  await expect
    .poll(async () => (await regionCards(page, "Your Base")).join(" | "))
    .toContain("ready");
  await expectReadyUnitCentreSelects(page, shapes, UNIT, proof);
  await defaultShape(page, testInfo.project.name);
  await expectTagsOpen(page, shapes, UNIT, ["Doran's Shield"], proof, touch);
  await defaultShape(page, testInfo.project.name);
  await moveToFirstBattlefield(page, UNIT);
  await settleShowdown(page);
  await expectTagsOpen(page, shapes, UNIT, ["Doran's Shield"], proof, touch);
  await defaultShape(page, testInfo.project.name);
  await endTurn(page);

  // Turn 3: battlefield, ready, 1 Equipment; attach Soul Sword (2), then move to the
  // Base exhausted with 2 Equipment.
  await expect(
    page.getByRole("button", { name: new RegExp(`^Move ${UNIT},`) }).first(),
  ).toBeVisible();
  await expectReadyUnitCentreSelects(page, shapes, UNIT, proof);
  await defaultShape(page, testInfo.project.name);
  await playFromHand(page, "Soul Sword");
  await equipToUnit(page, UNIT, "Soul Sword");
  await expect
    .poll(async () => (await page.evaluate(() => document.body.innerText)).includes("Soul Sword"))
    .toBe(true);
  await expectCenterAction(page, shapes, UNIT, new RegExp(`^Move ${UNIT},`), proof);
  await expectTagsOpen(page, shapes, UNIT, ["Doran's Shield", "Soul Sword"], proof, touch);
  await defaultShape(page, testInfo.project.name);
  await moveToBase(page, UNIT);
  await expect
    .poll(async () => (await regionCards(page, "Your Base")).join(" | "))
    .toContain("exhausted");
  await expectTagsOpen(page, shapes, UNIT, ["Doran's Shield", "Soul Sword"], proof, touch);
  await defaultShape(page, testInfo.project.name);
  await endTurn(page);

  // Turn 4: Base, ready, 2 Equipment; move back to a battlefield exhausted with 2.
  await expect(
    page.getByRole("button", { name: new RegExp(`^Move ${UNIT},`) }).first(),
  ).toBeVisible();
  await expectReadyUnitCentreSelects(page, shapes, UNIT, proof);
  await defaultShape(page, testInfo.project.name);
  await moveToFirstBattlefield(page, UNIT);
  await settleShowdown(page);
  await expectTagsOpen(page, shapes, UNIT, ["Doran's Shield", "Soul Sword"], proof, touch);
  await defaultShape(page, testInfo.project.name);
  await endTurn(page);

  // Turn 5: battlefield, ready, 2 Equipment; attach Eye of the Herald (3), then move to
  // the Base exhausted with 3 Equipment.
  await expect(
    page.getByRole("button", { name: new RegExp(`^Move ${UNIT},`) }).first(),
  ).toBeVisible();
  await expectReadyUnitCentreSelects(page, shapes, UNIT, proof);
  await defaultShape(page, testInfo.project.name);
  await playFromHand(page, "Eye of the Herald");
  await equipToUnit(page, UNIT, "Eye of the Herald");
  await expect
    .poll(async () =>
      (await page.evaluate(() => document.body.innerText)).includes("Eye of the Herald"),
    )
    .toBe(true);
  await expectCenterAction(page, shapes, UNIT, new RegExp(`^Move ${UNIT},`), proof);
  await expectTagsOpen(
    page,
    shapes,
    UNIT,
    ["Doran's Shield", "Soul Sword", "Eye of the Herald"],
    proof,
    touch,
  );
  await defaultShape(page, testInfo.project.name);
  await moveToBase(page, UNIT);
  await expectTagsOpen(
    page,
    shapes,
    UNIT,
    ["Doran's Shield", "Soul Sword", "Eye of the Herald"],
    proof,
    touch,
  );
  await defaultShape(page, testInfo.project.name);
  // Apprentice Smith gives Block a second legal unit to choose from; choosing at the
  // centre of exhausted Steel Paws (Base, 3 Equipment) must reach its Choose button.
  await playFromHand(page, "Apprentice Smith");
  await playFromHand(page, "Block");
  await expectCenterAction(page, shapes, UNIT, /^Choose Steel Paws, unit/, proof);
  const chosen = await unitMetrics(page, UNIT);
  await page.mouse.click(chosen!.cx, chosen!.cy);
  const confirm = page.getByRole("button", { name: /^Confirm( target)?$/ });
  await expect(confirm).toBeVisible();
  await confirm.click();
  await expect(page.getByTestId("decision")).toContainText("No decision pending.", {
    timeout: 5_000,
  });
  await passChain(page);
  proof.note("Block chose Steel Paws at the centre of an exhausted Base unit with 3 Equipment");
  await defaultShape(page, testInfo.project.name);
  await endTurn(page);

  // Turn 6: Base, ready, 3 Equipment; move to a battlefield exhausted with 3.
  await expect(
    page.getByRole("button", { name: new RegExp(`^Move ${UNIT},`) }).first(),
  ).toBeVisible();
  await expectReadyUnitCentreSelects(page, shapes, UNIT, proof);
  await defaultShape(page, testInfo.project.name);
  await moveToFirstBattlefield(page, UNIT);
  await settleShowdown(page);
  await expectTagsOpen(
    page,
    shapes,
    UNIT,
    ["Doran's Shield", "Soul Sword", "Eye of the Herald"],
    proof,
    touch,
  );
});

// #1297 (and #1291 on an ability unit): an exhausted battlefield unit whose only
// control is "Abilities of <card>" receives the click at its centre even with
// attached Equipment tags over it; the ability popover opens.
test("Abilities of an exhausted battlefield unit receives the centre click (#1297)", async ({
  page,
  proof,
}, testInfo) => {
  test.setTimeout(240_000);
  for (const issue of [1291, 1297]) {
    test.info().annotations.push({
      type: "issue",
      description: `https://github.com/MarcoMonteiro94/riftbound-trainer/issues/${issue}`,
    });
  }
  proof.seed = SEED;
  const shapes = shapesFor(testInfo.project.name);
  const touch = testInfo.project.name === "mobile";
  const UNIT = "Azir - Ascendant";

  await page.addInitScript(() => window.localStorage.setItem("riftbound.skipBotAnimation", "true"));
  await startMatch(page, {
    deck: DECK,
    opponent: PASSIVE_BOT_DECK,
    seed: SEED,
    skipAnimation: true,
  });
  for (let turn = 1; turn < 5; turn += 1) await endTurn(page);

  // Turn 5: 10 runes pay for Azir - Ascendant and the three 1-cost Equipment; he
  // enters exhausted in the Base with 3 Equipment and a legal [Action] ability.
  await page
    .getByRole("region", { name: "Your Champion Zone" })
    .getByRole("button", { name: /^Select Azir - Ascendant/ })
    .click();
  await page.getByRole("button", { name: "Play here: Your Base" }).click();
  const confirm = page.getByRole("button", { name: "Confirm play", exact: true });
  if (await confirm.isVisible().catch(() => false)) await confirm.click();
  await expect
    .poll(async () => (await regionCards(page, "Your Base")).join(" | "))
    .toContain("Azir - Ascendant");
  for (const gear of ["Doran's Shield", "Soul Sword", "Eye of the Herald"]) {
    await playFromHand(page, gear);
    await equipToUnit(page, UNIT, gear);
  }
  await expect
    .poll(async () => (await regionCards(page, "Your Base")).join(" | "))
    .toContain("with Doran's Shield, Soul Sword, Eye of the Herald attached");

  await expectCenterAction(page, shapes, UNIT, /^Abilities of Azir - Ascendant,/, proof);
  await expectTagsOpen(
    page,
    shapes,
    UNIT,
    ["Doran's Shield", "Soul Sword", "Eye of the Herald"],
    proof,
    touch,
  );
  const baseCentre = await unitMetrics(page, UNIT);
  await page.mouse.click(baseCentre!.cx, baseCentre!.cy);
  await expect(page.getByRole("button", { name: /^Activate: Action / }).first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: /^Activate: Action / })).toHaveCount(0);
  proof.note("centre click opened Azir - Ascendant's ability popover in the Base");

  await defaultShape(page, testInfo.project.name);
  await endTurn(page);

  // Turn 6: ready in the Base, then Move to a battlefield -> exhausted, with the
  // Abilities toggle as its only unit control.
  await expectCenterAction(page, shapes, UNIT, new RegExp(`^Move ${UNIT},`), proof);
  await defaultShape(page, testInfo.project.name);
  const battlefield = await moveToFirstBattlefield(page, UNIT);
  await expect
    .poll(async () => (await regionCards(page, `Battlefield ${battlefield}`)).join(" | "))
    .toContain("exhausted");
  await expectCenterAction(page, shapes, UNIT, /^Abilities of Azir - Ascendant,/, proof);
  const fieldCentre = await unitMetrics(page, UNIT);
  await page.mouse.click(fieldCentre!.cx, fieldCentre!.cy);
  await expect(page.getByRole("button", { name: /^Activate: Action / }).first()).toBeVisible();
  proof.note(
    `centre click opened Azir - Ascendant's ability popover at ${battlefield} (exhausted)`,
  );
  await expectTagsOpen(
    page,
    shapes,
    UNIT,
    ["Doran's Shield", "Soul Sword", "Eye of the Herald"],
    proof,
    touch,
  );
});
