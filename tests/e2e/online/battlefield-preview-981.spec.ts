/**
 * E2E online do #981: num jogo online real (Annie × Garen, seed 7, jogado pela
 * UI), clicar/tocar na arte de um Battlefield abre o mesmo modal grande das
 * cartas — com arte, nome, tipo e regras — no desktop 1440x900, no celular
 * 390x844 e em paisagem 844x390 (e no espectador no desktop). O clique não
 * despacha ação (`data-seq` não muda), o texto aparece ao lado da arte, sem
 * scroll de página, Esc e clique fora fecham e devolvem o foco.
 */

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
  selectLobbyDeck,
} from "./fixture";

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture();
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

async function expectNoPageScroll(page: Page, label: string) {
  const size = await page.evaluate(() => ({
    scrollHeight: document.documentElement.scrollHeight,
    scrollWidth: document.documentElement.scrollWidth,
    innerHeight: window.innerHeight,
    innerWidth: window.innerWidth,
  }));
  expect(size.scrollHeight, `${label}: vertical page scroll`).toBeLessThanOrEqual(size.innerHeight);
  expect(size.scrollWidth, `${label}: horizontal page scroll`).toBeLessThanOrEqual(size.innerWidth);
}

async function startRoom(browser: Browser, shape: Shape) {
  const options = {
    viewport: { width: shape.width, height: shape.height },
    isMobile: shape.mobile,
    hasTouch: shape.mobile,
    deviceScaleFactor: shape.mobile ? 2 : 1,
  };
  const contextA: BrowserContext = await newAuthedContext(browser, options);
  const contextB: BrowserContext = await newAuthedContext(browser, options);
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
  await press(pageA.getByTestId("online-create"), shape.mobile);
  await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
  const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
  await expect(pageA.getByTestId("online-lobby")).toBeVisible();

  await pageB.goto(`/online/room/${code}`);
  await expect(pageB.getByTestId("online-lobby")).toBeVisible();

  await selectLobbyDeck(pageA, "starter:annie");
  await selectLobbyDeck(pageB, "starter:garen");
  await press(pageA.getByTestId("online-ready"), shape.mobile);
  await press(pageB.getByTestId("online-ready"), shape.mobile);
  await expect(pageA.getByTestId("match-table")).toBeVisible();
  await expect(pageB.getByTestId("match-table")).toBeVisible();
  await passInteractiveSetup(pageA, pageB, shape.mobile);
  await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seat", "p1");
  return { contextA, contextB, pageA, pageB, code };
}

const battlefieldButton = (page: Page) =>
  page.locator('[data-area="battlefield"] button[aria-label^="Preview "]').first();

for (const shape of SHAPES) {
  test(`${shape.name}: online battlefield opens the large text dialog without acting`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(120_000);
    const { contextA, contextB, pageA, pageB, code } = await startRoom(browser, shape);
    try {
      const art = battlefieldButton(pageA);
      await expect(art).toBeVisible();
      const label = (await art.getAttribute("aria-label"))!.replace(/^Preview /, "");
      const table = pageA.getByTestId("match-table");
      const seqBefore = await table.getAttribute("data-seq");

      await press(art, shape.mobile);
      const dialog = pageA.getByRole("dialog", { name: `${label}, large preview` });
      await expect(dialog).toBeVisible();
      const preview = pageA.getByTestId("card-preview");
      await expect(preview).toHaveAttribute("data-mode", "dialog");
      await expect(preview).toHaveAttribute("data-landscape", "true");
      await expect(preview.locator("h3")).toHaveText(label);
      await expect(preview.locator("h3 + p")).toHaveText("Battlefield");
      const text = preview.getByTestId("card-text");
      await expect(text).toBeVisible();
      expect(((await text.textContent()) ?? "").trim().length).toBeGreaterThan(5);
      const close = pageA.getByRole("button", { name: "Close preview" });
      await expect(close).toBeFocused();
      const closeBox = (await close.boundingBox())!;
      expect(closeBox.width).toBeGreaterThanOrEqual(44);
      expect(closeBox.height).toBeGreaterThanOrEqual(44);
      expect(
        await text.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
      ).toBeGreaterThanOrEqual(14);

      const box = (await preview.boundingBox())!;
      const artBox = (await preview.getByTestId("card-art-frame").boundingBox())!;
      const textBox = (await text.boundingBox())!;
      await expectNoPageScroll(pageA, shape.name);
      if (shape.mobile && shape.width < 720) {
        expect(box.width, "phone modal wider than the old 288px").toBeGreaterThan(300);
        expect(artBox.width, "phone art wider than the old dialog").toBeGreaterThan(300);
        expect(textBox.y, "phone text below the art").toBeGreaterThanOrEqual(
          artBox.y + artBox.height - 1,
        );
      } else {
        expect(box.width, "wide modal").toBeGreaterThan(600);
        expect(artBox.width, "large battlefield art").toBeGreaterThan(
          shape.width > 900 ? 500 : 400,
        );
        expect(artBox.x + artBox.width, "art beside the text").toBeLessThanOrEqual(textBox.x + 1);
      }
      if (shape.name === "landscape-844x390") {
        const scroll = await preview.evaluate((el) => ({
          scroll: el.scrollHeight,
          client: el.clientHeight,
        }));
        expect(scroll.scroll).toBeLessThanOrEqual(scroll.client + 1);
      }
      await testInfo.attach(`${shape.name}-battlefield-modal`, {
        body: await pageA.screenshot(),
        contentType: "image/png",
      });

      // Esc closes and returns focus; the board never dispatched an action.
      await pageA.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(art).toBeFocused();
      await expect(table).toHaveAttribute("data-seq", seqBefore!);

      // Clicking outside closes too; the opponent's board stays in sync.
      await press(art, shape.mobile);
      await expect(dialog).toBeVisible();
      await pageA.getByTestId("card-preview-backdrop").click({ position: { x: 4, y: 4 } });
      await expect(dialog).toHaveCount(0);
      await expect(art).toBeFocused();
      await expect(table).toHaveAttribute("data-seq", seqBefore!);
      await expect(pageB.getByTestId("match-table")).toHaveAttribute("data-seq", seqBefore!);

      if (shape.name === "desktop-1440x900") {
        const contextC: BrowserContext = await newAuthedContext(browser, {
          viewport: { width: shape.width, height: shape.height },
        });
        try {
          await contextC.addInitScript((url) => {
            (
              window as Window & { __RIFTBOUND_ONLINE_WS_URL__?: string }
            ).__RIFTBOUND_ONLINE_WS_URL__ = url;
          }, fixture.wsUrl);
          const pageC = await contextC.newPage();
          await pageC.goto(`/online/watch/${code}`);
          const watch = pageC.getByTestId("online-watch");
          await expect(watch).toBeVisible();
          const spectatorArt = battlefieldButton(pageC);
          await expect(spectatorArt).toBeVisible();
          const spectatorLabel = (await spectatorArt.getAttribute("aria-label"))!.replace(
            /^Preview /,
            "",
          );
          await spectatorArt.click();
          const spectatorDialog = pageC.getByRole("dialog", {
            name: `${spectatorLabel}, large preview`,
          });
          await expect(spectatorDialog).toBeVisible();
          await expect(pageC.getByTestId("card-preview").getByTestId("card-text")).toBeVisible();
          await pageC.keyboard.press("Escape");
          await expect(spectatorDialog).toHaveCount(0);
          await expect(pageC.getByTestId("online-watch")).toHaveAttribute("data-seq", seqBefore!);
        } finally {
          await contextC.close();
        }
      }
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });
}
