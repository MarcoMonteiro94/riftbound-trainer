import { expect, test, type Page } from "@playwright/test";

// #780, played from the hand against the bot, with no injected state: a Chaos deck saved locally
// (the way a player imports one) plays out to 10 Runes, then plays Baron Nashor. The opponent
// is a passive deck so it never wins before the 5th turn. Fixed seed: its opening hand holds
// two Barons. Checks the Baron Pit as the 3rd battlefield, Nashor entering it, the Might bonus on
// the other friendly units, a unit moving to the Pit, and the 3-battlefield layout at four sizes.
const rest = {
  legend: "Vex - Gloomist",
  champion: "Vex - Apathetic",
  runes: [
    { name: "Chaos Rune", count: 6 },
    { name: "Calm Rune", count: 6 },
  ],
  battlefields: ["Abandoned Hall", "Altar to Unity", "Aspirant's Climb"],
};
const chaos = {
  ...rest,
  mainDeck: [
    { name: "Vex - Apathetic", count: 1 },
    { name: "Baron Nashor", count: 3 },
    ...[
      "Windsinger",
      "Mister Root",
      "Siren of the Shallows",
      "Gust Monk",
      "Scuttle Crab",
      "Lonely Poro",
      "Stalwart Poro",
      "Ol' Poro",
      "Entrenched Boar",
      "Mutated Mouser",
      "Wuju Apprentice",
      "Shadow Order Disciple",
    ].map((name) => ({ name, count: 3 })),
  ],
};
const idle = {
  ...rest,
  mainDeck: [
    { name: "Vex - Apathetic", count: 1 },
    ...[
      "Angler Wyrm",
      "Beast Below",
      "Ocean Drake",
      "Soulgorger",
      "Maduli the Gatekeeper",
      "Mindsplitter",
      "Rhasa the Sunderer",
      "Needlessly Large Yordle",
      "Vilemaw",
      "Whiteflame Protector",
      "Astral Heron",
      "Eclipse Herald",
      "Heartening Soul",
    ].map((name) => ({ name, count: 3 })),
  ],
};

const SIZES = [
  { width: 1440, height: 900 },
  { width: 2560, height: 1300 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
] as const;

/** One DOM pass: answers a prompt, resolves/passes, plays a unit, or ends the turn. */
async function act(page: Page): Promise<string> {
  return page.evaluate(() => {
    const buttons = [...document.querySelectorAll<HTMLButtonElement>("button")].filter(
      (b) => !b.disabled && b.getClientRects().length > 0,
    );
    const label = (b: HTMLElement) => b.getAttribute("aria-label") ?? b.textContent?.trim() ?? "";
    const find = (re: RegExp) => buttons.find((b) => re.test(label(b)));
    const no = find(/^No$/);
    if (no) {
      no.click();
      return "no";
    }
    const pass = find(/^(Resolve|Pass Focus)$/);
    if (pass) {
      pass.click();
      return "pass";
    }
    const confirm = find(/^Confirm play$/);
    if (confirm) {
      confirm.click();
      return "confirm";
    }
    // From the 4th turn on (8 Runes) the units stop: Baron Nashor needs all 10 ready on the 5th.
    const heading = document.querySelector('[aria-label="You: Runes"]')?.textContent ?? "";
    const runes = /(\d+) ready.*?(\d+) exhausted/.exec(heading);
    if (!runes || Number(runes[1]) + Number(runes[2]) < 8) {
      const unit = find(/^Select (?!Baron).*unit.*, playable$/);
      if (unit) {
        unit.click();
        return "select";
      }
    }
    const end = find(/^End Turn/i);
    const mine = !!document.querySelector('[role=group][aria-label^="You: You, taking"]');
    if (end && mine) {
      end.click();
      return "end";
    }
    return "wait";
  });
}

/** The Might of every unit tile on the board, keyed by "name#n" (several copies may be in play). */
async function mights(page: Page): Promise<Record<string, number>> {
  return page.evaluate(() => {
    const out: Record<string, number> = {};
    const seen: Record<string, number> = {};
    for (const el of document.querySelectorAll(
      '[aria-label="Your Base"] [role="img"], [aria-label^="Your units at"] [role="img"]',
    )) {
      const m = /^(.+?), unit, cost \d+, (\d+) Might/.exec(el.getAttribute("aria-label") ?? "");
      if (!m) continue;
      const n = (seen[m[1]!] = (seen[m[1]!] ?? 0) + 1);
      out[`${m[1]}#${n}`] = Number(m[2]);
    }
    return out;
  });
}

async function layout(page: Page) {
  return page.evaluate(() => {
    const section = document.querySelector<HTMLElement>('[aria-label="Battlefields"]')!;
    const tiles = [...section.children].map((c) => c.getBoundingClientRect());
    const overlap = tiles.some((a, i) =>
      tiles.some(
        (b, j) =>
          j > i &&
          a.left < b.right - 1 &&
          b.left < a.right - 1 &&
          a.top < b.bottom - 1 &&
          b.top < a.bottom - 1,
      ),
    );
    const root = document.scrollingElement!;
    const children = [...section.children] as HTMLElement[];
    const clickable = children.every((c) => {
      const r = c.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return hit !== null && c.contains(hit);
    });
    return {
      count: tiles.length,
      overlap,
      clickable,
      inViewport: tiles.every(
        (r) =>
          r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1,
      ),
      scrollX: root.scrollWidth - root.clientWidth,
      scrollY: root.scrollHeight - root.clientHeight,
    };
  });
}

test.use({ actionTimeout: 15_000 });

test("Baron Nashor enters the Baron Pit, buffs the others and the 3 battlefields fit", async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000);
  await page.addInitScript(
    ([a, b]) => {
      window.localStorage.setItem(
        "riftbound.localDecks",
        JSON.stringify([
          { id: "local-baron", name: "Baron", list: a, updatedAt: 1, isLegal: true },
          { id: "local-idle", name: "Idle", list: b, updatedAt: 1, isLegal: true },
        ]),
      );
    },
    [chaos, idle] as const,
  );
  await page.goto("/practice?seed=3&p1=local-baron&p2=local-idle&first=p1&setup=auto&level=facil");
  await page.getByRole("button", { name: "Keep hand" }).click();
  await page.getByRole("button", { name: "Start game" }).click();

  const baronCard = page.getByRole("button", { name: /^Select Baron Nashor.*, playable$/ });
  await expect(page.getByRole("region", { name: "Battlefields" })).toBeVisible();
  expect(await page.getByRole("region", { name: "Battlefields" }).locator("> *").count()).toBe(2);

  // Play units and end turns until Baron Nashor (10 Runes) is playable.
  for (
    let i = 0;
    i < 600 &&
    !(await baronCard
      .first()
      .isVisible()
      .catch(() => false));
    i++
  ) {
    const did = await act(page);
    await page.waitForTimeout(did === "wait" ? 250 : 80);
  }
  await expect(baronCard.first()).toBeVisible();
  const before = await mights(page);
  expect(Object.keys(before).length).toBeGreaterThan(0);

  // Baron Nashor from the hand.
  await baronCard.first().click();
  await page.getByRole("button", { name: "Confirm play" }).click();
  for (let i = 0; i < 20; i++) {
    const did = await act(page);
    if (did === "end") throw new Error("ended the turn before Baron resolved");
    if (did === "wait" && (await page.getByTestId("decision").innerText()).includes("No decision"))
      break;
    await page.waitForTimeout(100);
  }

  // 1. The Baron Pit is the 3rd battlefield and Nashor is on it.
  const battlefields = page.getByRole("region", { name: "Battlefields" });
  await expect(battlefields.locator("> *")).toHaveCount(3);
  await expect(battlefields).toContainText("Baron Pit");
  await expect(battlefields.getByRole("img", { name: /^Baron Nashor, unit/ })).toBeVisible();
  await expect(battlefields.getByTestId("battlefield-note")).toHaveText(
    "Units can move here from anywhere.",
  );

  // 2. Untargetable by enemy spells and abilities: covered by tests/unit/scripts/issue-780.test.ts
  //    (the bot hand is hidden, so no real match can offer it a target to try).

  // 3. Every other friendly unit shows +2 Might.
  const after = await mights(page);
  const buffed = Object.entries(before).filter(([k]) => !k.startsWith("Baron Nashor"));
  expect(buffed.length).toBeGreaterThan(0);
  for (const [key, might] of buffed) expect(after[key], key).toBe(might + 2);

  // 4. A unit moves to the Baron Pit from anywhere (resolve any trigger/Showdown first).
  const resolve = page.getByRole("button", { name: /^(Resolve|Pass Focus)$/ });
  const move = page.getByRole("button", { name: /^Move (?!Baron)/ }).first();
  for (let i = 0; i < 100 && (await move.count()) === 0; i++) {
    if (
      (await resolve
        .first()
        .isEnabled()
        .catch(() => false)) &&
      (await resolve.first().isVisible())
    ) {
      await resolve
        .first()
        .click()
        .catch(() => {});
    }
    await page.waitForTimeout(100);
  }
  await move.click();
  await page.getByRole("button", { name: /^Move here: .*Baron Pit/ }).click();
  await expect(battlefields.getByRole("img", { name: /unit/ })).not.toHaveCount(1);

  // Layout: no scroll, no overlap, every battlefield clickable at the four sizes.
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await page.waitForTimeout(400);
    const l = await layout(page);
    expect(l, `${size.width}x${size.height}`).toMatchObject({
      count: 3,
      overlap: false,
      clickable: true,
      inViewport: true,
    });
    expect(l.scrollX, `${size.width}x${size.height} scrollX`).toBeLessThanOrEqual(1);
    expect(l.scrollY, `${size.width}x${size.height} scrollY`).toBeLessThanOrEqual(1);
    await page.screenshot({
      path: testInfo.outputPath(`baron-pit-${size.width}x${size.height}.png`),
    });
  }
});
