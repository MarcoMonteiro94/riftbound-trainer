/**
 * E2E online do #992 (Respond dialog, Opção A de #989) + zoom nas cartas:
 * num jogo real Annie × Garen (seed 4, setup interativo), p1 termina o turno (gatilho da Annie
 * vai à Chain e resolve sem resposta legal, mantendo o fluxo antigo), p2 joga
 * Confront no turno 2 e passa Priority; p1 tem Flash legal e vê o modal
 * central com a carta do oponente, a resposta pagável, "Respond with Flash",
 * Pass por extenso e o antigo Resolve virando "Respond…". Cobre desktop
 * 1440x900, celular 390x844 e paisagem 844x390 (sem scroll/overflow, alvos
 * ≥44px, centralização, foco inicial na resposta), zoom pelo modal grande de
 * `card-preview` (arte + nome/tipo/regras, Esc fecha só o zoom e preserva a
 * seleção), minimizar/Escape sem passar e pill no fluxo, abrir/fechar por
 * teclado, Spectator sem modal, reconnect e Undo/Redo em sala Practice.
 */

import fs from "node:fs";
import path from "node:path";
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import {
  newAuthedContext,
  startOnlineFixture,
  type OnlineFixture,
  openPrivateRoom,
  openRoomOptions,
  selectLobbyDeck,
} from "./fixture";

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture({
    env: { ONLINE_ACTION_TIMEOUT_MS: "300000", ONLINE_DISCONNECT_GRACE_MS: "60000" },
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

const SEED = 4;

type Shape = {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly mobile: boolean;
};

const SHAPES: readonly Shape[] = [
  { name: "desktop-1440x900", width: 1440, height: 900, mobile: false },
  { name: "mobile-390x844", width: 390, height: 844, mobile: true },
  { name: "landscape-844x390", width: 844, height: 390, mobile: true },
];

const visible = (locator: Locator) => locator.isVisible().catch(() => false);
const press = (locator: Locator, mobile: boolean) => (mobile ? locator.tap() : locator.click());

async function expectNoPageScroll(page: Page, label: string): Promise<void> {
  const size = await page.evaluate(() => ({
    scrollHeight: document.documentElement.scrollHeight,
    scrollWidth: document.documentElement.scrollWidth,
    bodyHeight: document.body.scrollHeight,
    bodyWidth: document.body.scrollWidth,
    innerHeight: window.innerHeight,
    innerWidth: window.innerWidth,
    scrollY: window.scrollY,
    scrollX: window.scrollX,
  }));
  expect(size.scrollHeight, `${label}: vertical page scroll`).toBeLessThanOrEqual(
    size.innerHeight + 1,
  );
  expect(size.scrollWidth, `${label}: horizontal page scroll`).toBeLessThanOrEqual(
    size.innerWidth + 1,
  );
  expect(size.bodyHeight, `${label}: body vertical scroll`).toBeLessThanOrEqual(
    size.innerHeight + 1,
  );
  expect(size.bodyWidth, `${label}: body horizontal scroll`).toBeLessThanOrEqual(
    size.innerWidth + 1,
  );
  expect(size.scrollX, `${label}: scrollX`).toBe(0);
  expect(size.scrollY, `${label}: scrollY`).toBe(0);
}

async function expectDialogLayout(page: Page, shape: Shape): Promise<void> {
  const dialog = page.getByTestId("response-dialog");
  await expect(dialog).toBeVisible();
  await dialog.evaluate(async (element) => {
    await Promise.all(element.getAnimations().map((animation) => animation.finished));
  });
  await expectNoPageScroll(page, `${shape.name} dialog`);
  const box = (await dialog.boundingBox())!;
  expect(box, `${shape.name}: dialog box`).not.toBeNull();
  expect(box.x, `${shape.name}: dialog left`).toBeGreaterThanOrEqual(-1);
  expect(box.y, `${shape.name}: dialog top`).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width, `${shape.name}: dialog right`).toBeLessThanOrEqual(shape.width + 1);
  expect(box.y + box.height, `${shape.name}: dialog bottom`).toBeLessThanOrEqual(shape.height + 1);
  expect(
    Math.abs(box.x + box.width / 2 - shape.width / 2),
    `${shape.name}: dialog horizontally centered`,
  ).toBeLessThanOrEqual(1);
  if (shape.width <= 390) {
    expect(box.width, `${shape.name}: phone width`).toBeGreaterThanOrEqual(370);
    expect(box.width, `${shape.name}: phone width`).toBeLessThanOrEqual(390);
  } else {
    expect(box.width, `${shape.name}: desktop/landscape width`).toBeGreaterThanOrEqual(600);
    expect(box.width, `${shape.name}: desktop/landscape width`).toBeLessThanOrEqual(620);
  }
  const overflow = await dialog.evaluate((element) => ({
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
    scrollHeight: element.scrollHeight,
    clientHeight: element.clientHeight,
  }));
  expect(overflow.scrollWidth, `${shape.name}: dialog horizontal overflow`).toBeLessThanOrEqual(
    overflow.clientWidth + 1,
  );
  expect(overflow.scrollHeight, `${shape.name}: dialog vertical overflow`).toBeLessThanOrEqual(
    overflow.clientHeight + 1,
  );
  const buttons = await dialog.locator("button").evaluateAll((elements) =>
    elements.map((element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return {
        label: (element.getAttribute("aria-label") ?? element.textContent ?? "").trim(),
        width: rect.width,
        height: rect.height,
        visible:
          rect.width > 0 &&
          rect.height > 0 &&
          style.visibility !== "hidden" &&
          style.display !== "none",
      };
    }),
  );
  expect(buttons.length, `${shape.name}: dialog buttons`).toBeGreaterThan(4);
  for (const button of buttons) {
    if (!button.visible) continue;
    expect(button.width, `${shape.name}: target width "${button.label}"`).toBeGreaterThanOrEqual(
      44,
    );
    expect(button.height, `${shape.name}: target height "${button.label}"`).toBeGreaterThanOrEqual(
      44,
    );
  }
  await expectDialogTextAudit(page, shape.name);
}

async function expectDialogTextAudit(page: Page, label: string): Promise<void> {
  const problems = await page.evaluate(() => {
    const root = document.querySelector<HTMLElement>('[data-testid="response-dialog"]');
    if (root === null) return ["missing response dialog"];
    const issues: string[] = [];
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (context === null) return ["no 2d canvas"];
    const cache = new Map<string, [number, number, number, number]>();
    const parseColor = (value: string): [number, number, number, number] => {
      const cached = cache.get(value);
      if (cached !== undefined) return cached;
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = "rgba(0, 0, 0, 0)";
      context.fillStyle = value;
      context.fillRect(0, 0, 1, 1);
      const data = context.getImageData(0, 0, 1, 1).data;
      const parsed: [number, number, number, number] = [
        data[0] ?? 0,
        data[1] ?? 0,
        data[2] ?? 0,
        (data[3] ?? 0) / 255,
      ];
      cache.set(value, parsed);
      return parsed;
    };
    const blend = (
      top: readonly [number, number, number, number],
      bottom: readonly [number, number, number],
    ): [number, number, number] => {
      const alpha = top[3];
      return [
        top[0] * alpha + bottom[0] * (1 - alpha),
        top[1] * alpha + bottom[1] * (1 - alpha),
        top[2] * alpha + bottom[2] * (1 - alpha),
      ];
    };
    const luminance = (rgb: readonly [number, number, number]): number => {
      const channel = (value: number) => {
        const s = value / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
    };
    const contrast = (
      a: readonly [number, number, number],
      b: readonly [number, number, number],
    ): number => {
      const left = luminance(a);
      const right = luminance(b);
      return (Math.max(left, right) + 0.05) / (Math.min(left, right) + 0.05);
    };
    const backgroundOf = (element: Element): [number, number, number] => {
      const chain: HTMLElement[] = [];
      let node: Element | null = element;
      while (node !== null) {
        if (node instanceof HTMLElement) chain.push(node);
        if (node === root) break;
        node = node.parentElement;
      }
      let result: [number, number, number] = [0, 0, 0];
      for (const item of chain.reverse()) {
        const color = parseColor(getComputedStyle(item).backgroundColor);
        if (color[3] > 0) result = blend(color, result);
      }
      return result;
    };
    const rootBox = root.getBoundingClientRect();
    const visibleButtons: { label: string; x: number; y: number; w: number; h: number }[] = [];
    for (const button of root.querySelectorAll<HTMLElement>("button")) {
      const style = getComputedStyle(button);
      if (style.display === "none" || style.visibility === "hidden") continue;
      const rect = button.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      visibleButtons.push({
        label: (button.getAttribute("aria-label") ?? button.textContent ?? "").trim(),
        x: rect.x,
        y: rect.y,
        w: rect.width,
        h: rect.height,
      });
    }
    for (let i = 0; i < visibleButtons.length; i += 1) {
      for (let j = i + 1; j < visibleButtons.length; j += 1) {
        const a = visibleButtons[i]!;
        const b = visibleButtons[j]!;
        const width = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const height = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        if (width > 1 && height > 1) {
          issues.push(`buttons overlap: "${a.label}" / "${b.label}"`);
        }
      }
    }
    for (const element of root.querySelectorAll<HTMLElement>("*")) {
      if (element.closest('[aria-hidden="true"]') !== null) continue;
      if (element.closest("button:disabled") !== null) continue;
      const directText = [...element.childNodes]
        .map((node) => (node.nodeType === Node.TEXT_NODE ? (node.textContent ?? "") : ""))
        .join("")
        .trim();
      if (directText === "") continue;
      const style = getComputedStyle(element);
      if (style.display === "none" || style.visibility === "hidden") continue;
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      if (
        rect.left < rootBox.left - 2 ||
        rect.right > rootBox.right + 2 ||
        rect.top < rootBox.top - 2 ||
        rect.bottom > rootBox.bottom + 2
      ) {
        issues.push(
          `text outside dialog: "${directText.slice(0, 40)}" (${Math.round(rect.left)},${Math.round(rect.top)} ${Math.round(rect.width)}x${Math.round(rect.height)})`,
        );
      }
      const overflowX = style.overflowX;
      const overflowY = style.overflowY;
      if (
        element.clientWidth > 0 &&
        (overflowX === "hidden" || overflowX === "clip") &&
        element.scrollWidth > element.clientWidth + 1
      ) {
        issues.push(`text clipped horizontally: "${directText.slice(0, 40)}"`);
      }
      if (
        element.clientHeight > 0 &&
        (overflowY === "hidden" || overflowY === "clip") &&
        element.scrollHeight > element.clientHeight + 1
      ) {
        issues.push(`text clipped vertically: "${directText.slice(0, 40)}"`);
      }
      const bg = backgroundOf(element);
      const fgRaw = parseColor(style.color);
      const fg = blend(fgRaw, bg);
      const size = parseFloat(style.fontSize);
      const weight = Number.parseInt(style.fontWeight, 10) || 400;
      const large = size >= 24 || (size >= 18.66 && weight >= 700);
      const ratio = contrast(fg, bg);
      const threshold = large ? 3 : 4.5;
      if (ratio + 0.01 < threshold) {
        issues.push(
          `contrast ${ratio.toFixed(2)} < ${threshold} for "${directText.slice(0, 40)}" (${style.color} on ${bg.map((n) => Math.round(n)).join(",")})`,
        );
      }
    }
    return issues;
  });
  expect(problems, `${label}: text audit`).toEqual([]);
}

async function passInteractiveSetup(pageA: Page, pageB: Page, mobile: boolean): Promise<void> {
  for (let step = 0; step < 80; step += 1) {
    const inPlay = (page: Page) =>
      page
        .getByTestId("match-header")
        .getByText(/^Turn \d/)
        .isVisible()
        .catch(() => false);
    const settled = (page: Page) =>
      page.evaluate(
        () =>
          document.querySelector('[data-testid="battlefield-pick"]') === null &&
          document.querySelector('[data-testid="turn-order-pick"]') === null &&
          document.querySelector('[data-testid="mulligan"]') === null &&
          document.querySelector('[data-testid="ready-to-start"]') === null,
      );
    if (
      (await inPlay(pageA)) &&
      (await inPlay(pageB)) &&
      (await settled(pageA)) &&
      (await settled(pageB))
    )
      return;
    for (const page of [pageA, pageB]) {
      const pick = page.getByTestId("battlefield-pick");
      if (await visible(pick)) {
        await press(pick.locator("[data-battlefield-index]").first(), mobile);
      }
      const toss = page.getByTestId("turn-order-pick");
      if (await visible(toss)) {
        await press(
          toss.getByRole("button", { name: page === pageA ? "Go first" : "Go second" }),
          mobile,
        );
      }
      const mulligan = page.getByTestId("mulligan");
      if (await visible(mulligan)) {
        await press(mulligan.getByRole("button", { name: "Keep hand" }), mobile);
      }
      const ready = page.getByTestId("ready-to-start");
      if (await visible(ready)) {
        const start = ready.getByRole("button", { name: "Start game" });
        if (await visible(start)) await press(start, mobile);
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

async function playCardFromHand(page: Page, name: string, mobile: boolean): Promise<void> {
  const card = handCard(page, name);
  await expect(card).toBeEnabled();
  await press(card, mobile);
  await page.waitForTimeout(200);
  const here = page.getByRole("button", { name: /^Play here:/ });
  for (let index = 0; index < (await here.count()); index += 1) {
    const button = here.nth(index);
    if ((await button.isVisible().catch(() => false)) && (await button.isEnabled())) {
      await press(button, mobile);
      await page.waitForTimeout(150);
      break;
    }
  }
  const confirm = page.getByRole("button", { name: "Confirm play" });
  if ((await confirm.isVisible().catch(() => false)) && (await confirm.isEnabled())) {
    await press(confirm, mobile);
    return;
  }
  const autoPay = page.getByRole("button", { name: `Auto pay for ${name}` });
  if (await visible(autoPay)) await press(autoPay, mobile);
}

async function startRoom(
  browser: Browser,
  shape: Shape,
  options: { readonly practice?: boolean } = {},
) {
  const contextOptions = {
    viewport: { width: shape.width, height: shape.height },
    isMobile: shape.mobile,
    hasTouch: shape.mobile,
    deviceScaleFactor: shape.mobile ? 2 : 1,
  };
  const contextA: BrowserContext = await newAuthedContext(browser, contextOptions);
  const contextB: BrowserContext = await newAuthedContext(browser, contextOptions);
  for (const context of [contextA, contextB]) {
    await context.addInitScript((url) => {
      (window as Window & { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
        url;
    }, fixture.wsUrl);
  }
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();

  await pageA.goto(`/online?seed=${SEED}`);
  await openPrivateRoom(pageA);
  await pageA.getByTestId("online-create-name").fill("Ana");
  if (options.practice === true) {
    await openRoomOptions(pageA);
    await expect(pageA.getByTestId("online-practice")).toBeVisible();
    await pageA.getByTestId("online-practice").check();
  }
  await press(pageA.getByTestId("online-create"), shape.mobile);
  await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
  const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
  await expect(pageA.getByTestId("online-lobby")).toBeVisible();

  await pageB.goto(`/online/room/${code}`);
  await expect(pageB.getByTestId("online-lobby")).toBeVisible();
  const opponentName = (await pageA
    .getByTestId("online-seat-p2")
    .locator("strong")
    .textContent())!.trim();
  expect(opponentName).not.toBe("Player 2");

  await selectLobbyDeck(pageA, "starter:annie");
  await selectLobbyDeck(pageB, "starter:garen");
  await press(pageA.getByTestId("online-ready"), shape.mobile);
  await press(pageB.getByTestId("online-ready"), shape.mobile);
  await expect(pageA.getByTestId("match-table")).toBeVisible();
  await expect(pageB.getByTestId("match-table")).toBeVisible();
  await passInteractiveSetup(pageA, pageB, shape.mobile);
  await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seat", "p1");
  return { contextA, contextB, pageA, pageB, code, opponentName };
}

/**
 * Seed 4, Annie (p1) × Garen (p2): p1 ends turn 1 (Annie's trigger goes to
 * the Chain; p2 has no legal response and uses the old Resolve flow), then on
 * turn 2 p2 plays Confront and passes Priority: p1 has Flash legal, so the
 * Respond dialog opens on p1's screen only.
 */
async function reachResponseWindow(pageA: Page, pageB: Page, shape: Shape): Promise<void> {
  await press(pageA.getByRole("button", { name: /^End Turn/ }), shape.mobile);
  await expect(pageA.getByTestId("chain-action")).toHaveText("Resolve");
  await press(pageA.getByTestId("chain-action"), shape.mobile);

  // p2 has Priority over p1's ability without a legal response: no modal/pill;
  // the old Resolve button stays and resolves the trigger.
  await expect(pageB.getByTestId("chain-action")).toHaveText("Resolve");
  await expect(pageB.getByTestId("response-dialog")).toHaveCount(0);
  await expect(pageB.getByTestId("response-pill")).toHaveCount(0);
  await press(pageB.getByTestId("chain-action"), shape.mobile);

  await expect(handCard(pageB, "Confront")).toBeVisible();
  await playCardFromHand(pageB, "Confront", shape.mobile);
  await expect(pageB.getByTestId("chain-action")).toHaveText("Resolve");
  await expect(pageB.getByTestId("response-dialog")).toHaveCount(0);
  await press(pageB.getByTestId("chain-action"), shape.mobile);
  await expect(pageA.getByTestId("response-dialog")).toBeVisible();
}

async function expectResponseDialogContent(page: Page, opponentName: string): Promise<void> {
  const dialog = page.getByTestId("response-dialog");
  await expect(dialog).toHaveAttribute("role", "dialog");
  await expect(dialog).toHaveAttribute("aria-modal", "true");
  await expect(dialog).toContainText(`Respond to ${opponentName}'s spell`);
  await expect(dialog.getByRole("heading", { level: 2 })).toHaveText("Confront");
  await expect(dialog).toContainText(`${opponentName} has the Chain`);
  await expect(dialog).toContainText("You can respond with");
  await expect(
    page.locator('[data-testid="response-option"][data-card-name="Flash"]'),
  ).toBeVisible();
  await expect(page.getByTestId("response-primary")).toHaveText("Respond with Flash");
  await expect(page.getByTestId("response-pass")).toHaveText("Pass — let Confront resolve");
  await expect(page.getByTestId("response-pass-hint")).toHaveText(
    "Confront resolves without a response.",
  );
  await expect(page.getByTestId("response-timer")).toHaveAttribute(
    "aria-label",
    /^(Time left \d+:\d{2}|No timer|Timer paused)$/,
  );
  const selected = page.locator('[data-testid="response-option"][aria-pressed="true"]');
  await expect(selected).toHaveText(/Defy|Flash|Confront/);
  await expect(selected).toContainText("Flash");
  await expect(selected).toBeFocused();
  await expect(page.getByTestId("response-pass")).not.toBeFocused();
  await expect(page.getByTestId("chain-action")).toHaveText("Respond…");
  await expect(page.getByTestId("chain-action")).toHaveAttribute("data-respond", "true");
  await expect(page.getByTestId("match-table")).toHaveAttribute("inert", "");
  await expect(page.getByTestId("match-table")).toHaveAttribute("aria-hidden", "true");
}

async function expectZoom(
  page: Page,
  options: {
    readonly zoom: Locator;
    readonly cardName: string;
    readonly rulesText: RegExp;
    readonly selectedName: string;
    readonly keyboard?: "Enter" | "Space";
    readonly beforeArtWidth: number;
    readonly onOpen?: () => Promise<void>;
  },
): Promise<void> {
  const seqBefore = await page.getByTestId("match-table").getAttribute("data-seq");
  if (options.keyboard !== undefined) {
    await options.zoom.focus();
    await page.keyboard.press(options.keyboard);
  } else {
    await options.zoom.click();
  }
  const preview = page.getByTestId("card-preview");
  const zoomDialog = page.getByRole("dialog", { name: `${options.cardName}, large preview` });
  await expect(zoomDialog).toBeVisible();
  await expect(preview).toHaveAttribute("data-mode", "dialog");
  const text = preview.getByTestId("card-text");
  await expect(text).toBeVisible();
  await expect(text).toContainText(options.rulesText);
  expect(
    await text.evaluate((element) => parseFloat(getComputedStyle(element).fontSize)),
    "rules text readable size",
  ).toBeGreaterThanOrEqual(14);
  const close = page.getByRole("button", { name: "Close preview" });
  await expect(close).toBeFocused();
  const closeBox = (await close.boundingBox())!;
  expect(closeBox.width).toBeGreaterThanOrEqual(44);
  expect(closeBox.height).toBeGreaterThanOrEqual(44);
  const artBox = (await preview.getByTestId("card-art-frame").boundingBox())!;
  expect(artBox.width, "zoomed art larger than response art").toBeGreaterThan(
    options.beforeArtWidth,
  );
  const previewBox = (await preview.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(previewBox.x, "zoom left").toBeGreaterThanOrEqual(-1);
  expect(previewBox.y, "zoom top").toBeGreaterThanOrEqual(-1);
  expect(previewBox.x + previewBox.width, "zoom right").toBeLessThanOrEqual(viewport.width + 1);
  expect(previewBox.y + previewBox.height, "zoom bottom").toBeLessThanOrEqual(viewport.height + 1);
  await expectNoPageScroll(page, `${options.cardName} zoom`);
  const previewOverflow = await preview.evaluate((element) => ({
    scrollHeight: element.scrollHeight,
    clientHeight: element.clientHeight,
  }));
  expect(previewOverflow.scrollHeight, "zoom internal scroll").toBeLessThanOrEqual(
    previewOverflow.clientHeight + 1,
  );
  if (options.onOpen !== undefined) await options.onOpen();
  // Esc closes only the zoom: the Respond dialog and selection stay, nothing is sent.
  await page.keyboard.press("Escape");
  await expect(zoomDialog).toHaveCount(0);
  await expect(page.getByTestId("response-dialog")).toBeVisible();
  await expect(page.locator('[data-testid="response-option"][aria-pressed="true"]')).toContainText(
    options.selectedName,
  );
  await expect(page.getByTestId("match-table")).toHaveAttribute("data-seq", seqBefore!);
  await expect(options.zoom).toBeFocused();
}

const shot = async (page: Page, name: string): Promise<void> => {
  const body = await page.screenshot();
  await test.info().attach(name, { body, contentType: "image/png" });
  const dir = process.env.RESPONSE_MODAL_SHOTS;
  if (dir !== undefined && dir !== "") {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${name}.png`), body);
  }
};

for (const shape of SHAPES) {
  test(`${shape.name}: Respond dialog shows legal Flash, zooms, minimizes to a pill and resolves by Respond/Pass`, async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const practice = shape.name === "desktop-1440x900";
    const {
      contextA,
      contextB,
      pageA: initialPageA,
      pageB,
      code,
      opponentName,
    } = await startRoom(browser, shape, { practice });
    let pageA = initialPageA;
    let contextC: BrowserContext | null = null;
    try {
      await reachResponseWindow(pageA, pageB, shape);
      await expectResponseDialogContent(pageA, opponentName);
      await expect(pageA.getByTestId("response-dialog")).toBeVisible();
      await expect(pageB.getByTestId("response-dialog")).toHaveCount(0);
      await expect(pageB.getByTestId("response-pill")).toHaveCount(0);
      await expectDialogLayout(pageA, shape);
      if (shape.name === "desktop-1440x900") {
        await expect(pageA.getByTestId("focus-status")).toHaveAttribute("aria-live", "off");
        await expect(pageA.getByTestId("focus-status")).toHaveAttribute("data-response", "true");
      }
      await shot(pageA, `${shape.name}-response-before`);
      if (shape.name === "desktop-1440x900") {
        await pageA.evaluate(() => document.documentElement.setAttribute("data-theme", "light"));
        await expectDialogTextAudit(pageA, "desktop-1440x900 light");
        await expectNoPageScroll(pageA, "desktop light");
        await shot(pageA, "desktop-1440x900-response-light");
        await pageA.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
      }

      // Zoom: opponent card and Flash response, via the shared large preview.
      const topArtWidth = (await pageA
        .getByTestId("response-top-card")
        .getByTestId("card-art-frame")
        .boundingBox())!.width;
      const responseArtWidth = (await pageA
        .locator('[data-testid="response-option-zoom"][data-card-name="Flash"]')
        .getByTestId("card-art-frame")
        .boundingBox())!.width;
      const topZoom = pageA.getByTestId("response-top-card");
      const seqBeforeZoom = await pageA.getByTestId("match-table").getAttribute("data-seq");
      await expectZoom(pageA, {
        zoom: topZoom,
        cardName: "Confront",
        rulesText: /Units you play this turn enter ready/,
        selectedName: "Flash",
        keyboard: shape.name === "landscape-844x390" ? "Enter" : undefined,
        beforeArtWidth: topArtWidth,
        onOpen: () => shot(pageA, `${shape.name}-zoom-open`),
      });
      const responseZoom = pageA.locator(
        '[data-testid="response-option-zoom"][data-card-name="Flash"]',
      );
      await expectZoom(pageA, {
        zoom: responseZoom,
        cardName: "Flash",
        rulesText: /Move up to 2 friendly units to base/,
        selectedName: "Flash",
        keyboard: shape.name === "landscape-844x390" ? "Space" : undefined,
        beforeArtWidth: responseArtWidth,
      });
      await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seq", seqBeforeZoom!);

      if (shape.name === "desktop-1440x900") {
        // Spectator has no Respond dialog or pill.
        contextC = await newAuthedContext(browser, {
          viewport: { width: shape.width, height: shape.height },
        });
        await contextC.addInitScript((url) => {
          (
            window as Window & { __RIFTBOUND_ONLINE_WS_URL__?: string }
          ).__RIFTBOUND_ONLINE_WS_URL__ = url;
        }, fixture.wsUrl);
        const pageC = await contextC.newPage();
        await pageC.goto(`/online/watch/${code}`);
        await expect(pageC.getByTestId("spectator-table")).toBeVisible();
        await expect(pageC.getByTestId("response-dialog")).toHaveCount(0);
        await expect(pageC.getByTestId("response-pill")).toHaveCount(0);
        await expect(pageC.locator('[role="dialog"]')).toHaveCount(0);

        // Reconnect (reopen the seat page with its stored token): the same legal
        // window returns with the modal open and the timer running.
        const seqBeforeReconnect = await pageA.getByTestId("match-table").getAttribute("data-seq");
        await pageA.close();
        pageA = await contextA.newPage();
        await pageA.goto(`/online/room/${code}`);
        await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seat", "p1");
        await expect(pageA.getByTestId("match-table")).toHaveAttribute(
          "data-seq",
          seqBeforeReconnect!,
        );
        await expect(pageA.getByTestId("response-dialog")).toBeVisible();
        await expect(pageA.getByTestId("response-timer")).toHaveAttribute(
          "aria-label",
          /^Time left \d+:\d{2}$/,
        );

        // Practice Undo/Redo via the global shortcut stays live with the modal open.
        await pageA.keyboard.press("Control+z");
        await expect(pageA.getByTestId("response-dialog")).toHaveCount(0);
        await expect(pageA.getByTestId("response-pill")).toHaveCount(0);
        await pageA.keyboard.press("Control+Shift+z");
        await expect(pageA.getByTestId("response-dialog")).toBeVisible();
        await expect(
          pageA.locator('[data-testid="response-option"][aria-pressed="true"]'),
        ).toBeFocused();

        // Escape minimizes (never passes); the pill reopens and focuses Flash.
        const seqBeforeMinimize = await pageA.getByTestId("match-table").getAttribute("data-seq");
        await pageA.keyboard.press("Escape");
        await expect(pageA.getByTestId("response-dialog")).toHaveCount(0);
        await expect(pageA.getByTestId("response-pill")).toBeVisible();
        await expect(pageA.getByTestId("response-pill")).toBeFocused();
        await expect(pageA.getByTestId("focus-status")).toHaveAttribute("aria-live", "polite");
        await expect(pageA.getByTestId("match-table")).toHaveAttribute(
          "data-seq",
          seqBeforeMinimize!,
        );
        await expect(pageA.getByTestId("match-table")).not.toHaveAttribute("inert", "");
        await expectNoPageScroll(pageA, "desktop minimized");
        await pageA.getByTestId("chain-action").click();
        await expect(pageA.getByTestId("response-dialog")).toBeVisible();
        await expect(
          pageA.locator('[data-testid="response-option"][aria-pressed="true"]'),
        ).toBeFocused();
      } else {
        // Minimize via View board; pill floats without shifting the board and reopens.
        const seqBeforeMinimize = await pageA.getByTestId("match-table").getAttribute("data-seq");
        await press(pageA.getByTestId("response-minimize"), shape.mobile);
        await expect(pageA.getByTestId("response-dialog")).toHaveCount(0);
        await expect(pageA.getByTestId("response-pill")).toBeVisible();
        await expect(pageA.getByTestId("response-pill")).toBeFocused();
        await expect(pageA.getByTestId("match-table")).toHaveAttribute(
          "data-seq",
          seqBeforeMinimize!,
        );
        await expect(pageA.getByTestId("match-table")).not.toHaveAttribute("inert", "");
        await expectNoPageScroll(pageA, `${shape.name} minimized`);
        const pillBox = (await pageA.getByTestId("response-pill").boundingBox())!;
        expect(pillBox.height).toBeGreaterThanOrEqual(44);
        expect(pillBox.x).toBeGreaterThanOrEqual(-1);
        expect(pillBox.x + pillBox.width).toBeLessThanOrEqual(shape.width + 1);
        await shot(pageA, `${shape.name}-minimized`);
        await press(pageA.getByTestId("response-pill"), shape.mobile);
        await expect(pageA.getByTestId("response-dialog")).toBeVisible();
        await expect(
          pageA.locator('[data-testid="response-option"][aria-pressed="true"]'),
        ).toBeFocused();
      }

      const seqBeforeAction = await pageA.getByTestId("match-table").getAttribute("data-seq");
      if (shape.name === "desktop-1440x900") {
        // Pass — let Confront resolve: dispatches passPriority and closes the window.
        await pageA.getByTestId("response-pass").click();
        await expect(pageA.getByTestId("response-dialog")).toHaveCount(0);
        await expect(pageA.getByTestId("response-pill")).toHaveCount(0);
        await expect
          .poll(async () => pageA.getByTestId("match-table").getAttribute("data-seq"))
          .not.toBe(seqBeforeAction);
        await expect(pageB.getByTestId("response-dialog")).toHaveCount(0);
      } else {
        // Respond with Flash: dispatches the legal playCard and closes the modal;
        // the engine moves the chain to Flash and the old action flow resumes.
        await press(pageA.getByTestId("response-primary"), shape.mobile);
        await expect(pageA.getByTestId("response-dialog")).toHaveCount(0);
        await expect(pageA.getByTestId("response-pill")).toHaveCount(0);
        await expect
          .poll(async () => pageA.getByTestId("match-table").getAttribute("data-seq"))
          .not.toBe(seqBeforeAction);
        await expect(pageA.getByTestId("chain-action")).not.toHaveText("Respond…");
        await expect(pageA.getByTestId("chain-action")).toHaveText("Resolve");
        await expect(pageA.getByRole("list", { name: "Cards in your hand" })).not.toContainText(
          "Flash",
        );
        await expect(pageB.getByTestId("response-dialog")).toHaveCount(0);
      }
      await expectNoPageScroll(pageA, `${shape.name} after action`);
      await shot(pageA, `${shape.name}-response-after`);
    } finally {
      await contextC?.close().catch(() => undefined);
      await contextA.close().catch(() => undefined);
      await contextB.close().catch(() => undefined);
    }
  });
}
