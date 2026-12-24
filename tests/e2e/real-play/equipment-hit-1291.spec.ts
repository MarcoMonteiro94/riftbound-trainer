import { expect, type Page } from "@playwright/test";
import {
  endTurn,
  passChain,
  playFromHand,
  regionCards,
  startMatch,
} from "../../../scripts/play/driver";
import { checkInvariants } from "../../../scripts/play/invariants";
import { IDLE_BOT_DECK, PASSIVE_BOT_DECK } from "./decks";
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

/** A real touch on the phone, a mouse click on the desktop. */
async function tapAt(page: Page, x: number, y: number, touch: boolean): Promise<void> {
  if (touch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

async function longPressAt(page: Page, x: number, y: number): Promise<void> {
  const client = await page.context().newCDPSession(page);
  await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  await page.waitForTimeout(700);
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await client.detach();
}

interface CardShare {
  /**
   * % of the unit card's pixels whose tap lands on the unit's own control. Pixels under
   * a neighbouring card (a crowded battlefield) belong to that card and do not count.
   */
  readonly area: number;
  /** The unit has a control of its own right now (Move, Choose, Abilities). */
  readonly action: boolean;
  /** Without an action: % of the card that reaches the unit's View button, and one such point. */
  readonly view: number;
  readonly viewPoint: { readonly x: number; readonly y: number } | null;
  /** Centre, 25% and 75% down, 25% and 75% across. */
  readonly points: readonly { readonly x: number; readonly y: number; readonly at: string }[];
}

async function cardShare(page: Page, unitName: string): Promise<CardShare> {
  return page.evaluate((name) => {
    const el = [...document.querySelectorAll<HTMLElement>("[data-card-id]")].find(
      (card) =>
        (card.getAttribute("aria-label") ?? "").startsWith(`${name}, unit`) &&
        card.closest('section[aria-label="Your Base"], section[aria-label^="Battlefield "]') !==
          null,
    )!;
    const isUnit = (node: Element | null) => {
      const label = node?.closest("button")?.getAttribute("aria-label") ?? "";
      return ["Move", "Choose", "Abilities of"].some((verb) =>
        label.startsWith(`${verb} ${name},`),
      );
    };
    const rect = el.getBoundingClientRect();
    let all = 0;
    let unit = 0;
    const viewHits: { x: number; y: number }[] = [];
    const slot = el.closest("li");
    for (let x = Math.ceil(rect.left); x < rect.right; x += 1) {
      for (let y = Math.ceil(rect.top); y < rect.bottom; y += 1) {
        const hit = document.elementFromPoint(x, y);
        const owner = hit?.closest("li");
        if (owner && owner !== slot) continue;
        all += 1;
        if (isUnit(hit)) unit += 1;
        const label = hit?.closest("button")?.getAttribute("aria-label") ?? "";
        if (label.startsWith(`View ${name},`)) viewHits.push({ x, y });
      }
    }
    const at = (fx: number, fy: number) => ({
      x: rect.left + rect.width * fx,
      y: rect.top + rect.height * fy,
      at: `${fx * 100}%/${fy * 100}%`,
    });
    return {
      area: (100 * unit) / all,
      action: isUnit(el),
      view: (100 * viewHits.length) / all,
      viewPoint: viewHits[Math.floor(viewHits.length / 2)] ?? null,
      points: [at(0.5, 0.5), at(0.5, 0.25), at(0.5, 0.75), at(0.25, 0.5), at(0.75, 0.5)],
    };
  }, unitName);
}

async function expectCenterAction(
  page: Page,
  shapes: readonly Shape[],
  unitName: string,
  expected: RegExp,
  proof: Proof,
  touch: boolean,
): Promise<void> {
  for (const shape of shapes) {
    await setShape(page, shape);
    const metrics = await unitMetrics(page, unitName);
    expect(metrics, `${shape.name}: ${unitName} is on the board`).not.toBeNull();
    expect(metrics!.insideButton, `${shape.name}: centre hit ${metrics!.hit}`).toBe(true);
    expect(metrics!.button ?? "", `${shape.name}: centre button`).toMatch(expected);
    const share = await cardShare(page, unitName);
    if (touch) expect(share.area, `${shape.name}: % of ${unitName}`).toBeGreaterThanOrEqual(90);
    proof.note(
      `${shape.name}: centre of ${unitName} hits "${metrics!.button}", ${Math.round(share.area)}% of the card`,
    );
  }
}

const inside = (tag: TagMetrics, x: number, y: number) =>
  x >= tag.x && x <= tag.x + tag.width && y >= tag.y && y <= tag.y + tag.height;

/**
 * Points of the card select the ready unit for Move: on touch, Equipment tags
 * included; with a mouse, the centre and the points outside the tags.
 */
async function expectReadyUnitSelects(
  page: Page,
  shapes: readonly Shape[],
  unitName: string,
  proof: Proof,
  touch: boolean,
): Promise<void> {
  await expectCenterAction(page, shapes, unitName, new RegExp(`^Move ${unitName},`), proof, touch);
  for (const shape of shapes) {
    await setShape(page, shape);
    const tags = await tagMetrics(page, unitName);
    const { points } = await cardShare(page, unitName);
    const onTags = tags.map((tag) => ({
      x: tag.x + tag.width / 2,
      y: tag.y + tag.height / 2,
      at: `on ${tag.label.split(",")[0]}`,
    }));
    const targets = touch
      ? [...points, ...onTags]
      : points.filter((p, i) => i === 0 || !tags.some((tag) => inside(tag, p.x, p.y)));
    for (const point of targets) {
      await tapAt(page, point.x, point.y, touch);
      await expect(
        page.getByTestId("play-action"),
        `${shape.name}: ${point.at} selects ${unitName}`,
      ).toContainText("1 unit selected");
      await expect(page.getByRole("button", { name: /^Move here:/ }).first()).toBeVisible();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("play-action")).toHaveCount(0);
    }
    proof.note(`${shape.name}: ${targets.length} points of ${unitName} selected it for Move`);
  }
}

/**
 * Each Equipment opens its own preview: from a tap or click on its tag or, on touch
 * with a unit action, from a long press that leaves the unit alone. Its View button
 * stays reachable from the keyboard in both cases.
 */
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
    const { action, view, viewPoint } = await cardShare(page, unitName);
    const before = (await unitMetrics(page, unitName))!;
    const dialog = page.getByRole("dialog");
    const expectOpen = async (gearName: string, how: string) => {
      await expect(dialog, `${shape.name}: ${gearName} opens from ${how}`).toHaveAttribute(
        "aria-label",
        `${gearName}, large preview`,
      );
      // The dialog ignores a close right after a long press.
      await page.waitForTimeout(400);
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
    };
    for (const tag of tags) {
      const gearName = tag.label.split(",")[0]!;
      const x = tag.x + Math.max(4, tag.width * GEAR_POINT);
      const y = tag.y + tag.height / 2;
      if (touch && action) {
        await longPressAt(page, x, y);
        await expectOpen(gearName, "a long press on its tag");
      } else {
        // A 44px target per tag only fits the card with fewer than three.
        if (touch && tags.length < 3) {
          expect(
            tag.hitAreaHeight,
            `${shape.name}: ${tag.label} touch target`,
          ).toBeGreaterThanOrEqual(44);
        }
        await tapAt(page, x, y, touch);
        await expectOpen(gearName, "a tap on its tag");
      }
      await page.getByRole("button", { name: `View ${tag.label}`, exact: true }).focus();
      await page.keyboard.press("Enter");
      await expectOpen(gearName, "the keyboard");
    }
    if (touch && !action) {
      // Nothing to do on the unit: it still opens from a clear part of its own card.
      expect(await checkInvariants(page), `${shape.name}: table invariants`).toEqual([]);
      expect(viewPoint, `${shape.name}: a clear part of ${unitName}`).not.toBeNull();
      await tapAt(page, viewPoint!.x, viewPoint!.y, touch);
      await expect(page.locator('[data-testid="card-preview"][data-mode="peek"]')).toBeVisible();
      await page.keyboard.press("Escape");
      await longPressAt(page, viewPoint!.x, viewPoint!.y);
      await expectOpen(unitName, "a long press on a clear part");
      proof.note(
        `${shape.name}: ${unitName} without an action, ${tags.length} Equipment, ${Math.round(view)}% of the card`,
      );
      console.log("VIEWAREA", shape.name, tags.length, Math.round(view));
    }
    await expect(page.getByTestId("play-action")).toHaveCount(0);
    expect((await unitMetrics(page, unitName))!.area, `${shape.name}: ${unitName} stayed`).toBe(
      before.area,
    );
    proof.note(`${shape.name}: ${gearNames.length} Equipment open on their own`);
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
// on touch the whole card acts while the unit has an action, and every attached
// Equipment still opens its large preview (long press then, a 44px tap otherwise).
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
    opponent: IDLE_BOT_DECK,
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
  await expectReadyUnitSelects(page, shapes, UNIT, proof, touch);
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
  await expectReadyUnitSelects(page, shapes, UNIT, proof, touch);
  await defaultShape(page, testInfo.project.name);
  await playFromHand(page, "Soul Sword");
  await equipToUnit(page, UNIT, "Soul Sword");
  await expect
    .poll(async () => (await page.evaluate(() => document.body.innerText)).includes("Soul Sword"))
    .toBe(true);
  await expectCenterAction(page, shapes, UNIT, new RegExp(`^Move ${UNIT},`), proof, touch);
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
  await expectReadyUnitSelects(page, shapes, UNIT, proof, touch);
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
  await expectReadyUnitSelects(page, shapes, UNIT, proof, touch);
  await defaultShape(page, testInfo.project.name);
  await playFromHand(page, "Eye of the Herald");
  await equipToUnit(page, UNIT, "Eye of the Herald");
  await expect
    .poll(async () =>
      (await page.evaluate(() => document.body.innerText)).includes("Eye of the Herald"),
    )
    .toBe(true);
  await expectCenterAction(page, shapes, UNIT, new RegExp(`^Move ${UNIT},`), proof, touch);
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
  // An Equipment with an action of its own (Equip again) keeps the short tap.
  await defaultShape(page, testInfo.project.name);
  const reequip = page.getByRole("button", { name: /^Select Doran's Shield, .*playable$/ });
  await expect(reequip).toBeVisible();
  const own = (await reequip.boundingBox())!;
  await tapAt(page, own.x + own.width * GEAR_POINT, own.y + own.height / 2, touch);
  await expect(reequip).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  proof.note("Doran's Shield, able to Equip again, took the short tap on its own tag");
  await playFromHand(page, "Block");
  await expectCenterAction(page, shapes, UNIT, /^Choose Steel Paws, unit/, proof, touch);
  // On touch the choice is made on top of an Equipment tag.
  const chosen = (await unitMetrics(page, UNIT))!;
  const tag = (await tagMetrics(page, UNIT))[0]!;
  await tapAt(
    page,
    touch ? tag.x + tag.width / 2 : chosen.cx,
    touch ? tag.y + tag.height / 2 : chosen.cy,
    touch,
  );
  const confirm = page.getByRole("button", { name: /^Confirm( target)?$/ });
  await expect(confirm).toBeVisible();
  await confirm.click();
  await expect(page.getByTestId("decision")).toContainText("No decision pending.", {
    timeout: 5_000,
  });
  await passChain(page);
  proof.note("Block chose Steel Paws, an exhausted Base unit with 3 Equipment");
  await defaultShape(page, testInfo.project.name);
  // The runes are spent: no Empower left, so the unit with 3 Equipment only has View.
  for (const shape of shapes) {
    await setShape(page, shape);
    expect((await cardShare(page, UNIT)).action, `${shape.name}: ${UNIT} has no action`).toBe(
      false,
    );
  }
  await expectTagsOpen(
    page,
    shapes,
    UNIT,
    ["Doran's Shield", "Soul Sword", "Eye of the Herald"],
    proof,
    touch,
  );
  await defaultShape(page, testInfo.project.name);
  await endTurn(page);

  // Turn 6: Base, ready, 3 Equipment; move to a battlefield exhausted with 3.
  await expect(
    page.getByRole("button", { name: new RegExp(`^Move ${UNIT},`) }).first(),
  ).toBeVisible();
  await expectReadyUnitSelects(page, shapes, UNIT, proof, touch);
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

  await expectCenterAction(page, shapes, UNIT, /^Abilities of Azir - Ascendant,/, proof, touch);
  await expectTagsOpen(
    page,
    shapes,
    UNIT,
    ["Doran's Shield", "Soul Sword", "Eye of the Herald"],
    proof,
    touch,
  );
  const baseCentre = await unitMetrics(page, UNIT);
  await tapAt(page, baseCentre!.cx, baseCentre!.cy, touch);
  await expect(page.getByRole("button", { name: /^Activate: Action / }).first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: /^Activate: Action / })).toHaveCount(0);
  proof.note("centre click opened Azir - Ascendant's ability popover in the Base");

  await defaultShape(page, testInfo.project.name);
  await endTurn(page);

  // Turn 6: ready in the Base, then Move to a battlefield -> exhausted, with the
  // Abilities toggle as its only unit control.
  await expectCenterAction(page, shapes, UNIT, new RegExp(`^Move ${UNIT},`), proof, touch);
  await defaultShape(page, testInfo.project.name);
  const battlefield = await moveToFirstBattlefield(page, UNIT);
  await expect
    .poll(async () => (await regionCards(page, `Battlefield ${battlefield}`)).join(" | "))
    .toContain("exhausted");
  await expectCenterAction(page, shapes, UNIT, /^Abilities of Azir - Ascendant,/, proof, touch);
  const fieldCentre = await unitMetrics(page, UNIT);
  await tapAt(page, fieldCentre!.cx, fieldCentre!.cy, touch);
  await expect(page.getByRole("button", { name: /^Activate: Action / }).first()).toBeVisible();
  proof.note(
    `centre click opened Azir - Ascendant's ability popover at ${battlefield} (exhausted)`,
  );
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: /^Activate: Action / })).toHaveCount(0);
  await expectTagsOpen(
    page,
    shapes,
    UNIT,
    ["Doran's Shield", "Soul Sword", "Eye of the Herald"],
    proof,
    touch,
  );
});
