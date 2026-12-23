/**
 * #1390: reprodução em partida online real (seed 55, decks salvos, os dois lados
 * jogados pelo teste, sem bots e sem estado injetado) da Vex - Apathetic:
 * "They can't move it this turn" só impede o oponente que jogou a unidade; o
 * controlador da Vex ainda pode movê-la com Charm.
 *
 * Linha (motor): p2 joga Daring Poro; p1 joga Vex - Apathetic e a move para o
 * battlefield 0; p2 move o Poro para o battlefield 1; no turno 3 p1 move a Vex
 * para o battlefield 0, joga Discipline nela, p2 responde com Inferna (Ambush)
 * no battlefield 1 (Vex stuna a Inferna); depois p1 joga Charm e move a Inferna
 * para a base do p2. Antes: Inferna fica em Forbidding Waste. Depois: vai para
 * a Base do p2.
 *
 * A seed 55 foi encontrada no motor (createGame + setup online): mãos iniciais
 * e compras até o turno 3 satisfazem a linha. Roda no job online do CI.
 */

import postgres from "postgres";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { validateDeck, type DeckList } from "@/lib/sim/cards";
import {
  newAuthedContext,
  selectLobbyDeck,
  startOnlineFixture,
  type OnlineFixture,
} from "./fixture";
import { passSetup } from "./setup";
import {
  AUTH_STATE_PATH,
  AUTH_STATE_PATHS,
  E2E_EXTRA_ACCOUNTS,
  E2E_PLAYER_ID,
} from "../support/auth-state";

let fixture: OnlineFixture;

const SEED = 55;
const P1_DECK_ID = "f1390000-0000-4000-8000-000000000001";
const P2_DECK_ID = "f1390000-0000-4000-8000-000000000002";
const P1_DECK: DeckList = {
  legend: "Vex - Gloomist",
  champion: "Vex - Mocking",
  mainDeck: [
    { name: "Vex - Apathetic", count: 3 },
    { name: "Charm", count: 3 },
    { name: "Discipline", count: 3 },
    { name: "Abandon", count: 3 },
    { name: "Acceptable Losses", count: 3 },
    { name: "Adaptatron", count: 3 },
    { name: "Affectionate Poro", count: 3 },
    { name: "Allay, Eager Admirer", count: 3 },
    { name: "Alpha Wildclaw", count: 3 },
    { name: "An Offer You Can't Refuse", count: 3 },
    { name: "Ancient Warmonger", count: 3 },
    { name: "Angler Beast", count: 3 },
    { name: "Angler Wyrm", count: 3 },
  ],
  runes: [
    { name: "Calm Rune", count: 6 },
    { name: "Chaos Rune", count: 6 },
  ],
  battlefields: ["Aspirant's Climb", "Kinkou Temple", "Gardens of Becoming"],
};
const P2_DECK: DeckList = {
  legend: "Darius - Hand of Noxus",
  champion: "Darius - Executioner",
  mainDeck: [
    { name: "Inferna", count: 3 },
    { name: "Daring Poro", count: 3 },
    { name: "Against the Odds", count: 3 },
    { name: "Albus Ferros", count: 3 },
    { name: "Altar of Memories", count: 3 },
    { name: "Amateur Demolitionist", count: 3 },
    { name: "Angle Shot", count: 3 },
    { name: "Antagonistic Apparatus", count: 3 },
    { name: "Arena Kingpin", count: 3 },
    { name: "Armed Assailant", count: 3 },
    { name: "Assembly Rig", count: 3 },
    { name: "Atakhan", count: 3 },
    { name: "Aurok General", count: 3 },
  ],
  runes: [
    { name: "Fury Rune", count: 6 },
    { name: "Order Rune", count: 6 },
  ],
  battlefields: ["Forbidding Waste", "Heisho, Shell of the World", "Packed Amphitheater"],
};

async function seedDeck(
  sql: postgres.Sql,
  id: string,
  ownerId: string,
  name: string,
  deck: DeckList,
): Promise<void> {
  await sql`delete from decks where id = ${id}`;
  await sql`
    insert into decks (id, owner_id, name, legend, champion, format, is_legal)
    values (${id}, ${ownerId}, ${name}, ${deck.legend}, ${deck.champion}, 'standard', true)`;
  const rows: { name: string; slot: string; count: number }[] = [];
  const add = (slot: string, name: string, count: number) => {
    const found = rows.find((row) => row.slot === slot && row.name === name);
    if (found) found.count += count;
    else rows.push({ name, slot, count });
  };
  for (const entry of deck.mainDeck) add("main", entry.name, entry.count);
  for (const entry of deck.runes) add("rune", entry.name, entry.count);
  for (const name of deck.battlefields) add("battlefield", name, 1);
  for (const row of rows) {
    await sql`
      insert into deck_cards (deck_id, card_name, slot, count)
      values (${id}, ${row.name}, ${row.slot}, ${row.count})`;
  }
}

const dbUrl = () => {
  const url = process.env.DATABASE_URL;
  return url === undefined || url === "" ? null : url;
};

test.skip(dbUrl() === null, "needs DATABASE_URL for the fixed saved decks (CI online job)");

test.beforeAll(async () => {
  fixture = await startOnlineFixture();
  expect(validateDeck(P1_DECK)).toEqual([]);
  expect(validateDeck(P2_DECK)).toEqual([]);
  const url = dbUrl();
  if (url !== null) {
    const sql = postgres(url, { max: 1 });
    try {
      await seedDeck(sql, P1_DECK_ID, E2E_PLAYER_ID, "Vex Salva", P1_DECK);
      await seedDeck(sql, P2_DECK_ID, E2E_EXTRA_ACCOUNTS[0]!.id, "Darius Salvo", P2_DECK);
    } finally {
      await sql.end();
    }
  }
});

test.afterAll(async () => {
  const url = dbUrl();
  if (url !== null) {
    const sql = postgres(url, { max: 1 });
    try {
      await sql`delete from decks where id in (${P1_DECK_ID}, ${P2_DECK_ID})`;
    } finally {
      await sql.end();
    }
  }
  await fixture?.stop();
});

test.use({ video: "on-first-retry", trace: "on-first-retry", screenshot: "only-on-failure" });

async function context(browser: Browser, storageState: string): Promise<BrowserContext> {
  const created = await newAuthedContext(browser, { storageState });
  await created.addInitScript(
    ({ wsUrl }) => {
      (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
        wsUrl;
    },
    { wsUrl: fixture.wsUrl },
  );
  return created;
}

const visible = (locator: ReturnType<Page["locator"]>) => locator.isVisible().catch(() => false);

const handCard = (page: Page, name: string) =>
  page
    .getByRole("list", { name: "Cards in your hand" })
    .getByRole("button", {
      name: new RegExp(`^Select ${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")},`),
    })
    .first();

async function playCardFromHand(page: Page, name: string, location?: string): Promise<void> {
  const card = handCard(page, name);
  await expect(card).toBeEnabled();
  await card.click();
  await page.waitForTimeout(150);
  if (location !== undefined) {
    await page.getByRole("button", { name: `Play here: ${location}`, exact: true }).click();
    await page.waitForTimeout(150);
  }
  const here = page.getByRole("button", { name: /^Play here:/ });
  if (location === undefined) {
    for (let i = 0; i < (await here.count()); i += 1) {
      const button = here.nth(i);
      if ((await visible(button)) && (await button.isEnabled().catch(() => false))) {
        await button.click();
        await page.waitForTimeout(120);
        break;
      }
    }
  }
  const confirm = page.getByRole("button", { name: "Confirm play" });
  if ((await visible(confirm)) && (await confirm.isEnabled().catch(() => false))) {
    await confirm.click();
    return;
  }
  const autoPay = page.getByRole("button", { name: `Auto pay for ${name}` });
  if (await visible(autoPay)) await autoPay.click();
}

async function chooseTargetOnline(page: Page, name: string): Promise<void> {
  const decision = page.getByTestId("decision");
  await expect(decision).toBeVisible({ timeout: 10_000 });
  const label = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  await decision
    .getByRole("button", { name: new RegExp(`^${label}$`) })
    .first()
    .click();
  const confirm = decision.getByRole("button", { name: "Confirm", exact: true });
  if ((await visible(confirm)) && (await confirm.isEnabled().catch(() => false))) {
    await confirm.click();
  }
  await expect(decision).toHaveCount(0, { timeout: 8_000 });
}

async function yourTurn(page: Page): Promise<void> {
  const notice = page.getByTestId("online-priority-notice");
  await expect(notice).toHaveAttribute("data-status", "turn", { timeout: 15_000 });
  await expect(notice).toHaveAttribute("data-holder", "you");
  await expect(notice.getByTestId("online-priority-title")).toHaveText("Your Turn");
}

async function endTurn(page: Page): Promise<void> {
  await page.getByRole("button", { name: /^End Turn/ }).click();
}

async function passFocusBoth(p1: Page, p2: Page): Promise<void> {
  for (let round = 0; round < 12; round += 1) {
    let clicked = false;
    for (const page of [p1, p2]) {
      const done = await page.evaluate(() => {
        const prompt = document.querySelector('[data-testid="battlefield-prompt"]');
        if (prompt === null) return false;
        const focus =
          document.querySelector('[data-testid="battlefield-prompt-focus"]')?.textContent ?? "";
        if (!focus.includes("Focus: You")) return false;
        const button = document.querySelector<HTMLButtonElement>('[data-testid="chain-action"]');
        if (button === null || button.disabled || button.dataset.locked === "true") return false;
        if (!(button.textContent ?? "").includes("Pass Focus")) return false;
        button.click();
        return true;
      });
      if (done) {
        clicked = true;
        await page.waitForTimeout(180);
        break;
      }
    }
    if (!clicked) {
      const focused = await Promise.all(
        [p1, p2].map((page) =>
          page.evaluate(() => {
            const prompt = document.querySelector('[data-testid="battlefield-prompt"]');
            if (prompt === null) return false;
            const focus =
              document.querySelector('[data-testid="battlefield-prompt-focus"]')?.textContent ?? "";
            return focus.includes("Focus: You");
          }),
        ),
      );
      if (!focused.some(Boolean)) return;
      await p1.waitForTimeout(150);
    }
  }
  throw new Error("Showdown Focus did not close");
}

/** Clica no Pass/Resolve de quem tem Priority até o alvo aparecer (ou a vez voltar). */
async function passPriorityUntil(p1: Page, p2: Page, done: () => Promise<boolean>): Promise<void> {
  for (let i = 0; i < 40; i += 1) {
    if (await done()) return;
    let clicked = false;
    for (const page of [p1, p2]) {
      const dialog = page.getByTestId("response-dialog");
      if (await visible(dialog)) {
        const pass = page.getByTestId("response-pass");
        if ((await visible(pass)) && (await pass.isEnabled().catch(() => false))) {
          await pass.click();
          clicked = true;
          await page.waitForTimeout(150);
          break;
        }
      }
      const notice = page.getByTestId("online-priority-notice");
      const status = await notice.getAttribute("data-status", { timeout: 1_000 }).catch(() => null);
      const holder = await notice.getAttribute("data-holder", { timeout: 1_000 }).catch(() => null);
      if (status !== "priority" || holder !== "you") continue;
      const clickedText = await page.evaluate(() => {
        const buttons = [
          ...document.querySelectorAll<HTMLButtonElement>('[data-testid="chain-action"]'),
        ];
        const button = buttons.find((candidate) => {
          if (candidate.disabled || candidate.dataset.locked === "true") return false;
          const text = (candidate.textContent ?? "").trim();
          return text !== "End Turn" && text !== "Waiting";
        });
        if (button === undefined) return null;
        const text = (button.textContent ?? "").trim();
        button.click();
        return text;
      });
      if (clickedText !== null) {
        clicked = true;
        await page.waitForTimeout(150);
        break;
      }
    }
    if (!clicked) await p1.waitForTimeout(150);
  }
  throw new Error("Priority chain did not reach the expected step");
}

const regionCardLabels = (page: Page, region: string) =>
  page
    .getByRole("region", { name: region })
    .getByRole("img")
    .evaluateAll((els) => els.map((el) => el.getAttribute("aria-label") ?? "").filter(Boolean));

test("Vex - Apathetic: Charm still moves the stunned Inferna to its controller's Base", async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const a = await context(browser, AUTH_STATE_PATH);
  const b = await context(browser, AUTH_STATE_PATHS[1]!);
  const p1 = await a.newPage();
  const p2 = await b.newPage();
  try {
    await p1.goto(`/online?seed=${SEED}`);
    await p1.getByTestId("open-private").click();
    await p1.getByTestId("online-create-name").fill("Ana");
    await p1.getByTestId("online-create").click();
    await expect(p1).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    const code = (await p1.getByTestId("online-room-code").textContent())!.trim();
    await expect(p1.getByTestId("online-lobby")).toBeVisible();

    await p2.goto("/online?view=room");
    await p2.getByTestId("open-private").click();
    await p2.getByTestId("online-join-name").fill("Bia");
    await p2.getByTestId("online-join-code").fill(code);
    await p2.getByTestId("online-join").click();
    await expect(p2).toHaveURL(new RegExp(`/online/room/${code}$`));
    await expect(p2.getByTestId("online-lobby")).toBeVisible();

    await selectLobbyDeck(p1, `saved:${P1_DECK_ID}`);
    await selectLobbyDeck(p2, `saved:${P2_DECK_ID}`);
    await p1.getByTestId("online-ready").click();
    await p2.getByTestId("online-ready").click();
    await expect(p1.getByTestId("match-table")).toBeVisible();
    await expect(p2.getByTestId("match-table")).toBeVisible();
    await passSetup(
      [
        { page: p1, toss: "first" },
        { page: p2, toss: "second" },
      ],
      { steps: 80 },
    );

    // Turno 1 de p1: passa o turno.
    await yourTurn(p1);
    await endTurn(p1);

    // Turno 1 de p2: joga Daring Poro e passa.
    await yourTurn(p2);
    await playCardFromHand(p2, "Daring Poro");
    await expect(p2.getByRole("region", { name: "Your Base" })).toContainText("Daring Poro");
    await endTurn(p2);

    // Turno 2 de p1: joga Vex - Apathetic e passa.
    await yourTurn(p1);
    await playCardFromHand(p1, "Vex - Apathetic");
    await expect(p1.getByRole("region", { name: "Your Base" })).toContainText("Vex - Apathetic");
    await endTurn(p1);

    // Turno 2 de p2: move o Daring Poro para o battlefield 1 (Forbidding Waste) e passa.
    await yourTurn(p2);
    await p2
      .getByRole("button", { name: /^Move Daring Poro/ })
      .first()
      .click();
    await p2.getByRole("button", { name: "Move here: Forbidding Waste", exact: true }).click();
    await passFocusBoth(p1, p2);
    await endTurn(p2);

    // Turno 3 de p1: move Vex para o battlefield 0 (Aspirant's Climb).
    await yourTurn(p1);
    await p1
      .getByRole("button", { name: /^Move Vex - Apathetic/ })
      .first()
      .click();
    await p1.getByRole("button", { name: "Move here: Aspirant's Climb", exact: true }).click();
    await passFocusBoth(p1, p2);

    // p1 joga Discipline na Vex e passa Priority; p2 responde com Inferna (Ambush) no battlefield 1.
    await playCardFromHand(p1, "Discipline");
    await chooseTargetOnline(p1, "Vex - Apathetic");
    await passPriorityUntil(p1, p2, async () => {
      const notice = p2.getByTestId("online-priority-notice");
      return (
        (await notice.getAttribute("data-status").catch(() => null)) === "priority" &&
        (await notice.getAttribute("data-holder").catch(() => null)) === "you"
      );
    });
    const respondInferna = p2.getByTestId("response-primary");
    await expect(respondInferna).toHaveText("Respond with Inferna", { timeout: 10_000 });
    await respondInferna.click();
    await expect(respondInferna).toHaveCount(0);
    await passPriorityUntil(p1, p2, async () => {
      const notice = p1.getByTestId("online-priority-notice");
      return (
        (await notice.getAttribute("data-status").catch(() => null)) === "turn" &&
        (await notice.getAttribute("data-holder").catch(() => null)) === "you"
      );
    });

    // Antes do Charm: Inferna está no battlefield 1 e stunada.
    const before = {
      battlefield: await regionCardLabels(p1, "Battlefield Forbidding Waste"),
      p2Base: await regionCardLabels(p1, "Bia's Base"),
    };
    expect(
      before.battlefield.some((label) => label.startsWith("Inferna") && label.includes("stunned")),
    ).toBe(true);
    expect(before.p2Base.some((label) => label.startsWith("Inferna"))).toBe(false);

    // p1 joga Charm e escolhe a Inferna; quando Charm resolve, escolhe Base.
    await playCardFromHand(p1, "Charm");
    await chooseTargetOnline(p1, "Inferna");
    await passPriorityUntil(p1, p2, async () => {
      const decision = p1.getByTestId("decision");
      return (
        (await visible(decision)) &&
        (await decision
          .getByRole("button", { name: "Base", exact: true })
          .isVisible()
          .catch(() => false))
      );
    });
    await p1.getByTestId("decision").getByRole("button", { name: "Base", exact: true }).click();
    await passPriorityUntil(p1, p2, async () => {
      const notice = p1.getByTestId("online-priority-notice");
      return (
        (await notice.getAttribute("data-status").catch(() => null)) === "turn" &&
        (await notice.getAttribute("data-holder").catch(() => null)) === "you"
      );
    });

    // Depois: Inferna saiu do battlefield e está na Base do p2 (Bia).
    const after = {
      battlefield: await regionCardLabels(p1, "Battlefield Forbidding Waste"),
      p2Base: await regionCardLabels(p1, "Bia's Base"),
    };
    await testInfo.attach("vex-1390-before-after", {
      body: JSON.stringify({ seed: SEED, before, after }, null, 2),
      contentType: "application/json",
    });
    await testInfo.attach("vex-1390-after-charm", {
      body: await p1.screenshot(),
      contentType: "image/png",
    });
    expect(after.battlefield.some((label) => label.startsWith("Inferna"))).toBe(false);
    expect(after.p2Base.some((label) => label.startsWith("Inferna"))).toBe(true);
  } finally {
    await a.close();
    await b.close();
  }
});
