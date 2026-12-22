import { expect, test, type Page } from "@playwright/test";
import { clickHeaderButton, waitForBoard } from "./helpers";
import { expectDecisionCentred } from "./support/decision-center";

// #386: the match board never scrolls, adapts to every viewport and keeps
// runes, battlefields and the hand readable. Desktop and mobile projects.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeEach(async ({ page }) => {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

const TABLE = '[data-testid="match-table"]';

const VIEWPORTS = [
  { width: 1920, height: 1080 },
  { width: 1440, height: 900 },
  { width: 1366, height: 768 },
  { width: 1280, height: 720 },
  { width: 1024, height: 768 },
  { width: 844, height: 390 },
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 768, height: 1024 },
] as const;

type StateName = "mulligan" | "player" | "bot" | "chain" | "showdown" | "decision" | "result";

async function enterState(page: Page, state: StateName): Promise<boolean> {
  switch (state) {
    case "mulligan":
      await page.goto("/practice?seed=1&vs=hotseat");
      await expect(page.getByRole("heading", { name: /mulligan/i })).toBeVisible();
      return true;
    case "player":
      await page.goto("/practice?scenario=incinerate");
      await expect(page.locator(TABLE)).toBeVisible();
      return true;
    case "bot":
      await page.goto("/practice?scenario=opponent-turn&vs=bot&level=mestre");
      await expect(page.locator(TABLE)).toBeVisible();
      return true;
    case "chain":
      await page.goto("/practice?scenario=spell-on-chain");
      await expect(page.locator(TABLE)).toBeVisible();
      return true;
    case "showdown":
      await page.goto("/practice?scenario=showdown");
      await expect(page.locator(TABLE)).toBeVisible();
      return true;
    case "decision":
      await page.goto("/practice?scenario=decision-yes-no");
      await expect(page.locator(TABLE)).toBeVisible();
      return true;
    case "result":
      await page.goto("/practice?seed=1&vs=hotseat");
      await clickHeaderButton(page, "Concede");
      await page.getByRole("button", { name: "Concede game" }).click();
      await expect(page.getByTestId("game-result")).toBeVisible();
      return false;
  }
}

async function boardMetrics(page: Page) {
  return page.evaluate((TABLE) => {
    const root = document.querySelector(TABLE) as HTMLElement;
    const scrolling = document.scrollingElement!;
    const scrollableZones: string[] = [];
    for (const el of root.querySelectorAll<HTMLElement>("*")) {
      if (
        el.closest(
          '[data-testid="log-section"], [data-testid="help-drawer"], [data-testid="history-timeline"], [data-testid="card-preview"]',
        )
      )
        continue;
      const style = getComputedStyle(el);
      const scrollY = ["auto", "scroll"].includes(style.overflowY);
      const scrollX = ["auto", "scroll"].includes(style.overflowX);
      const overY = scrollY && el.scrollHeight > el.clientHeight + 2;
      const overX = scrollX && el.scrollWidth > el.clientWidth + 2;
      if (overY || overX) {
        scrollableZones.push(
          `${el.tagName}.${String(el.className).slice(0, 40)} ${el.scrollWidth}x${el.scrollHeight} vs ${el.clientWidth}x${el.clientHeight}`,
        );
      }
    }
    const outOfBounds: string[] = [];
    for (const el of root.querySelectorAll<HTMLElement>("*")) {
      if (el.closest('[inert], [aria-hidden="true"]')) continue;
      let node: HTMLElement | null = el;
      let hidden = false;
      while (node !== null && node !== root.parentElement) {
        const style = getComputedStyle(node);
        if (
          style.display === "none" ||
          style.visibility === "hidden" ||
          Number(style.opacity) === 0 ||
          style.clipPath.includes("inset(50%)")
        ) {
          hidden = true;
          break;
        }
        node = node.parentElement;
      }
      if (hidden) continue;
      // A descendant clipped by the panel's internal scroll boxes (e.g. the
      // visible turn log) is not painted outside that box; the root's own clip
      // does not hide elements pushed off screen.
      const clipped = (() => {
        const panel = el.closest<HTMLElement>('[data-area="panel"]');
        if (panel === null || el === root) return false;
        const rect = el.getBoundingClientRect();
        let parent = el.parentElement;
        while (parent !== null && parent !== root) {
          if (!panel.contains(parent)) break;
          const style = getComputedStyle(parent);
          if (
            (style.overflowX === "auto" ||
              style.overflowX === "scroll" ||
              style.overflowY === "auto" ||
              style.overflowY === "scroll") &&
            parent.scrollHeight > parent.clientHeight + 2
          ) {
            const box = parent.getBoundingClientRect();
            if (
              rect.left < box.left - 1 ||
              rect.top < box.top - 1 ||
              rect.right > box.right + 1 ||
              rect.bottom > box.bottom + 1
            ) {
              return true;
            }
          }
          parent = parent.parentElement;
        }
        return false;
      })();
      if (clipped) continue;
      // #473/#699: the desktop hand fan used to bleed past the bottom edge; it is
      // now whole on screen, except with a "Playable from" strip in your band.
      if (
        el.closest('[data-area="hand"]') &&
        el.closest('[data-area="you"]')?.querySelector('[data-area="play-from-zone"]') &&
        window.innerWidth >= 900 &&
        window.innerHeight > 500
      )
        continue;
      // #473/#503: on a short desktop the opponent's hand shows only its lower
      // strip; its zone clips the rest and is itself checked.
      const opponentHand = el.closest<HTMLElement>('[data-area="opponent-hand"]');
      if (
        opponentHand !== null &&
        opponentHand !== el &&
        getComputedStyle(opponentHand).overflow === "hidden"
      )
        continue;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 1 || rect.height <= 1) continue;
      if (
        rect.left < -1 ||
        rect.top < -1 ||
        rect.right > window.innerWidth + 1 ||
        rect.bottom > window.innerHeight + 1
      ) {
        outOfBounds.push(
          `${el.tagName}.${String(el.className).slice(0, 36)} (${Math.round(rect.left)},${Math.round(rect.top)} ${Math.round(rect.width)}x${Math.round(rect.height)})`,
        );
      }
    }
    const hand = root.querySelector<HTMLElement>('[data-area="hand"] ul');
    const handScroll = hand === null ? null : { sw: hand.scrollWidth, cw: hand.clientWidth };
    const battlefields = [...root.querySelectorAll<HTMLElement>('[data-area="battlefield"]')].map(
      (el) => {
        const box = el.getBoundingClientRect();
        return {
          x: box.x,
          y: box.y,
          width: box.width,
          height: box.height,
          right: box.right,
          bottom: box.bottom,
          name: el.querySelector("h3")?.textContent ?? "",
          status: el.querySelector('[data-testid="battlefield-status"]')?.textContent ?? "",
        };
      },
    );
    return {
      docHeight: scrolling.scrollHeight,
      docWidth: scrolling.scrollWidth,
      innerHeight: window.innerHeight,
      innerWidth: window.innerWidth,
      scrollableZones,
      outOfBounds,
      handScroll,
      battlefields,
    };
  }, TABLE);
}

test("boardMetrics still flags an element pushed off screen", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "measurement check runs once");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/practice?scenario=incinerate");
  await expect(page.locator(TABLE)).toBeVisible();
  await page.evaluate(() => {
    const header = document.querySelector<HTMLElement>('[data-testid="match-header"]');
    if (header !== null) {
      header.style.position = "fixed";
      header.style.left = "2000px";
      header.style.top = "20px";
    }
  });
  const metrics = await boardMetrics(page);
  expect(metrics.outOfBounds.length, "pushed element is reported out of bounds").toBeGreaterThan(0);
});

test("zero scroll and no scrollable board zone in every viewport and match state", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "all viewports run in one pass");
  test.setTimeout(180_000);
  const states: StateName[] = [
    "mulligan",
    "player",
    "bot",
    "chain",
    "showdown",
    "decision",
    "result",
  ];
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    for (const state of states) {
      const hasTable = await enterState(page, state);
      if (hasTable) await waitForBoard(page);
      await page.waitForTimeout(30);
      const metrics = await boardMetrics(page);
      const label = `${viewport.width}x${viewport.height} ${state}`;
      expect(metrics.docHeight, `${label}: vertical page scroll`).toBeLessThanOrEqual(
        metrics.innerHeight,
      );
      expect(metrics.docWidth, `${label}: horizontal page scroll`).toBeLessThanOrEqual(
        metrics.innerWidth,
      );
      expect(metrics.scrollableZones, `${label}: scrollable board zone`).toEqual([]);
      expect(metrics.outOfBounds, `${label}: visible board element outside the viewport`).toEqual(
        [],
      );
      if (metrics.handScroll !== null) {
        expect(
          metrics.handScroll.sw,
          `${label}: hand must overlap instead of scrolling`,
        ).toBeLessThanOrEqual(metrics.handScroll.cw + 1);
      }
      if (hasTable) {
        expect(metrics.battlefields, `${label}: two battlefields`).toHaveLength(2);
        const [first, second] = metrics.battlefields;
        expect(first!.width, `${label}: battlefield width`).toBeGreaterThan(70);
        expect(first!.height, `${label}: battlefield height`).toBeGreaterThan(30);
        expect(second!.x, `${label}: battlefields side by side`).toBeGreaterThanOrEqual(
          first!.x + first!.width - 1,
        );
        expect(Math.abs(second!.y - first!.y), `${label}: battlefields aligned`).toBeLessThan(4);
        expect(first!.name, `${label}: battlefield name`).not.toBe("");
        expect(first!.status, `${label}: battlefield status`).not.toBe("");
      }
    }
  }
});

test("new decision panels and a restricted Rune Pool fit desktop and phone viewports", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewport pass");
  test.setTimeout(120_000);
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
    { width: 360, height: 740 },
    { width: 844, height: 390 },
  ]) {
    await page.setViewportSize(viewport);
    for (const scenario of [
      "decision-top-or-bottom",
      "decision-choose-option",
      "decision-choose-player",
      "restricted-pool",
    ]) {
      await page.goto(`/practice?scenario=${scenario}`);
      await expect(page.locator(TABLE)).toBeVisible();
      await waitForBoard(page);
      if (scenario !== "restricted-pool") {
        await expect(page.getByTestId("decision")).toHaveAttribute("role", "dialog");
      }
      const metrics = await boardMetrics(page);
      const label = `${viewport.width}x${viewport.height} ${scenario}`;
      expect(metrics.docHeight, `${label}: vertical page scroll`).toBeLessThanOrEqual(
        metrics.innerHeight,
      );
      expect(metrics.docWidth, `${label}: horizontal page scroll`).toBeLessThanOrEqual(
        metrics.innerWidth,
      );
      expect(metrics.scrollableZones, `${label}: scrollable board zone`).toEqual([]);
      expect(metrics.outOfBounds, `${label}: visible board element outside the viewport`).toEqual(
        [],
      );
      if (scenario === "restricted-pool") {
        const pool = page.getByRole("group", { name: "You: Rune Pool" });
        await expect(pool).toContainText("Spells only");
        await expect(pool).toContainText("Energy 2");
      } else {
        const sheet = page.getByTestId("decision");
        await expect(sheet).toBeVisible();
        const sheetBox = (await sheet.boundingBox())!;
        await expectDecisionCentred(page, label);
        expect(sheetBox.height, `${label}: fits the viewport`).toBeLessThanOrEqual(
          viewport.height - 8,
        );
      }
    }
  }
});

test("mobile portrait: the hand sits above the rail, the battlefield art is a landscape card and targets are 44px", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone layout");
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 360, height: 740 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto("/practice?scenario=incinerate");
    await expect(page.locator(TABLE)).toBeVisible();
    await waitForBoard(page);
    const fieldUnit = page
      .locator('[data-area="battlefield"] [class*="bfUnits"] [role="img"]')
      .first();
    const unitBox = (await fieldUnit.boundingBox())!;
    expect(unitBox.width).toBeGreaterThanOrEqual(15);
    const zoneBox = (await page.locator('[data-area="battlefield"]').first().boundingBox())!;
    expect(unitBox.x).toBeGreaterThanOrEqual(zoneBox.x - 1);
    expect(unitBox.x + unitBox.width).toBeLessThanOrEqual(zoneBox.x + zoneBox.width + 1);
    expect(unitBox.y).toBeGreaterThanOrEqual(zoneBox.y - 1);
    expect(unitBox.y + unitBox.height).toBeLessThanOrEqual(zoneBox.y + zoneBox.height + 1);
    // The battlefield art is a landscape card centered in the zone, not a background.
    const art = page.locator('[data-area="battlefield"] [class*="bfArtWrap"]').first();
    expect(await art.evaluate((el) => getComputedStyle(el).position)).not.toBe("absolute");
    const artBox = (await art.boundingBox())!;
    const bfBox = (await page.locator('[data-area="battlefield"]').first().boundingBox())!;
    expect(artBox.width).toBeLessThanOrEqual(bfBox.width * 0.6);
    expect(artBox.height).toBeLessThanOrEqual(bfBox.height * 0.6);
    expect(artBox.width).toBeGreaterThan(artBox.height);
    const hand = page.locator('[data-area="hand"]');
    const handBox = (await hand.boundingBox())!;
    const rail = page.getByTestId("board-rail");
    const railBox = (await rail.boundingBox())!;
    expect(handBox.y + handBox.height).toBeLessThanOrEqual(railBox.y + 1);
    expect(handBox.y).toBeGreaterThan(viewport.height * 0.6);
    // #1073: the hand is a fixed dock above the rail, with its height reserved in the field.
    expect(await hand.evaluate((el) => getComputedStyle(el).position)).toBe("fixed");
    expect(await rail.evaluate((el) => getComputedStyle(el).display)).toBe("flex");

    const action = page.getByTestId("chain-action");
    const actionBox = (await action.boundingBox())!;
    expect(actionBox.y + actionBox.height).toBeLessThanOrEqual(viewport.height + 1);
    expect(actionBox.height).toBeGreaterThanOrEqual(44);

    const targets = page.locator(
      `${TABLE} button:not([disabled]), ${TABLE} a[href], ${TABLE} summary`,
    );
    const count = await targets.count();
    for (let i = 0; i < count; i++) {
      const target = targets.nth(i);
      if (!(await target.isVisible())) continue;
      if (await target.evaluate((el) => Boolean(el.closest('[aria-hidden="true"]')))) continue;
      const box = (await target.boundingBox())!;
      const name = (await target.getAttribute("aria-label")) ?? (await target.textContent()) ?? "";
      // The phone rails (#504) are 40px tall pills and 44x40 icons.
      const min = (await target.evaluate((el) =>
        Boolean(el.closest('[data-testid="board-rail"], [data-testid="board-icons"], header')),
      ))
        ? 40
        : 43.5;
      expect(box.height, `${viewport.width}x${viewport.height} ${name}`).toBeGreaterThanOrEqual(
        min - 0.5,
      );
      expect(box.width, `${viewport.width}x${viewport.height} ${name}`).toBeGreaterThanOrEqual(
        min - 0.5,
      );
    }
  }
});

test("RiftAtlas grammar: rule 3 card sizes, rule 6 battlefields, mirrored sides and tracks", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "all reference viewports in one pass");
  test.setTimeout(120_000);
  const reference = [
    { width: 1440, height: 900, card: 82.75, bf: [451, 291] },
    // #642: the 1440 board scaled down whole (sizes below are in board px); the wider
    // aspect gives the battlefields more width, never less.
    { width: 1280, height: 720, card: 82.75, bf: [451, 291] },
    // 183x155 and 168x127 before #581; the battlefields now take the old action row's spare height.
    { width: 390, height: 844, card: 43, bf: [183, 214] },
    { width: 360, height: 740, card: 37.6, bf: [168, 164] },
    // 289x83 on RiftAtlas; here the battlefields take the height the bands leave (#580).
    { width: 844, height: 390, card: 40.9, bf: [289, 158] },
  ] as const;
  for (const ref of reference) {
    await page.setViewportSize({ width: ref.width, height: ref.height });
    await page.goto("/practice?scenario=incinerate");
    await expect(page.locator(TABLE)).toBeVisible();
    // #717: measure the scaled board, not the transparent unscaled first frame.
    await waitForBoard(page);
    const m = await page.evaluate((TABLE) => {
      const root = document.querySelector(TABLE) as HTMLElement;
      const table = root.querySelector<HTMLElement>('[data-testid="table"]')!;
      const card = parseFloat(getComputedStyle(table).getPropertyValue("--card-width"));
      // #642: the desktop board is scaled as a canvas; measure zones in board px.
      const scale = table.getBoundingClientRect().width / table.offsetWidth;
      const zones = [...root.querySelectorAll<HTMLElement>('[data-area="battlefield"]')].map(
        (el) => {
          const box = el.getBoundingClientRect();
          return { width: box.width / scale, height: box.height / scale };
        },
      );
      const opponent = root.querySelector<HTMLElement>('[data-area="opponent"]')!;
      const opponentCard = opponent.querySelector<HTMLElement>(
        '[aria-label="Opponent\'s Legend"] [role="img"]',
      )!;
      const opponentLabel = opponent.querySelector<HTMLElement>("h3")!;
      const tracks = ["you", "opponent"].map((side) => {
        const el = root.querySelector<HTMLElement>(`[data-testid="score-track-${side}"]`);
        return el === null ? null : el.getBoundingClientRect().toJSON();
      });
      const header = root.querySelector<HTMLElement>('[data-testid="match-header"]');
      return {
        card,
        zones,
        opponentCardTransform: getComputedStyle(opponentCard).transform,
        opponentLabelTransform: getComputedStyle(opponentLabel).transform,
        tracks,
        tracksInHeader: header?.querySelector('[data-testid^="score-track-"]') !== null,
      };
    }, TABLE);
    const label = `${ref.width}x${ref.height}`;
    expect(Math.abs(m.card - ref.card) / ref.card, `${label} card width`).toBeLessThanOrEqual(0.1);
    expect(m.zones, `${label}: two battlefields`).toHaveLength(2);
    for (const zone of m.zones) {
      if (ref.width === 1280)
        expect(zone.width, `${label} bf width`).toBeGreaterThan(ref.bf[0] * 0.9);
      else
        expect(
          Math.abs(zone.width - ref.bf[0]) / ref.bf[0],
          `${label} bf width`,
        ).toBeLessThanOrEqual(0.1);
      expect(
        Math.abs(zone.height - ref.bf[1]) / ref.bf[1],
        `${label} bf height`,
      ).toBeLessThanOrEqual(0.1);
    }
    // Mirrored zones, upright cards (#630): the opponent's cards read like your own.
    expect(m.opponentCardTransform, `${label}: opponent card upright`).toBe("none");
    expect(m.opponentLabelTransform, `${label}: opponent label upright`).toBe("none");
    // Score tracks are on the board, never in the header.
    expect(m.tracksInHeader).toBe(false);
    expect(m.tracks.filter(Boolean)).toHaveLength(2);
  }
});

test("landscape phone: its own layout keeps a full-width board, compact actions bar and legible hand fan", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewport pass");
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/practice?scenario=incinerate");
  await expect(page.locator(TABLE)).toBeVisible();
  await waitForBoard(page);
  const hand = (await page.locator('[data-area="hand"]').boundingBox())!;
  expect(hand.x).toBeGreaterThanOrEqual(0);
  expect(hand.x + hand.width).toBeLessThanOrEqual(845);
  expect(hand.y + hand.height).toBeLessThanOrEqual(391);
  // No chain, no floating chain card (#474).
  await expect(page.getByRole("region", { name: "Chain", exact: true })).toBeHidden();
  const rail = (await page.getByTestId("board-rail").boundingBox())!;
  expect(rail.x + rail.width).toBeCloseTo(844, 0);
  expect(rail.width).toBeCloseTo(44, 0);
  expect(rail.height).toBeGreaterThan(300);
  await expect(page.locator('[aria-label="Selected card"]')).toBeHidden();
  await expect(page.locator('[aria-label="Recent activity"]')).toBeHidden();
  const battlefields = await page.locator('[data-area="battlefield"]').all();
  expect(battlefields).toHaveLength(2);
  for (const battlefield of battlefields) {
    const box = (await battlefield.boundingBox())!;
    expect(box.width).toBeGreaterThan(200);
  }
  // Landscape hand keeps art (which carries the name) in a compact fan (#473 review P2-4).
  const handCards = page.locator('[data-area="hand"] [role="img"]');
  expect(await handCards.count()).toBeGreaterThan(1);
  for (const index of [0, 1]) {
    const card = handCards.nth(index);
    await expect(card.getByTestId("card-art-frame")).toBeVisible();
    // The printed art carries the name; the card keeps it as its accessible name.
    await expect(card).toHaveAttribute("aria-label", /\S/);
  }
  const firstBox = (await handCards.nth(0).boundingBox())!;
  const secondBox = (await handCards.nth(1).boundingBox())!;
  expect(secondBox.x).toBeGreaterThan(firstBox.x);
  // The PLAY badge never collides with the cost.
  for (const index of [0, 1]) {
    const card = handCards.nth(index);
    const host = card.locator("xpath=../..");
    await card.hover();
    const badge = host.getByTestId("play-badge");
    const cost = card.locator('[class*="cardTop"] [class*="cost"]');
    await expect(badge).toBeVisible();
    const a = (await badge.boundingBox())!;
    const b = (await cost.boundingBox())!;
    const overlap =
      a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
    expect(overlap, `card ${index}: PLAY badge overlaps cost`).toBe(false);
  }
  // Legend and Champion in landscape show art only; the name lives in the preview.
  await expect(page.locator('[aria-label="Your Legend"] [class*="cardName"]').first()).toBeHidden();
  await expect(
    page.locator('[aria-label="Your Champion Zone"] [class*="cardName"]').first(),
  ).toBeHidden();
  // With a chain, the floating card stays compact: its name and state, then
  // its Pass/Resolve button on a row of its own (#537).
  await page.goto("/practice?scenario=chain-stack");
  const chainCard = page.getByRole("region", { name: "Chain", exact: true });
  await expect(chainCard).toBeVisible();
  const chainBox = (await chainCard.boundingBox())!;
  expect(chainBox.height).toBeLessThanOrEqual(116);
  expect(chainBox.width).toBeLessThanOrEqual(210);
});

test("runes show the real rune card art, ready/exhausted state and the Rune Deck art", async ({
  page,
}) => {
  await page.goto("/practice?scenario=incinerate");
  await expect(page.locator(TABLE)).toBeVisible();
  const runes = page.getByRole("region", { name: /: Runes$/ }).last();
  const art = runes.locator('[data-testid="card-art-frame"]');
  await expect(art.first()).toBeVisible();
  expect(await art.count()).toBeGreaterThanOrEqual(2);
  const deck = runes.getByRole("img", { name: /: Rune Deck, \d+ cards?/ });
  await expect(deck).toBeVisible();
  await expect(deck.getByTestId("card-art-frame")).toBeVisible();
  await expect(runes).toContainText(/ready · \d+ exhausted/);
  await expect(runes.getByRole("group", { name: /: Rune Pool$/ })).toContainText("Energy");
  await expect(runes.getByRole("group", { name: /: Rune Pool$/ })).toContainText("Power");

  // A covered rune shows a strip at its left edge (#539): tap there, as a player would.
  const ready = runes.getByRole("button", { name: /^Exhaust .*ready$/ }).first();
  await ready.click({ position: { x: 4, y: 12 } });
  const exhausted = runes.getByRole("img", { name: /Rune, exhausted$/ }).first();
  await expect(exhausted).toBeVisible();
  expect(await exhausted.evaluate((el) => getComputedStyle(el).transform)).not.toBe("none");
});

test("battlefields show name, controller, status and landscape art, and open the large preview", async ({
  page,
}, testInfo) => {
  await page.goto("/practice?scenario=incinerate");
  await expect(page.locator(TABLE)).toBeVisible();
  for (const name of ["Windswept Hillock", "Trifarian War Camp"]) {
    const region = page.getByRole("region", { name: `Battlefield ${name}` });
    await expect(region.getByRole("heading", { name })).toBeVisible();
    await expect(region.getByTestId("battlefield-status")).toBeVisible();
    const preview = region.getByRole("button", { name: `Preview ${name}` });
    const art = preview.getByTestId("card-art-frame");
    await expect(art).toBeVisible();
    const box = (await art.boundingBox())!;
    if (testInfo.project.name === "desktop") expect(box.width).toBeGreaterThan(box.height);
    else expect(box.width).toBeGreaterThan(60);
    // #981: click or tap opens the large dialog with the battlefield's text.
    if (testInfo.project.name === "desktop") await preview.click();
    else await preview.tap();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByTestId("card-preview")).toContainText(name);
    await expect(page.getByTestId("card-preview").getByTestId("card-text")).toBeVisible();
    await page.getByRole("button", { name: "Close preview" }).click();
    await expect(page.getByTestId("card-preview")).toHaveCount(0);
  }
});

test("desktop rail shows the selected card preview and the turn log", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop rail");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/practice?scenario=incinerate");
  await expect(page.locator(TABLE)).toBeVisible();
  // #503: the turn log is always in the panel, under its controls.
  const activity = page.getByRole("region", { name: "Turn log" });
  await expect(activity).toBeVisible();
  await expect(activity).toContainText("drew");
  await page.getByRole("button", { name: /^Select Incinerate/ }).click();
  const selected = page.getByRole("region", { name: "Selected card" });
  await expect(selected).toBeVisible();
  await expect(selected).toContainText("Incinerate");
  await expect(selected.getByTestId("card-art-frame")).toBeVisible();
  const panel = (await page.locator('[data-area="panel"]').boundingBox())!;
  const box = (await selected.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(panel.y + panel.height + 1);
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(selected).toBeHidden();
});
