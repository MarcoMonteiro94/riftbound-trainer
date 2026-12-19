/**
 * E2E de Quick match (F7 I8b, seção 12/14 de docs/online-architecture.md): dois
 * contextos clicam Quick match no hub, são pareados na mesma sala, caem no
 * setup interativo com assentos opostos; cancelar durante a espera volta ao
 * hub e um terceiro contexto fica fora da fila. Os frames WS de cada jogador
 * são varridos para garantir que mãos ocultas só trafegam como handles
 * `?owner:zone:index` com `defId: "__hidden__"`.
 */

import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { startOnlineFixture, type OnlineFixture } from "./fixture";

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture();
});

test.afterAll(async () => {
  await fixture.stop();
});

interface FrameRecorder {
  readonly frames: string[];
  readonly socketUrls: string[];
}

function recordFrames(page: Page): FrameRecorder {
  const recorder: FrameRecorder = { frames: [], socketUrls: [] };
  page.on("websocket", (socket) => {
    recorder.socketUrls.push(socket.url());
    socket.on("framereceived", (frame) => {
      const payload = frame.payload;
      recorder.frames.push(typeof payload === "string" ? payload : String(payload));
    });
  });
  return recorder;
}

interface FrameView {
  readonly cards?: Record<string, { defId?: string }>;
  readonly players?: Record<string, { hand?: string[] }>;
}

function expectNoHiddenLeak(recorder: FrameRecorder, seat: "p1" | "p2"): void {
  expect(recorder.socketUrls.some((url) => url.includes(`:${fixture.port}`))).toBe(true);
  let viewFrames = 0;
  const other = seat === "p1" ? "p2" : "p1";
  for (const frame of recorder.frames) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(frame);
    } catch {
      continue;
    }
    const message = parsed as {
      type?: string;
      snapshot?: { view?: FrameView };
      view?: FrameView;
    };
    if (
      message.type !== "welcome" &&
      message.type !== "matchStart" &&
      message.type !== "state" &&
      message.type !== "room" &&
      message.type !== "presence"
    ) {
      continue;
    }
    const view = message.snapshot?.view ?? message.view;
    if (view === undefined) continue;
    viewFrames += 1;
    for (const cardId of view.players?.[other]?.hand ?? []) {
      expect(cardId.startsWith("?"), `${seat} sees opponent real card id ${cardId}`).toBe(true);
      expect(view.cards?.[cardId]?.defId, `${seat} sees opponent hand def`).toBe("__hidden__");
    }
    for (const [cardId, card] of Object.entries(view.cards ?? {})) {
      if (cardId.startsWith("?")) {
        expect(card.defId, `${seat} sees hidden placeholder def`).toBe("__hidden__");
      }
    }
  }
  expect(viewFrames, `${seat} received snapshot/state frames`).toBeGreaterThan(0);
}

test("cancelling during the wait returns to the hub", async ({ browser }) => {
  const context: BrowserContext = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/online");

  await page.getByTestId("quick-match").click();
  await expect(page.getByTestId("quick-match-waiting")).toBeVisible();
  await expect(page.getByTestId("quick-match-waiting")).toHaveText("Searching for an opponent…");

  await page.getByTestId("quick-match-cancel").click();
  await expect(page.getByTestId("quick-match")).toBeVisible();
  await expect(page.getByTestId("quick-match-waiting")).toHaveCount(0);
  await expect(page.getByTestId("quick-match-error")).toHaveCount(0);
  await expect(page).toHaveURL(/\/online$/);

  await context.close();
});

test("cancelling before the WebSocket opens returns to the hub without an error", async ({
  browser,
}) => {
  // Atraso a abertura do socket para garantir o clique de Cancel enquanto o
  // WebSocket ainda está em CONNECTING (o handshake real em 127.0.0.1 é rápido).
  const context: BrowserContext = await browser.newContext();
  const page = await context.newPage();
  await page.addInitScript(() => {
    class SlowWebSocket {
      static readonly CONNECTING = 0;
      static readonly OPEN = 1;
      static readonly CLOSING = 2;
      static readonly CLOSED = 3;
      readonly CONNECTING = 0;
      readonly OPEN = 1;
      readonly CLOSING = 2;
      readonly CLOSED = 3;
      readonly url: string;
      readyState = 0;
      onopen: ((event: Event) => void) | null = null;
      onclose: ((event: CloseEvent) => void) | null = null;
      onmessage: ((event: MessageEvent) => void) | null = null;
      onerror: ((event: Event) => void) | null = null;
      private readonly timer: ReturnType<typeof setTimeout>;

      constructor(url: string) {
        this.url = url;
        this.timer = setTimeout(() => {
          this.readyState = 1;
          this.onopen?.(new Event("open"));
        }, 1500);
      }

      send(): void {
        throw new DOMException("Socket is not open", "InvalidStateError");
      }

      close(): void {
        clearTimeout(this.timer);
        this.readyState = 3;
        this.onclose?.(new CloseEvent("close", { code: 1000, reason: "disposed" }));
      }
    }
    (window as unknown as { WebSocket: unknown }).WebSocket = SlowWebSocket;
  });
  await page.goto("/online");

  await page.getByTestId("quick-match").click();
  await page.getByTestId("quick-match-cancel").click();

  await expect(page.getByTestId("quick-match")).toBeVisible();
  await expect(page.getByTestId("quick-match-waiting")).toHaveCount(0);
  await expect(page.getByTestId("quick-match-error")).toHaveCount(0);
  // Depois do atraso, o socket antigo não pode reabrir nem virar alerta.
  await page.waitForTimeout(1700);
  await expect(page.getByTestId("quick-match")).toBeVisible();
  await expect(page.getByTestId("quick-match-waiting")).toHaveCount(0);
  await expect(page.getByTestId("quick-match-error")).toHaveCount(0);
  await expect(page).toHaveURL(/\/online$/);

  await context.close();
});

test("two contexts pair into the setup while a third player stays out and frames stay hidden", async ({
  browser,
}) => {
  const contextA: BrowserContext = await browser.newContext();
  const contextB: BrowserContext = await browser.newContext();
  const contextC: BrowserContext = await browser.newContext();
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  const pageC = await contextC.newPage();
  const framesA = recordFrames(pageA);
  const framesB = recordFrames(pageB);
  const framesC = recordFrames(pageC);

  await pageA.goto("/online");
  await pageB.goto("/online");
  await pageC.goto("/online");

  await pageA.getByTestId("quick-match").click();
  await expect(pageA.getByTestId("quick-match-waiting")).toBeVisible();

  await pageB.getByTestId("quick-match").click();
  await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
  await expect(pageB).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
  const codeA = pageA.url().split("/").at(-1)!;
  const codeB = pageB.url().split("/").at(-1)!;
  expect(codeA).toBe(codeB);

  await expect(pageA.getByTestId("match-table")).toBeVisible();
  await expect(pageB.getByTestId("match-table")).toBeVisible();
  await expect(pageA.getByTestId("battlefield-pick")).toBeVisible();
  await expect(pageB.getByTestId("battlefield-pick")).toBeVisible();
  await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seat", "p1");
  await expect(pageB.getByTestId("match-table")).toHaveAttribute("data-seat", "p2");
  await expect(pageA.getByTestId("match-source")).toContainText(`Room ${codeA}`);
  await expect(pageB.getByTestId("match-source")).toContainText(`Room ${codeB}`);
  await expect(pageA.locator('[data-area="hand"]')).toBeVisible();
  await expect(pageB.locator('[data-area="hand"]')).toBeVisible();

  // A third player entering the queue is not paired with the already matched pair.
  await pageC.getByTestId("quick-match").click();
  await expect(pageC.getByTestId("quick-match-waiting")).toBeVisible();
  await expect(pageC).toHaveURL(/\/online$/);
  await expect(pageC.getByTestId("match-table")).toHaveCount(0);
  await pageC.getByTestId("quick-match-cancel").click();
  await expect(pageC.getByTestId("quick-match")).toBeVisible();

  expect(
    framesC.frames.some((frame) => {
      try {
        const parsed = JSON.parse(frame) as { type?: string; state?: string };
        return parsed.type === "queue" && parsed.state === "matched";
      } catch {
        return false;
      }
    }),
    "third player never received queue matched",
  ).toBe(false);
  expectNoHiddenLeak(framesA, "p1");
  expectNoHiddenLeak(framesB, "p2");

  await contextA.close();
  await contextB.close();
  await contextC.close();
});
