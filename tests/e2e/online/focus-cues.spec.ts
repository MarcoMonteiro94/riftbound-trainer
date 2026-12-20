/**
 * E2E #988: Opção B — Spotlight (visual + cues Rift Motif + settings).
 * Dois humanos (Ana × Bia, seed 7, decks fixos) jogam pela UI real com um
 * espectador: o chip do header, o halo/tarefa das placas, a luz do lado ativo,
 * o beacon da ação primária e o bloco Focus refletem cada estado; os cues são
 * observados por `data-last-cue`/CustomEvent (sem depender de áudio); o
 * diálogo de som abre em 44px, alterna, persiste após reload e silencia;
 * prefers-reduced-motion desliga animação mantendo o estado; espectador vê
 * foco neutro sem controles; sem scroll/cobertura em 1440x900, 390x844 e
 * 844x390.
 */

import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import {
  newAuthedContext,
  startOnlineFixture,
  type OnlineFixture,
  openPrivateRoom,
  selectLobbyDeck,
} from "./fixture";

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture({
    env: { ONLINE_ACTION_TIMEOUT_MS: "600000", ONLINE_DISCONNECT_GRACE_MS: "30000" },
  });
});

test.afterAll(async () => {
  await fixture.stop();
});

test.use({
  video: "on",
  trace: "on",
  screenshot: "on",
});

const SEED = 7;

const visible = (locator: Locator) => locator.isVisible().catch(() => false);

async function installCueRecorder(page: Page): Promise<void> {
  await page.evaluate(() => {
    const holder = window as unknown as { __rbCueEvents?: { cue: string; test?: boolean }[] };
    holder.__rbCueEvents = [];
    window.addEventListener("riftbound:cue", (event) => {
      const detail = (event as CustomEvent<{ cue: string; test?: boolean }>).detail;
      holder.__rbCueEvents!.push(detail);
    });
  });
}

async function cueEvents(page: Page): Promise<readonly string[]> {
  return page.evaluate(() => {
    const holder = window as unknown as { __rbCueEvents?: { cue: string }[] };
    return (holder.__rbCueEvents ?? []).map((event) => event.cue);
  });
}

async function lastCue(page: Page): Promise<string | null> {
  return page
    .getByTestId("match-table")
    .getAttribute("data-last-cue")
    .catch(() => null);
}

async function expectLastCue(page: Page, cue: string): Promise<void> {
  await expect
    .poll(() => lastCue(page), { message: `waiting for cue ${cue}`, timeout: 5_000 })
    .toBe(cue);
}

/** Plays the whole interactive setup over the real table, both humans. */
async function passInteractiveSetup(pageA: Page, pageB: Page): Promise<void> {
  for (let step = 0; step < 80; step += 1) {
    const inPlay = (page: Page) => visible(page.locator("header").getByText(/^Turn \d/));
    if ((await inPlay(pageA)) && (await inPlay(pageB))) return;
    for (const page of [pageA, pageB]) {
      const pick = page.getByTestId("battlefield-pick");
      if (await visible(pick)) {
        await pick.locator("[data-battlefield-index]").first().click();
      }
      const toss = page.getByTestId("turn-order-pick");
      if (await visible(toss)) {
        await toss.getByRole("button", { name: "Go second" }).click();
      }
      const mulligan = page.getByTestId("mulligan");
      if (await visible(mulligan)) {
        await mulligan.getByRole("button", { name: "Keep hand" }).click();
      }
      const ready = page.getByTestId("ready-to-start");
      if (await visible(ready)) {
        const start = ready.getByRole("button", { name: "Start game" });
        if (await visible(start)) await start.click();
      }
    }
    await pageA.waitForTimeout(120);
  }
  throw new Error("Interactive setup did not finish");
}

const handCard = (page: Page, name: string) =>
  page
    .getByRole("list", { name: "Cards in your hand" })
    .getByRole("button", { name: new RegExp(`^Select ${name},`) })
    .first();

async function playCardFromHand(page: Page, name: string): Promise<void> {
  const card = handCard(page, name);
  await expect(card).toBeEnabled();
  await card.click();
  await page.waitForTimeout(200);
  const here = page.getByRole("button", { name: /^Play here:/ });
  for (let index = 0; index < (await here.count()); index += 1) {
    const button = here.nth(index);
    if ((await button.isVisible().catch(() => false)) && (await button.isEnabled())) {
      await button.click();
      await page.waitForTimeout(150);
      break;
    }
  }
  const confirm = page.getByRole("button", { name: "Confirm play" });
  if ((await confirm.isVisible().catch(() => false)) && (await confirm.isEnabled())) {
    await confirm.click();
    return;
  }
  const autoPay = page.getByRole("button", { name: `Auto pay for ${name}` });
  if (await visible(autoPay)) await autoPay.click();
}

async function expectNoPageScroll(page: Page, label: string): Promise<void> {
  const metrics = await page.evaluate(() => ({
    sw: document.documentElement.scrollWidth,
    sh: document.documentElement.scrollHeight,
    iw: window.innerWidth,
    ih: window.innerHeight,
  }));
  expect(metrics.sw, `${label}: horizontal scroll`).toBeLessThanOrEqual(metrics.iw);
  expect(metrics.sh, `${label}: vertical scroll`).toBeLessThanOrEqual(metrics.ih);
}

/** Chip/hero/header bar never cover cards, the primary action or header controls. */
async function expectNoCovering(page: Page, label: string, spectator: boolean): Promise<void> {
  const overlaps = await page.evaluate((isSpectator) => {
    const root = document.querySelector(
      isSpectator ? '[data-testid="online-watch"]' : '[data-testid="match-table"]',
    );
    if (root === null) return ["missing root"];
    const chip = root.querySelector('[data-testid="spotlight-chip"]');
    const hero = root.querySelector(
      isSpectator
        ? '[data-testid="spectator-focus-hero"]'
        : '[data-testid="online-priority-notice"]',
    );
    const surfaces: { readonly name: string; readonly rect: DOMRect }[] = [];
    for (const [name, element] of [
      ["chip", chip],
      ["hero", hero],
    ] as const) {
      if (element === null) continue;
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      if (
        rect.width > 0 &&
        rect.height > 0 &&
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        element.checkVisibility({ checkVisibilityCSS: true })
      ) {
        surfaces.push({ name, rect });
      }
    }
    const protectedSelectors = [
      '[data-area="hand"] button',
      '[data-area="hand"] [role="img"]',
      '[data-area="battlefields"] [data-testid="card"]',
      '[data-testid="chain-action"]',
      '[data-testid="decision"] button',
      '[data-testid="match-header"] button',
      '[data-testid="match-header"] a',
      '[data-testid="spectator-header"] button',
      '[data-testid="spectator-header"] a',
    ];
    const protectedEls = protectedSelectors.flatMap((selector) => [
      ...root.querySelectorAll<HTMLElement>(selector),
    ]);
    const problems: string[] = [];
    for (const surface of surfaces) {
      for (const element of protectedEls) {
        if (!element.checkVisibility({ checkVisibilityCSS: true })) continue;
        if (element.contains(chip) || element.contains(hero)) continue;
        const rect = element.getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1) continue;
        const overlapX =
          Math.min(surface.rect.right, rect.right) - Math.max(surface.rect.left, rect.left);
        const overlapY =
          Math.min(surface.rect.bottom, rect.bottom) - Math.max(surface.rect.top, rect.top);
        if (overlapX > 2 && overlapY > 2) {
          problems.push(
            `${surface.name} covers ${element.getAttribute("data-testid") ?? element.getAttribute("aria-label") ?? element.textContent?.trim().slice(0, 20)}`,
          );
        }
      }
    }
    return problems;
  }, spectator);
  expect(overlaps, `${label}: ${overlaps.join("; ")}`).toEqual([]);
}

async function expectLayout(
  page: Page,
  label: string,
  options: {
    readonly spectator?: boolean;
    readonly desktop: boolean;
    readonly status: string;
    readonly yours?: boolean;
  },
): Promise<void> {
  const spectator = options.spectator === true;
  await expectNoPageScroll(page, label);
  const chip = page.getByTestId("spotlight-chip");
  await expect(chip, `${label}: chip visible`).toBeVisible();
  await expect(chip, `${label}: chip status`).toHaveAttribute("data-status", options.status);
  if (options.yours !== undefined) {
    await expect(chip).toHaveAttribute("data-you", options.yours ? "true" : "false");
  }
  const box = await chip.boundingBox();
  expect(box, `${label}: chip bbox`).not.toBeNull();
  const viewport = page.viewportSize()!;
  expect(box!.x, `${label}: chip left`).toBeGreaterThanOrEqual(-1);
  expect(box!.y, `${label}: chip top`).toBeGreaterThanOrEqual(-1);
  expect(box!.x + box!.width, `${label}: chip right`).toBeLessThanOrEqual(viewport.width + 1);
  expect(box!.y + box!.height, `${label}: chip bottom`).toBeLessThanOrEqual(viewport.height + 1);
  // Chip text is never clipped.
  const clipped = await chip.evaluate((element) =>
    [...element.querySelectorAll("span")]
      .filter((node) => node.children.length === 0 && (node.textContent ?? "").trim() !== "")
      .filter((node) => {
        const style = getComputedStyle(node);
        if (style.display === "none" || style.visibility === "hidden") return false;
        return node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 1;
      })
      .map((node) => (node.textContent ?? "").trim()),
  );
  expect(clipped, `${label}: clipped chip text`).toEqual([]);

  const heroTestId = spectator ? "spectator-focus-hero" : "online-priority-notice";
  if (options.desktop) {
    const hero = page.getByTestId(heroTestId);
    await expect(hero, `${label}: focus hero visible on desktop`).toBeVisible();
    await expect(hero).toContainText("Focus");
    const heroBox = await hero.boundingBox();
    expect(heroBox, `${label}: hero bbox`).not.toBeNull();
    expect(heroBox!.x + heroBox!.width, `${label}: hero right`).toBeLessThanOrEqual(
      viewport.width + 1,
    );
    expect(heroBox!.y + heroBox!.height, `${label}: hero bottom`).toBeLessThanOrEqual(
      viewport.height + 1,
    );
  } else {
    await expect(page.getByTestId(heroTestId), `${label}: hero hidden on phone`).toBeHidden();
  }

  if (spectator) {
    await expect(page.getByTestId("cue-settings-toggle")).toHaveCount(0);
    await expect(page.getByTestId("chain-action")).toHaveCount(0);
    await expect(page.getByTestId("match-header")).toHaveCount(0);
  } else {
    const sound = page.getByTestId("cue-settings-toggle");
    await expect(sound, `${label}: sound button`).toHaveCount(1);
    await expect(sound).toBeVisible();
    const soundBox = await sound.boundingBox();
    expect(soundBox!.width, `${label}: sound target width`).toBeGreaterThanOrEqual(44);
    expect(soundBox!.height, `${label}: sound target height`).toBeGreaterThanOrEqual(44);
    await expect(page.locator('[data-testid="focus-status"]')).toHaveAttribute(
      "aria-live",
      "polite",
    );
  }
  await expectNoCovering(page, label, spectator);
}

async function expectSpectatorNeutral(page: Page, label: string): Promise<void> {
  const text = (await page.getByTestId("online-watch").textContent()) ?? "";
  expect(text, `${label}: spectator copy neutral`).not.toMatch(/\bYou\b|\bYour\b|\bOpponent\b/);
}

test("Spotlight chips, beacons, Focus block, cues and sound settings work through a full online match", async ({
  browser,
}, testInfo) => {
  test.setTimeout(300_000);
  const contextA: BrowserContext = await newAuthedContext(browser, {
    viewport: { width: 1440, height: 900 },
  });
  const contextB: BrowserContext = await newAuthedContext(browser, {
    viewport: { width: 1440, height: 900 },
  });
  const contextC: BrowserContext = await newAuthedContext(browser, {
    viewport: { width: 1440, height: 900 },
  });
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  const pageC = await contextC.newPage();
  try {
    // A creates a fixed-seed room; B joins by code with a name; C watches.
    await pageA.goto(`/online?seed=${SEED}`);
    await openPrivateRoom(pageA);
    await pageA.getByTestId("online-create-name").fill("Ana");
    await pageA.getByTestId("online-create").click();
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();

    await pageB.goto("/online");
    await openPrivateRoom(pageB);
    await pageB.getByTestId("online-join-name").fill("Bia");
    await pageB.getByTestId("online-join-code").fill(code);
    await pageB.getByTestId("online-join").click();
    await expect(pageB).toHaveURL(new RegExp(`/online/room/${code}$`));

    await pageC.goto(`/online/watch/${code}`);
    await expect(pageC.getByTestId("online-watch-lobby")).toBeVisible();

    await selectLobbyDeck(pageA, "starter:annie");
    await selectLobbyDeck(pageB, "starter:garen");
    await pageA.getByTestId("online-ready").click();
    await pageB.getByTestId("online-ready").click();
    await expect(pageA.getByTestId("match-table")).toBeVisible();
    await expect(pageB.getByTestId("match-table")).toBeVisible();
    await expect(pageC.getByTestId("spectator-table")).toBeVisible();
    await passInteractiveSetup(pageA, pageB);

    await pageA.waitForTimeout(450);
    await installCueRecorder(pageA);
    await installCueRecorder(pageB);
    await installCueRecorder(pageC);
    await pageA.waitForTimeout(250);
    // Baseline silent on mount/reconnect.
    expect(await cueEvents(pageA)).toEqual([]);
    expect(await cueEvents(pageB)).toEqual([]);
    expect(await cueEvents(pageC)).toEqual([]);
    expect(await lastCue(pageA)).toBe("");
    expect(await lastCue(pageB)).toBe("");

    // ---- Initial "Your turn" state (desktop) ----
    const chipA = pageA.getByTestId("spotlight-chip");
    await expect(chipA).toHaveAttribute("data-status", "turn");
    await expect(chipA).toHaveAttribute("data-you", "true");
    await expect(chipA).toContainText("Your turn");
    await expect(chipA).toContainText("Turn 1 · Your turn");
    const heroA = pageA.getByTestId("online-priority-notice");
    await expect(heroA).toBeVisible();
    await expect(heroA).toContainText("Focus");
    await expect(pageA.getByTestId("online-priority-title")).toHaveText("Your Turn");
    await expect(pageA.getByTestId("online-priority-detail")).toHaveText("It's your turn.");
    await expect(pageA.getByTestId("online-priority-hint")).toHaveText("Play a card or End Turn.");
    await expect(pageA.getByTestId("focus-status")).toHaveAttribute("aria-live", "polite");
    await expect(pageA.getByTestId("focus-status")).toContainText("Your Turn");
    await expect(pageA.getByTestId("player-plate-you")).toHaveAttribute("data-active", "true");
    await expect(pageA.getByTestId("player-plate-you")).toHaveAttribute("data-task", "Your turn");
    await expect(pageA.getByTestId("player-plate-opponent")).toHaveAttribute(
      "data-active",
      "false",
    );
    await expect(pageA.getByTestId("player-plate-opponent")).toHaveAttribute(
      "data-task",
      "Waiting",
    );
    await expect(pageA.locator('[data-area="you"]')).toHaveAttribute("data-active", "true");
    await expect(pageA.locator('[data-area="opponent"]')).toHaveAttribute("data-active", "false");
    await expect(pageA.getByTestId("chain-action")).toHaveAttribute("data-cued", "true");
    // Active plate halo and side light are rendered, not just data attributes.
    const halo = await pageA
      .getByTestId("player-plate-you")
      .evaluate((element) => getComputedStyle(element).boxShadow);
    expect(halo).not.toBe("none");
    const activePlateAnimation = await pageA
      .getByTestId("player-plate-you")
      .evaluate((element) => getComputedStyle(element).animationName);
    expect(activePlateAnimation).not.toBe("none");

    const chipB = pageB.getByTestId("spotlight-chip");
    await expect(chipB).toHaveAttribute("data-status", "turn");
    await expect(chipB).toHaveAttribute("data-you", "false");
    await expect(chipB).toContainText("Waiting for Ana");
    await expect(pageB.getByTestId("online-priority-title")).toHaveText("Waiting for Ana");
    await expect(pageB.getByTestId("player-plate-opponent")).toHaveAttribute("data-active", "true");
    await expect(pageB.getByTestId("player-plate-opponent")).toHaveAttribute(
      "data-task",
      "Taking the turn",
    );
    await expect(pageB.locator('[data-area="opponent"]')).toHaveAttribute("data-active", "true");
    await expect(pageB.getByTestId("chain-action")).not.toHaveAttribute("data-cued", "true");
    const chipC = pageC.getByTestId("spotlight-chip");
    await expect(chipC).toBeVisible();
    await expect(chipC).toContainText("Player 1's turn");
    await expect(pageC.getByTestId("spectator-focus")).toBeVisible();
    await expect(pageC.getByTestId("spectator-focus-hero")).toContainText("Player 1's turn");
    await expect(pageC.getByTestId("cue-settings-toggle")).toHaveCount(0);
    await expect(pageC.getByTestId("chain-action")).toHaveCount(0);
    await expectSpectatorNeutral(pageC, "turn");
    await expectLayout(pageA, "desktop turn p1", {
      desktop: true,
      status: "turn",
      yours: true,
    });
    await expectLayout(pageB, "desktop turn p2", {
      desktop: true,
      status: "turn",
      yours: false,
    });
    await expectLayout(pageC, "desktop turn spectator", {
      desktop: true,
      spectator: true,
      status: "turn",
      yours: false,
    });
    await shot(pageA, "spotlight-desktop-turn-p1");
    await shot(pageB, "spotlight-desktop-turn-p2");
    await shot(pageC, "spotlight-desktop-turn-spectator");

    // ---- prefers-reduced-motion: animation off, state still legible ----
    await pageA.emulateMedia({ reducedMotion: "reduce" });
    await pageA.waitForTimeout(80);
    const reduced = await pageA.evaluate(() => {
      const plate = document.querySelector<HTMLElement>('[data-testid="player-plate-you"]')!;
      const action = document.querySelector<HTMLElement>('[data-testid="chain-action"]')!;
      const chip = document.querySelector<HTMLElement>('[data-testid="spotlight-chip"]')!;
      return {
        plateAnim: getComputedStyle(plate).animationName,
        plateTransition: getComputedStyle(plate).transitionDuration,
        actionAnim: getComputedStyle(action).animationName,
        actionTransition: getComputedStyle(action).transitionDuration,
        chipStatus: chip.getAttribute("data-status"),
        chipText: chip.textContent ?? "",
        plateTask: plate.getAttribute("data-task"),
      };
    });
    expect(reduced.plateAnim).toBe("none");
    expect(reduced.plateTransition).toBe("0s");
    expect(reduced.actionAnim).toBe("none");
    expect(reduced.actionTransition).toBe("0s");
    expect(reduced.chipStatus).toBe("turn");
    expect(reduced.chipText).toContain("Your turn");
    expect(reduced.plateTask).toBe("Your turn");
    await pageA.emulateMedia({ reducedMotion: null });
    await pageA.waitForTimeout(80);

    // ---- Sound settings on B: toggle, volume, haptics, Test, Escape, reload ----
    await pageB.getByTestId("cue-settings-toggle").click();
    const dialogB = pageB.getByTestId("cue-settings-dialog");
    await expect(dialogB).toBeVisible();
    await expect(pageB.getByTestId("cue-settings-toggle")).toHaveAttribute("aria-expanded", "true");
    const toggleB = pageB.getByTestId("cue-toggle");
    await expect(toggleB).toHaveAttribute("aria-checked", "true");
    await toggleB.click();
    await expect(toggleB).toHaveAttribute("aria-checked", "false");
    expect(await pageB.evaluate(() => localStorage.getItem("riftbound.cues.enabled"))).toBe(
      "false",
    );
    const volumeB = pageB.getByTestId("cue-volume");
    await volumeB.evaluate((element) => {
      const input = element as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, "70");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await expect(pageB.getByTestId("cue-volume-output")).toHaveText("70%");
    expect(await pageB.evaluate(() => localStorage.getItem("riftbound.cues.volume"))).toBe("0.7");
    const hapticsB = pageB.getByTestId("cue-haptics");
    await expect(hapticsB).toHaveAttribute("aria-checked", "false");
    await hapticsB.click();
    await expect(hapticsB).toHaveAttribute("aria-checked", "true");
    expect(await pageB.evaluate(() => localStorage.getItem("riftbound.cues.haptics"))).toBe("true");
    // Every dialog target is at least 44px.
    for (const id of ["cue-settings-close", "cue-toggle", "cue-volume", "cue-haptics"]) {
      const box = await pageB.getByTestId(id).boundingBox();
      expect(box, `${id}: box`).not.toBeNull();
      expect(box!.height, `${id}: height`).toBeGreaterThanOrEqual(44);
    }
    await pageB.getByRole("button", { name: "Test Your Decision" }).click();
    await expect(pageB.getByTestId("cue-last")).toContainText("Your Decision");
    expect(await cueEvents(pageB)).toContain("your-decision");
    await pageB.keyboard.press("Escape");
    await expect(dialogB).toHaveCount(0);
    await expect(pageB.getByTestId("cue-settings-toggle")).toBeFocused();
    await expect(pageB.getByTestId("cue-settings-toggle")).toHaveAttribute(
      "aria-expanded",
      "false",
    );

    // Reload keeps the preferences (and the reconnect baseline stays silent).
    await pageB.reload();
    await expect(pageB.getByTestId("match-table")).toBeVisible();
    await pageB.waitForTimeout(400);
    await installCueRecorder(pageB);
    await expect(pageB.getByTestId("spotlight-chip")).toContainText("Waiting for Ana");
    expect(await pageB.evaluate(() => localStorage.getItem("riftbound.cues.enabled"))).toBe(
      "false",
    );
    await pageB.getByTestId("cue-settings-toggle").click();
    await expect(pageB.getByTestId("cue-toggle")).toHaveAttribute("aria-checked", "false");
    await expect(pageB.getByTestId("cue-volume")).toHaveValue("70");
    await expect(pageB.getByTestId("cue-haptics")).toHaveAttribute("aria-checked", "true");
    await pageB.getByTestId("cue-settings-close").click();
    await expect(pageB.getByTestId("cue-settings-toggle")).toBeFocused();

    // Muted: an opponent play announces no cue and no sound/event fires.
    await playCardFromHand(pageA, "Traveling Merchant");
    await pageA.waitForTimeout(450);
    expect(await cueEvents(pageB)).toEqual([]);
    expect(await lastCue(pageB)).toBe("");
    expect(await cueEvents(pageA)).toEqual([]);
    await expect(pageA.getByTestId("spotlight-chip")).toContainText("Your turn");

    // Turn the sound back on (unlock in the same gesture; status becomes ready).
    await pageB.getByTestId("cue-settings-toggle").click();
    await pageB.getByTestId("cue-toggle").click();
    await expect(pageB.getByTestId("cue-toggle")).toHaveAttribute("aria-checked", "true");
    await expect(pageB.getByTestId("audio-status")).toHaveText(
      "Audio ready. Cues play on focus changes.",
    );
    await pageB.keyboard.press("Escape");

    // ---- Decision for A: your-decision once; B sees the waiting state ----
    await pageA.getByRole("button", { name: /^End Turn/ }).click();
    await expectLastCue(pageA, "your-decision");
    await pageA.waitForTimeout(320);
    expect((await cueEvents(pageA)).filter((cue) => cue === "your-decision")).toHaveLength(1);
    await expect(pageA.getByTestId("spotlight-chip")).toHaveAttribute("data-status", "decision");
    await expect(pageA.getByTestId("spotlight-chip")).toHaveAttribute("data-you", "true");
    await expect(pageA.getByTestId("spotlight-chip")).toContainText("Your Decision");
    await expect(pageA.getByTestId("online-priority-title")).toHaveText("Your Decision");
    await expect(pageA.getByTestId("online-priority-hint")).toHaveText(
      "Answer the decision to continue.",
    );
    await expect(pageA.getByTestId("player-plate-you")).toHaveAttribute(
      "data-task",
      "Your Decision",
    );
    await expect(pageA.getByTestId("player-plate-you")).toHaveAttribute("data-active", "true");
    const confirmA = pageA
      .getByTestId("decision")
      .getByRole("button", { name: "Confirm", exact: true });
    await expect(confirmA).toHaveAttribute("data-cued", "true");
    await expect(pageB.getByTestId("spotlight-chip")).toHaveAttribute("data-status", "decision");
    await expect(pageB.getByTestId("spotlight-chip")).toContainText("Waiting for Ana");
    await expect(pageB.getByTestId("online-priority-title")).toHaveText("Waiting for Ana");
    await expect(pageB.getByTestId("online-priority-detail")).toHaveText(
      "Ana has a decision to make.",
    );
    await expect(pageB.getByTestId("player-plate-opponent")).toHaveAttribute(
      "data-task",
      "Decision",
    );
    await expect(pageB.getByTestId("player-plate-opponent")).toHaveAttribute("data-active", "true");
    await expect(pageB.locator('[data-area="opponent"]')).toHaveAttribute("data-active", "true");
    await expect(pageC.getByTestId("spotlight-chip")).toContainText("Player 1 decides");
    await expect(pageC.getByTestId("spectator-focus-hero")).toContainText("Player 1 decides");
    await expectSpectatorNeutral(pageC, "decision");
    await shot(pageA, "spotlight-desktop-decision");

    // A readies one rune and confirms: the trigger is on the chain with Priority.
    await pageA.getByRole("button", { name: "More: Fury Rune" }).click();
    await expect(pageA.getByTestId("decision").getByTestId("objects-counter")).toHaveText(
      "1 of up to 2 chosen",
    );
    await confirmA.click();
    await expectLastCue(pageA, "your-priority");
    await expect(pageA.getByTestId("spotlight-chip")).toHaveAttribute("data-status", "priority");
    await expect(pageA.getByTestId("spotlight-chip")).toContainText("Your Priority");
    await expect(pageA.getByTestId("spotlight-chip")).toContainText("Turn 1 · Chain 1");
    await expect(pageA.getByTestId("online-priority-title")).toHaveText("You have Priority");
    await expect(pageA.getByTestId("player-plate-you")).toHaveAttribute(
      "data-task",
      "Your Priority",
    );
    await expect(pageA.getByTestId("chain-action")).toHaveText("Resolve");
    await expect(pageA.getByTestId("chain-action")).toHaveAttribute("data-cued", "true");
    await expect(pageB.getByTestId("spotlight-chip")).toContainText("Waiting for Ana");
    await expect(pageB.getByTestId("spotlight-chip")).toContainText("Turn 1 · Chain 1");
    await expect(pageB.getByTestId("online-priority-detail")).toHaveText(
      "Ana has Priority on the Chain.",
    );
    await expect(pageB.getByTestId("player-plate-opponent")).toHaveAttribute(
      "data-task",
      "Priority",
    );
    await expect(pageC.getByTestId("spotlight-chip")).toContainText("Player 1's Priority");

    // A resolves: B receives Priority and its own cue; A waits.
    await pageA.getByTestId("chain-action").click();
    await expectLastCue(pageB, "your-priority");
    await expect(pageB.getByTestId("spotlight-chip")).toHaveAttribute("data-you", "true");
    await expect(pageB.getByTestId("spotlight-chip")).toContainText("Your Priority");
    await expect(pageB.getByTestId("chain-action")).toHaveText("Resolve");
    await expect(pageB.getByTestId("chain-action")).toHaveAttribute("data-cued", "true");
    await expect(pageB.getByTestId("player-plate-you")).toHaveAttribute(
      "data-task",
      "Your Priority",
    );
    await expect(pageA.getByTestId("spotlight-chip")).toHaveAttribute("data-you", "false");
    await expect(pageA.getByTestId("spotlight-chip")).toContainText("Waiting for Bia");
    await expect(pageA.getByTestId("player-plate-opponent")).toHaveAttribute("data-active", "true");

    // B resolves: chain-resolve for A; B starts its turn and gets your-turn.
    await pageB.getByTestId("chain-action").click();
    await expectLastCue(pageA, "chain-resolve");
    await expect(pageA.getByTestId("spotlight-chip")).toContainText("Waiting for Bia");
    await expect(pageA.getByTestId("online-priority-title")).toHaveText("Waiting for Bia");
    await expect(pageA.getByTestId("player-plate-opponent")).toHaveAttribute(
      "data-task",
      "Taking the turn",
    );
    await expectLastCue(pageB, "your-turn");
    await expect(pageB.getByTestId("spotlight-chip")).toContainText("Your turn");
    await expect(pageB.getByTestId("online-priority-title")).toHaveText("Your Turn");
    await expect(pageB.getByTestId("player-plate-you")).toHaveAttribute("data-task", "Your turn");
    await expect(pageB.getByTestId("chain-action")).toHaveAttribute("data-cued", "true");

    // B ends its turn; A's second turn starts with your-turn.
    await pageB.getByRole("button", { name: /^End Turn/ }).click();
    await expectLastCue(pageA, "your-turn");
    await expect(pageA.getByTestId("spotlight-chip")).toContainText("Turn 2 · Your turn");

    // ---- Move to Void Gate: Showdown opens; B gets showdown-open ----
    await pageA
      .getByRole("button", { name: /^Move Traveling Merchant/ })
      .first()
      .click();
    await pageA.getByRole("button", { name: "Move here: Void Gate" }).click();
    await expect(pageA.getByTestId("battlefield-prompt")).toBeVisible();
    await expectLastCue(pageB, "showdown-open");
    await expect(pageA.getByTestId("spotlight-chip")).toContainText("Turn 2 · Chain 1");
    await expect(pageB.getByTestId("spotlight-chip")).toHaveAttribute("data-you", "false");
    await expect(pageC.getByTestId("spotlight-chip")).toContainText("Player 1's Priority");

    // A plays Gust: B receives a single opponent-play cue.
    await playCardFromHand(pageA, "Gust");
    await expectLastCue(pageB, "opponent-play");
    expect((await cueEvents(pageB)).filter((cue) => cue === "opponent-play")).toHaveLength(1);
    await expect(pageA.getByTestId("chain-state")).toHaveText("Closed · Showdown");
    await expect(pageA.getByTestId("spotlight-chip")).toContainText("Turn 2 · Chain 2");

    // Both pass Priority through the Gust and the move trigger.
    await expect(pageA.getByTestId("chain-action")).toHaveText("Resolve");
    await pageA.getByTestId("chain-action").click();
    await expectLastCue(pageB, "your-priority");
    await pageB.getByTestId("chain-action").click();
    await expect(pageA.getByTestId("chain-action")).toHaveText("Resolve");
    await pageA.getByTestId("chain-action").click();
    await pageB.getByTestId("chain-action").click();
    await expectLastCue(pageA, "your-decision");
    expect((await cueEvents(pageA)).filter((cue) => cue === "your-decision")).toHaveLength(2);
    await expect(pageA.getByTestId("decision")).toContainText("Discard 1 card.");
    await pageA
      .getByTestId("decision")
      .getByRole("button", { name: "Tibbers", exact: true })
      .click();
    await pageA
      .getByTestId("decision")
      .getByRole("button", { name: "Confirm", exact: true })
      .click();

    // Showdown stays open with Focus for A (chain-resolve cue on close of the chain).
    await expectLastCue(pageA, "chain-resolve");
    await expect(pageA.getByTestId("spotlight-chip")).toHaveAttribute("data-status", "focus");
    await expect(pageA.getByTestId("spotlight-chip")).toContainText("Your Focus");
    await expect(pageA.getByTestId("online-priority-title")).toHaveText("You have Focus");
    await expect(pageA.getByTestId("player-plate-you")).toHaveAttribute("data-task", "Your Focus");
    await expect(pageA.getByRole("button", { name: "Pass Focus" })).toHaveAttribute(
      "data-cued",
      "true",
    );
    await expect(pageB.getByTestId("online-priority-title")).toHaveText("Waiting for Ana");
    await expect(pageB.getByTestId("player-plate-opponent")).toHaveAttribute("data-task", "Focus");
    await expect(pageC.getByTestId("spotlight-chip")).toContainText("Player 1's Focus");

    // A passes Focus: B receives your-focus and its own beacon.
    await pageA.getByRole("button", { name: "Pass Focus" }).click();
    await expectLastCue(pageB, "your-focus");
    await expect(pageB.getByTestId("spotlight-chip")).toHaveAttribute("data-status", "focus");
    await expect(pageB.getByTestId("spotlight-chip")).toContainText("Your Focus");
    await expect(pageB.getByTestId("online-priority-title")).toHaveText("You have Focus");
    await expect(pageB.getByTestId("player-plate-you")).toHaveAttribute("data-task", "Your Focus");
    await expect(pageB.getByRole("button", { name: "Pass Focus" })).toHaveAttribute(
      "data-cued",
      "true",
    );
    await expect(pageA.getByTestId("spotlight-chip")).toContainText("Waiting for Bia");
    await expect(pageA.getByTestId("player-plate-opponent")).toHaveAttribute("data-task", "Focus");
    await expect(pageC.getByTestId("spotlight-chip")).toContainText("Player 2's Focus");

    // ---- 390x844 / 844x390 / 1440x900 layout checks in the Focus state ----
    for (const viewport of [
      { name: "desktop-1440", width: 1440, height: 900 },
      { name: "mobile-390", width: 390, height: 844 },
      { name: "landscape-844", width: 844, height: 390 },
    ] as const) {
      for (const page of [pageA, pageB, pageC]) {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
      }
      await pageA.waitForTimeout(320);
      const desktop = viewport.width >= 900;
      await expectLayout(pageA, `${viewport.name} focus p1`, {
        desktop,
        status: "focus",
        yours: false,
      });
      await expectLayout(pageB, `${viewport.name} focus p2`, {
        desktop,
        status: "focus",
        yours: true,
      });
      await expectLayout(pageC, `${viewport.name} focus spectator`, {
        desktop,
        spectator: true,
        status: "focus",
        yours: false,
      });
      await expectSpectatorNeutral(pageC, `${viewport.name} focus`);
      if (!desktop && viewport.width === 390) {
        // Settings open on the phone too, with 44px targets and Escape.
        await pageB.getByTestId("cue-settings-toggle").click();
        const dialog = pageB.getByTestId("cue-settings-dialog");
        await expect(dialog).toBeVisible();
        await expectNoPageScroll(pageB, "mobile settings open");
        const closeBox = await pageB.getByTestId("cue-settings-close").boundingBox();
        const testBox = await pageB.getByRole("button", { name: "Test Your Turn" }).boundingBox();
        expect(closeBox!.height).toBeGreaterThanOrEqual(44);
        expect(testBox!.height).toBeGreaterThanOrEqual(44);
        await pageB.keyboard.press("Escape");
        await expect(dialog).toHaveCount(0);
      }
      await shot(pageB, `spotlight-${viewport.name}-focus`);
    }
    for (const page of [pageA, pageB, pageC]) {
      await page.setViewportSize({ width: 1440, height: 900 });
    }
    await pageA.waitForTimeout(320);

    // B passes Focus: Showdown closes; A's turn resumes.
    await pageB.getByRole("button", { name: "Pass Focus" }).click();
    await expectLastCue(pageA, "chain-resolve");
    await expect(pageA.getByTestId("spotlight-chip")).toContainText("Your turn");
    await expect(pageA.getByTestId("battlefield-prompt")).toHaveCount(0);
    await expect(pageC.getByTestId("spotlight-chip")).toContainText("Player 1's turn");

    // ---- Result + rematch ----
    await pageA.getByRole("button", { name: "Concede", exact: true }).first().click();
    await pageA.getByRole("button", { name: "Concede game" }).click();
    await expectLastCue(pageA, "result-loss");
    await expectLastCue(pageB, "result-win");
    await expect(pageA.getByTestId("spotlight-chip")).toHaveAttribute("data-status", "result");
    await expect(pageA.getByTestId("spotlight-chip")).toHaveAttribute("data-you", "false");
    await expect(pageA.getByTestId("spotlight-chip")).toContainText("Defeat");
    await expect(pageB.getByTestId("spotlight-chip")).toHaveAttribute("data-status", "result");
    await expect(pageB.getByTestId("spotlight-chip")).toHaveAttribute("data-you", "true");
    await expect(pageB.getByTestId("spotlight-chip")).toContainText("Victory");
    await expect(pageA.getByTestId("game-result")).toBeVisible();
    await expect(pageB.getByTestId("game-result")).toBeVisible();
    await expect(pageA.getByTestId("player-plate-opponent")).toHaveAttribute("data-active", "true");
    await expect(pageB.getByTestId("player-plate-you")).toHaveAttribute("data-active", "true");
    await expect(pageC.getByTestId("spotlight-chip")).toHaveAttribute("data-status", "result");
    await expect(pageC.getByTestId("spotlight-chip")).toContainText("Match over");
    await expect(pageC.getByTestId("watch-result")).toContainText("Player 2 wins");
    await expectSpectatorNeutral(pageC, "result");

    // B votes rematch: A (still undecided) gets the rematch cue once.
    await pageB.getByTestId("online-rematch").click();
    await expectLastCue(pageA, "rematch");
    await expect(pageA.getByTestId("online-rematch-hint")).toContainText(
      "Opponent wants a rematch.",
    );
    await pageA.waitForTimeout(300);
    expect((await cueEvents(pageA)).filter((cue) => cue === "rematch")).toHaveLength(1);
    await expectLastCue(pageB, "result-win");

    // Spectator never received a cue; each seat's events match its last cue.
    expect(await cueEvents(pageC)).toEqual([]);
    const eventsA = await cueEvents(pageA);
    const eventsB = await cueEvents(pageB);
    expect(eventsA).toEqual(
      expect.arrayContaining([
        "your-decision",
        "your-priority",
        "your-turn",
        "chain-resolve",
        "result-loss",
        "rematch",
      ]),
    );
    expect(eventsA).not.toContain("opponent-play");
    expect(eventsA.at(-1)).toBe(await lastCue(pageA));
    expect(eventsB).toEqual(
      expect.arrayContaining([
        "opponent-play",
        "your-priority",
        "your-turn",
        "showdown-open",
        "your-focus",
        "result-win",
      ]),
    );
    expect(eventsB.at(-1)).toBe(await lastCue(pageB));
    await testInfo.attach("cue-events.json", {
      body: JSON.stringify({ a: eventsA, b: eventsB, c: [] }, null, 2),
      contentType: "application/json",
    });
  } finally {
    await contextA.close();
    await contextB.close();
    await contextC.close();
  }
});

async function shot(page: Page, name: string): Promise<void> {
  await test.info().attach(name, {
    body: await page.screenshot(),
    contentType: "image/png",
  });
}
