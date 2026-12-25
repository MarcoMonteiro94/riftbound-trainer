/**
 * Driver de jogo real (#778): joga uma partida pela UI de /practice, contra o bot, com
 * deck e seed fixos, sem estado de mesa injetado. Serve aos E2E (Playwright Test) e à CLI
 * `scripts/play/cli.ts`; os dois usam estas mesmas funções, então um passo só se escreve uma vez.
 *
 * O deck entra como rascunho local (`riftbound.localDecks`, o mesmo que o editor grava);
 * a mesa nunca é montada: a mão vem da seed.
 */

import fs from "node:fs";
import path from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";

export const DECKS_DIR = path.join(process.cwd(), "scripts", "play", "decks");

/** Arte das cartas servida de disco (determinismo e sem rede); `RECORD_ART=1` baixa o que faltar. */
export const ART_DIR = path.join(process.cwd(), "scripts", "play", "art");

/** 1x1 PNG: último recurso quando a arte não está no disco e não se grava. */
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

/** Nome do arquivo da arte: o caminho da URL sem a query de versão (`/cards/large/front/unl/205/x.webp`). */
export function artFileName(imageUrl: string): string {
  return new URL(imageUrl).pathname.replace(/^\/cards\//, "").replaceAll("/", "__");
}

/** Responde o `_next/image` com a arte de verdade guardada em `scripts/play/art/`. */
export async function serveCardArt(page: Page): Promise<void> {
  await page.route("**/_next/image*", async (route) => {
    const raw = new URL(route.request().url()).searchParams.get("url");
    if (raw === null) return route.fulfill({ status: 200, contentType: "image/png", body: PIXEL });
    const imageUrl = raw.startsWith("http")
      ? raw
      : new URL(raw, "https://images.rifthunt.com").href;
    const file = path.join(ART_DIR, artFileName(imageUrl));
    if (!fs.existsSync(file) && process.env.RECORD_ART === "1") {
      const res = await fetch(imageUrl);
      if (res.ok) {
        fs.mkdirSync(ART_DIR, { recursive: true });
        fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
      }
    }
    if (!fs.existsSync(file))
      return route.fulfill({ status: 200, contentType: "image/png", body: PIXEL });
    return route.fulfill({ status: 200, contentType: "image/webp", body: fs.readFileSync(file) });
  });
}

export interface DeckFile {
  readonly legend: string;
  readonly champion: string;
  readonly mainDeck: readonly { name: string; count: number }[];
  readonly runes: readonly { name: string; count: number }[];
  readonly battlefields: readonly string[];
}

export function loadDeck(name: string): DeckFile {
  return JSON.parse(fs.readFileSync(path.join(DECKS_DIR, `${name}.json`), "utf8")) as DeckFile;
}

export interface StartOptions {
  /** Nome de um arquivo de `scripts/play/decks/` (sem `.json`), ou uma lista fixa do teste. */
  readonly deck: string | DeckFile;
  /** Lista pronta (ex.: um starter deck); sobrepõe o arquivo `deck`. */
  readonly list?: DeckFile;
  /** Deck do bot (padrão: o deck inicial da prática); nome em `scripts/play/decks/` ou lista fixa. */
  readonly opponent?: string | DeckFile;
  readonly seed: number;
  /** Quem começa; `p1` (padrão) é o jogador da tela. */
  readonly first?: "p1" | "p2";
  /** Nível do bot; `facil` (padrão) joga rápido e atrapalha pouco. */
  readonly level?: "facil" | "normal" | "dificil" | "mestre";
  /** Liga "Skip animation": a vez do bot deixa de depender do relógio da página (cenários longos). */
  readonly skipAnimation?: boolean;
  /** Same device: o teste joga os dois assentos da mão; `opponent` é o deck do Player 2. */
  readonly hotSeat?: boolean;
}

const LOCAL_DECK_ID = "local-verify";
const LOCAL_BOT_DECK_ID = "local-verify-bot";

/** Abre a partida, aceita o mulligan e começa. Devolve com a tela no Main do primeiro turno do jogador. */
export async function startMatch(page: Page, options: StartOptions): Promise<void> {
  const deck =
    options.list ?? (typeof options.deck === "string" ? loadDeck(options.deck) : options.deck);
  const opponent =
    options.opponent === undefined
      ? undefined
      : typeof options.opponent === "string"
        ? loadDeck(options.opponent)
        : options.opponent;
  await serveCardArt(page);
  await page.addInitScript(
    ({ id, list, botId, botList }) => {
      if (window.localStorage.getItem("riftbound.localDecks") !== null) return;
      const records = [{ id, name: "Verify deck", list, updatedAt: 1 }];
      if (botId !== "")
        records.push({ id: botId, name: "Verify bot deck", list: botList, updatedAt: 1 });
      window.localStorage.setItem("riftbound.localDecks", JSON.stringify(records));
    },
    {
      id: LOCAL_DECK_ID,
      list: deck,
      botId: opponent === undefined ? "" : LOCAL_BOT_DECK_ID,
      botList: opponent ?? deck,
    },
  );
  const query = new URLSearchParams({
    seed: String(options.seed),
    vs: options.hotSeat ? "hotseat" : "bot",
    first: options.first ?? "p1",
    setup: "auto",
    level: options.level ?? "facil",
    p1: LOCAL_DECK_ID,
  });
  if (opponent !== undefined) query.set("p2", LOCAL_BOT_DECK_ID);
  await page.goto(`/practice?${query.toString()}`);
  await page.getByRole("button", { name: "Keep hand" }).click();
  // Hot-seat: a tela passa para o Player 2 escolher a mão dele.
  if (options.hotSeat) await page.getByRole("button", { name: "Keep hand" }).click();
  const start = page.getByRole("button", { name: "Start game" });
  const turn = page.locator("header").getByText(/^Turn \d/);
  await expect(start.or(turn)).toBeVisible();
  if (await start.isVisible()) await start.click();
  await expect(turn).toBeVisible();
  // Sem pausa entre as ações do bot: a vez dele não depende mais do relógio da página.
  if (options.skipAnimation) {
    const skip = page.getByRole("checkbox", { name: "Skip animation" });
    if ((await skip.count()) > 0 && !(await skip.isChecked())) await skip.check();
  }
}

const table = (page: Page) => page.getByTestId("match-table");
export const chainAction = (page: Page) => page.getByTestId("chain-action");

/** O número do turno do cabeçalho ("Turn 3"). */
export async function turnNumber(page: Page): Promise<number> {
  const text = await page
    .locator("header")
    .getByText(/^Turn \d+/)
    .first()
    .textContent();
  return Number(/\d+/.exec(text ?? "")?.[0]);
}

/** Os nomes das cartas da mão (com o texto de acessibilidade de cada uma). */
export async function handLabels(page: Page): Promise<string[]> {
  return page
    .getByRole("list", { name: "Cards in your hand" })
    .getByRole("button", { name: /^Select / })
    .evaluateAll((els) => els.map((el) => el.getAttribute("aria-label") ?? ""));
}

/** O botão da carta na mão; `name` é o início do nome impresso ("Doran's Shield"). */
export function handCard(page: Page, name: string): Locator {
  return page
    .getByRole("list", { name: "Cards in your hand" })
    .getByRole("button", { name: new RegExp(`^Select ${escapeRe(name)},`) })
    .first();
}

export function escapeRe(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** As cartas de uma região da mesa ("Your Base"), com o texto de acessibilidade. */
export async function regionCards(page: Page, region: string | RegExp): Promise<string[]> {
  // A modal decision hides the board from the a11y tree; read its labels anyway.
  return page
    .getByRole("region", { name: region, includeHidden: true })
    .getByRole("img", { includeHidden: true })
    .evaluateAll((els) => els.map((el) => el.getAttribute("aria-label") ?? "").filter(Boolean));
}

/** O Might que a mesa mostra para uma unidade ("Sand Soldier, unit, cost 0, 2 Might, ..."), ou null. */
export function mightOf(label: string): number | null {
  const match = /(\d+) Might/.exec(label);
  return match ? Number(match[1]) : null;
}

/**
 * Joga uma carta da mão pagando automático. Unidade e feitiço pedem "Confirm play"; Gear entra
 * na Base direto ao selecionar, então o Confirm só é clicado quando aparece.
 */
export async function playFromHand(page: Page, name: string): Promise<void> {
  await handCard(page, name).click();
  const confirm = page.getByRole("button", { name: "Confirm play" });
  const visible = await confirm.waitFor({ state: "visible", timeout: 1_500 }).then(
    () => true,
    () => false,
  );
  if (visible) await confirm.click();
}

/** Paga e joga a carta selecionada: "Auto pay for X" no desktop, "Confirm play" no menu flutuante do celular. */
export async function payAndPlay(page: Page, name: string): Promise<void> {
  await page
    .getByRole("button", { name: `Auto pay for ${name}` })
    .or(page.getByRole("button", { name: "Confirm play" }))
    .first()
    .click();
}

/** Equipa o Gear recém-jogado: o popover "Equip" anexa sozinho quando há uma só unidade. */
export async function equipPopover(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Equip", exact: true }).click();
  await expect(
    page
      .getByRole("region", { name: "Your Base" })
      .getByRole("img", { name: /attached/ })
      .first(),
  ).toBeVisible();
}

/**
 * Escolhe o alvo de uma decisão de alvo. No desktop a escolha é um botão do painel de decisão;
 * no celular o painel não lista, então escolhe-se a carta na mesa ("Choose <nome>").
 */
export async function chooseTarget(page: Page, name: string): Promise<void> {
  const label = new RegExp(`^(Choose )?${escapeRe(name)}\\b`);
  const panel = page.getByTestId("decision").getByRole("button", { name: label });
  const onTable = page.getByRole("button", { name: new RegExp(`^Choose ${escapeRe(name)}`) });
  await panel.or(onTable).first().click();
  const confirm = page.getByRole("button", { name: "Confirm", exact: true });
  if (await confirm.isVisible().catch(() => false)) await confirm.click();
}

/** Abre as habilidades de uma carta/legend na mesa ("Abilities of Azir") e ativa a que começa com `text`. */
export async function activateAbility(page: Page, source: string, text: string): Promise<void> {
  await page
    .getByRole("button", { name: new RegExp(`^Abilities of ${escapeRe(source)}`) })
    .first()
    .click();
  await page
    .getByRole("button", { name: new RegExp(`^Activate: ${escapeRe(text)}`) })
    .first()
    .click();
}

/** Clica o botão visível cujo nome começa com `name` (passo genérico da CLI). */
export async function clickButton(page: Page, name: string): Promise<void> {
  await page
    .getByRole("button", { name: new RegExp(`^${escapeRe(name)}`) })
    .first()
    .click();
}

/** Responde Yes/No a uma decisão sim/não aberta. */
export async function answer(page: Page, yes: boolean): Promise<void> {
  await page
    .getByTestId("decision")
    .or(page.getByRole("dialog"))
    .first()
    .waitFor({ state: "attached" })
    .catch(() => {});
  await page.getByRole("button", { name: yes ? "Yes" : "No", exact: true }).click();
}

/**
 * Clica Pass/Resolve só se o botão ainda não é "End Turn", na mesma tarefa do navegador: ler o
 * texto e clicar em duas idas ao navegador deixava o botão virar "End Turn" no meio (sob carga) e o
 * clique encerrava o turno do próprio jogador. Devolve `true` quando clicou.
 */
export async function answerChainWindow(page: Page): Promise<boolean> {
  const action = chainAction(page);
  // A pending decision can unmount the button: don't wait 30s for it to come back.
  if ((await action.count().catch(() => 0)) === 0) return false;
  return action
    .evaluate(
      (el) => {
        const button = el as HTMLButtonElement;
        if (button.disabled || button.getAttribute("aria-disabled") === "true") return false;
        if (button.textContent === "End Turn") return false;
        button.click();
        return true;
      },
      undefined,
      { timeout: 1_000 },
    )
    .catch(() => false);
}

/** Passa a prioridade enquanto houver chain (a do jogador e a resposta do bot). */
export async function passChain(page: Page): Promise<void> {
  const button = chainAction(page);
  const decision = page.getByTestId("decision");
  const table = page.getByTestId("match-table");
  // Short timeouts: during transitions the chain action or the decision can be unmounted for a frame.
  const decisionOpen = async (): Promise<boolean> => {
    const count = await decision.count().catch(() => 0);
    if (count === 0) return false;
    if (!(await decision.isVisible().catch(() => false))) return false;
    const text = (await decision.textContent({ timeout: 500 }).catch(() => "")) ?? "";
    return text.trim().length > 0 && !text.includes("No decision pending.");
  };
  const readAction = async (): Promise<{
    enabled: boolean;
    text: string;
    locked: boolean;
  } | null> => {
    if ((await button.count().catch(() => 0)) === 0) return null;
    const enabled = await button.isEnabled({ timeout: 500 }).catch(() => null);
    if (enabled === null) return null;
    const text = await button.textContent({ timeout: 500 }).catch(() => null);
    if (text === null) return null;
    const locked =
      (await button.getAttribute("data-locked", { timeout: 500 }).catch(() => null)) === "true";
    return { enabled, text, locked };
  };
  for (let i = 0; i < 12; i++) {
    if (await decisionOpen()) return;
    const action = await readAction();
    if (action === null) {
      // A decision (or the next chain state) is rendering: wait until one is there.
      await expect
        .poll(async () => (await decisionOpen()) || (await readAction()) !== null, {
          timeout: 2_000,
        })
        .toBe(true)
        .catch(() => {});
      if (await decisionOpen()) return;
      await page.waitForTimeout(60);
      continue;
    }
    if (action.text === "End Turn") return;
    if (action.locked) {
      // #1294: Center ignores clicks for 500ms after the action changes.
      await page.waitForTimeout(120);
      continue;
    }
    if (!action.enabled) {
      if (action.text === "Waiting") return;
      // The button can be briefly disabled while the action is re-derived.
      if (["Resolve", "Resolving", "Pass", "Pass Focus"].includes(action.text)) {
        await page.waitForTimeout(120);
        continue;
      }
      return;
    }
    const seq = await table.getAttribute("data-seq", { timeout: 500 }).catch(() => null);
    await answerChainWindow(page);
    if (seq === null) await page.waitForTimeout(150);
    else {
      // Under load the old button can still be painted after the click; wait for the state to
      // change (seq, decision or another action) so a second click never skips a decision (#882).
      await expect
        .poll(
          async () => {
            if (await decisionOpen()) return "decision";
            const next = await readAction();
            if (next === null) return "transition";
            if (!next.enabled || next.text === "End Turn") return "idle";
            return await table.getAttribute("data-seq", { timeout: 500 }).catch(() => seq);
          },
          { timeout: 2_000 },
        )
        .not.toBe(seq)
        .catch(() => {});
      await page.waitForTimeout(60);
    }
  }
}

/** Termina o turno e joga passes até a vez voltar ao jogador. */
export async function endTurn(page: Page): Promise<void> {
  const header = page.locator("header");
  const before = await turnNumber(page);
  const button = chainAction(page);
  await expect(button).toHaveText("End Turn");
  await expect(button).not.toHaveAttribute("data-locked", "true");
  await button.click();
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    const mine = await header.getByText(/Your turn · Main/).isVisible();
    const unlocked = (await button.getAttribute("data-locked").catch(() => null)) !== "true";
    if (
      mine &&
      (await turnNumber(page)) > before &&
      (await button.textContent()) === "End Turn" &&
      unlocked
    ) {
      return;
    }
    // Só responde a uma janela do bot (Pass/Resolve); "End Turn" nunca é clicado fora da vez.
    const text = (await button.textContent().catch(() => "")) ?? "";
    if (!mine && text !== "End Turn" && unlocked && (await button.isEnabled().catch(() => false))) {
      await answerChainWindow(page);
    } else await page.waitForTimeout(60);
  }
  throw new Error("The bot never handed the turn back.");
}

/** Um registro do que a tela mostra agora (valores lidos da UI, não do estado). */
export async function observe(page: Page): Promise<{
  turn: number;
  seq: string | null;
  hand: string[];
  base: string[];
}> {
  return {
    turn: await turnNumber(page),
    seq: await table(page).getAttribute("data-seq"),
    hand: await handLabels(page),
    base: await regionCards(page, "Your Base"),
  };
}

/**
 * Seed 1 + deck azir, turnos 1-2: Clockwork Keeper conquista o Altar to Unity (vazio) e o Block é
 * escondido lá (Hide card). Devolve na vez seguinte do jogador (turno 3), com o Block no Facedown.
 */
export async function conquerAndHideBlock(page: Page): Promise<void> {
  await playFromHand(page, "Clockwork Keeper");
  await answer(page, false);
  await endTurn(page);
  await page
    .getByRole("button", { name: /^Move Clockwork Keeper/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Move here: Altar to Unity" }).click();
  await page.getByRole("button", { name: "Pass Focus" }).click();
  await expect(page.getByText("Controlled by you")).toBeVisible();
  await handCard(page, "Block").click();
  await page.getByRole("button", { name: "Hide card" }).click();
  await endTurn(page);
}
