/**
 * #1445 em partida online real, com os dois lados jogados pelo teste (Annie × Garen iniciais,
 * seed 4, sem estado injetado): o gatilho da Legend (habilidade sem carta própria na Chain)
 * e a Confront aparecem grandes no painel lateral de cada lado, com o dono certo, sem nada
 * sobre os battlefields nos quatro tamanhos de desktop.
 */

import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import {
  createRoom,
  newAuthedContext,
  selectLobbyDeck,
  startOnlineFixture,
  type OnlineFixture,
} from "./fixture";
import { passSetup } from "./setup";
import { chainPanel, chainRows, expectChainLayout } from "../support/chain-card-1445";

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture({
    env: { ONLINE_ACTION_TIMEOUT_MS: "300000", ONLINE_DISCONNECT_GRACE_MS: "60000" },
  });
});

test.afterAll(async () => {
  await fixture.stop();
});

test.use({ video: "on-first-retry", trace: "on-first-retry", screenshot: "only-on-failure" });

const next = (page: Page) => chainPanel(page).getByText("Resolves next");

test("both sides read the top of the Chain in the side panel", async ({ browser }, testInfo) => {
  test.setTimeout(240_000);
  const contexts: BrowserContext[] = [];
  const open = async () => {
    const context = await newAuthedContext(browser, { viewport: { width: 1440, height: 900 } });
    await context.addInitScript((url) => {
      (window as Window & { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
        url;
    }, fixture.wsUrl);
    contexts.push(context);
    return context.newPage();
  };
  try {
    const p1 = await open();
    const p2 = await open();
    await p1.goto("/online?seed=4");
    await createRoom(p1, { name: "Ana" });
    await expect(p1).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    const code = (await p1.getByTestId("online-room-code").textContent())!.trim();
    await p2.goto(`/online/room/${code}`);
    await expect(p2.getByTestId("online-lobby")).toBeVisible();
    await selectLobbyDeck(p1, "starter:annie");
    await selectLobbyDeck(p2, "starter:garen");
    await p1.getByTestId("online-ready").click();
    await p2.getByTestId("online-ready").click();
    await expect(p1.getByTestId("match-table")).toBeVisible();
    await expect(p2.getByTestId("match-table")).toBeVisible();
    await passSetup([{ page: p1 }, { page: p2 }], { steps: 80 });

    // p1 ends the turn: the Legend's trigger goes to the Chain and shows its source card.
    await p1.getByRole("button", { name: /^End Turn/ }).click();
    await expect(next(p1)).toContainText("You");
    await expect(next(p2)).not.toContainText("You");
    await expect(chainRows(p1)).toContainText(["Dark Child"]);
    await expect(chainPanel(p1).getByRole("button", { name: /^View / })).toBeVisible();
    await expectChainLayout(p1, "online-own-trigger");
    await expect(p1.getByTestId("chain-action")).toHaveText("Resolve");
    await p1.getByTestId("chain-action").click();
    await expect(p2.getByTestId("chain-action")).toHaveText("Resolve");
    await p2.getByTestId("chain-action").click();

    // p2 plays Confront: large on both sides, each with its owner.
    await p2
      .getByRole("list", { name: "Cards in your hand" })
      .getByRole("button", { name: /^Select Confront,/ })
      .first()
      .click();
    const confirm = p2.getByRole("button", { name: "Confirm play" });
    await confirm.click();
    await expect(next(p2)).toContainText("You");
    await expect(chainRows(p2)).toContainText(["Confront"]);
    await expectChainLayout(p2, "online-own-card");
    await expect(p2.getByTestId("chain-action")).toHaveText("Resolve");
    await p2.getByTestId("chain-action").click();

    await expect(p1.getByTestId("response-dialog")).toBeVisible();
    await p1.keyboard.press("Escape");
    await expect(p1.getByTestId("response-dialog")).toHaveCount(0);
    await expect(next(p1)).not.toContainText("You");
    await expect(chainRows(p1)).toContainText(["Confront"]);
    await expect(p1.getByTestId("band-chain-thumb")).toBeVisible();
    await expect(p1.getByTestId("band-chain-stage")).toHaveCount(0);
    await expectChainLayout(p1, "online-opponent-card");
    await testInfo.attach("online-opponent-card", {
      body: await p1.screenshot(),
      contentType: "image/png",
    });
  } finally {
    for (const context of contexts) await context.close();
  }
});
