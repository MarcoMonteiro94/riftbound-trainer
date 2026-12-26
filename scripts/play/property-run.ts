/**
 * Uma partida de propriedade (#782): joga pela UI de /practice (deck e seed fixos, sem estado
 * injetado), confere as invariantes da mesa a cada passo e devolve a primeira violação junto
 * com as ações jogadas. `replay` repete uma sequência de ações (para encolher e para reproduzir).
 */
import type { Browser, BrowserContext, Locator, Page } from "@playwright/test";
import type { Buffer } from "node:buffer";
import { authStatePath } from "./auth-state";
import { startMatch } from "./driver";
import { checkInvariants } from "./invariants";
import {
  classifyButton,
  createRng,
  pickAction,
  type Candidate,
  type PlayMode,
  type Violation,
} from "./property";

export interface ViewportSpec {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly mobile: boolean;
}

export const VIEWPORTS: readonly ViewportSpec[] = [
  { name: "1440x900", width: 1440, height: 900, mobile: false },
  { name: "2560x1300", width: 2560, height: 1300, mobile: false },
  { name: "390x844", width: 390, height: 844, mobile: true },
  { name: "844x390", width: 844, height: 390, mobile: true },
];

/** Filtra as telas da suíte por `PROP_VIEWPORTS` ("390x844,844x390"); vazio = todas. */
export function selectViewports(
  raw: string | undefined,
  all: readonly ViewportSpec[] = VIEWPORTS,
): readonly ViewportSpec[] {
  const names = (raw ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter((name) => name !== "");
  if (names.length === 0) return all;
  const unknown = names.filter((name) => !all.some((v) => v.name === name));
  if (unknown.length > 0) {
    throw new Error(`Unknown PROP_VIEWPORTS: ${unknown.join(", ")}`);
  }
  return all.filter((v) => names.includes(v.name));
}

export interface RunConfig {
  readonly deck: string;
  readonly seed: number;
  readonly viewport: ViewportSpec;
  readonly mode: PlayMode;
  readonly steps: number;
  /** Seed do jogador aleatório (as escolhas); a da partida é `seed`. */
  readonly playSeed: number;
  readonly level?: "facil" | "normal";
}

export interface RunResult {
  readonly violation: Violation | null;
  /** Os nomes dos botões clicados, em ordem, até a violação (inclusive). */
  readonly actions: readonly string[];
  readonly finished: boolean;
  /** Em qual passo a violação apareceu (0 = antes de qualquer clique). */
  readonly step: number;
  /** O deadline estourou antes de a partida terminar nem achar violação (não é "sem violação"). */
  readonly expired: boolean;
  /** PNG do estado da violação, quando pedido em `RunOptions.screenshot`. */
  readonly screenshot?: Buffer;
}

export interface RunOptions {
  /** Relógio limite (ms epoch): ao estourar, a execução para e não reporta violação. */
  readonly deadline?: number;
  /** Tira um screenshot no primeiro estado de violação (para o artefato da falha). */
  readonly screenshot?: boolean;
}

export const DEFAULT_TIMEOUT_MS = 5_000;

export async function newPlayContext(browser: Browser, v: ViewportSpec): Promise<BrowserContext> {
  const context = await browser.newContext({
    viewport: { width: v.width, height: v.height },
    isMobile: v.mobile,
    hasTouch: v.mobile,
    deviceScaleFactor: v.mobile ? 2 : 1,
    baseURL:
      process.env.E2E_BASE_URL ??
      `http://localhost:${Number(process.env.E2E_APP_PORT ?? 3100) || 3100}`,
    storageState: authStatePath(),
  });
  // Nenhuma espera do harness pode herdar os 30s padrão do Playwright: o alvo some entre
  // um instante e outro e uma espera longa trava o worker sem falha visível.
  context.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
  return context;
}

/** Erros de console e de página desde o início (a invariante "nenhum erro de console"). */
export function watchConsole(page: Page): { errors: string[] } {
  const watch = { errors: [] as string[] };
  page.on("console", (msg) => {
    if (msg.type() === "error") watch.errors.push(`console: ${msg.text().slice(0, 300)}`);
  });
  page.on("pageerror", (err) => watch.errors.push(`pageerror: ${err.message.slice(0, 300)}`));
  return watch;
}

async function candidates(page: Page): Promise<Candidate[]> {
  const raw = await page.evaluate(() => {
    const found: { name: string; inDecision: boolean }[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('button, [role="button"]')) {
      if ((el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true") {
        continue;
      }
      if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      const name = (el.getAttribute("aria-label") ?? el.textContent ?? "")
        .trim()
        .replace(/\s+/g, " ");
      if (name === "") continue;
      found.push({ name, inDecision: el.closest('[data-testid="decision"]') !== null });
    }
    return found;
  });
  const seen = new Set<string>();
  const out: Candidate[] = [];
  for (const { name, inDecision } of raw) {
    const kind = classifyButton(name, inDecision);
    if (kind === null || seen.has(name)) continue;
    seen.add(name);
    out.push({ name, kind });
  }
  return out;
}

const tableMissing = (page: Page): Promise<boolean> =>
  page
    .getByTestId("match-table")
    .count()
    .then((count) => count === 0)
    .catch(() => false);

/** Texto visível da tela de erro que substituiu a mesa (ErrorScreen/GlobalError). */
async function errorScreenText(page: Page): Promise<string> {
  return page
    .evaluate(() => {
      const root = document.querySelector<HTMLElement>(
        '[data-testid="error-boundary"], [data-testid="global-error"]',
      );
      return (root?.innerText ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
    })
    .catch(() => "");
}

/**
 * #1444: quando `match-table` some (render quebrou e caiu na tela de erro), a execução vira a
 * violação própria `crash`, com o texto da tela e o primeiro erro de console capturado.
 */
async function crashViolation(
  page: Page,
  watch: { readonly errors: readonly string[] },
): Promise<Violation | null> {
  if (!(await tableMissing(page))) return null;
  const screen = await errorScreenText(page);
  const firstError = watch.errors[0];
  return {
    kind: "crash",
    detail: `${screen === "" ? "match-table is not on the page" : `error screen: ${screen}`}; ${firstError ?? "no console error"}`,
  };
}

const seqOf = async (page: Page): Promise<string | null> => {
  if (await tableMissing(page)) return null;
  return page
    .getByTestId("match-table")
    .getAttribute("data-seq", { timeout: DEFAULT_TIMEOUT_MS })
    .catch(() => null);
};

async function isFinished(page: Page): Promise<boolean> {
  if (await tableMissing(page)) return false;
  return (
    (await page
      .getByTestId("match-table")
      .getAttribute("data-status", { timeout: DEFAULT_TIMEOUT_MS })
      .catch(() => null)) === "finished"
  );
}

/** Espera a vez do bot passar até haver algo a clicar; `null` se a partida acabou, `[]` se travou. */
async function waitForActions(
  page: Page,
  timeoutMs: number,
  deadline?: number,
): Promise<Candidate[] | null> {
  const until =
    deadline === undefined ? Date.now() + timeoutMs : Math.min(Date.now() + timeoutMs, deadline);
  for (;;) {
    if (await tableMissing(page)) return [];
    if (await isFinished(page)) return null;
    const found = await candidates(page);
    if (found.length > 0) return found;
    if (Date.now() >= until) return [];
    await page.waitForTimeout(80);
  }
}

/**
 * Primeiro ponto de uma grade 7x7 (como a invariante) que realmente recebe o clique no
 * elemento. O centro pode estar coberto por outra carta/etiqueta e ainda sobrar uma faixa
 * clicável (#844x390 Recruit em leque); devolve null quando nenhum ponto alcança o alvo.
 */
async function reachablePoint(button: Locator): Promise<{ x: number; y: number } | null> {
  return button
    .evaluate(
      (el) => {
        const N = 7;
        const r = el.getBoundingClientRect();
        const left = Math.max(r.left, 0);
        const top = Math.max(r.top, 0);
        const right = Math.min(r.right, window.innerWidth);
        const bottom = Math.min(r.bottom, window.innerHeight);
        if (right - left < 2 || bottom - top < 2) return null;
        const points: { x: number; y: number; d: number }[] = [];
        for (let i = 0; i < N; i++) {
          for (let j = 0; j < N; j++) {
            const x = left + ((i + 0.5) / N) * (right - left);
            const y = top + ((j + 0.5) / N) * (bottom - top);
            const hit = document.elementFromPoint(x, y);
            if (hit === null) continue;
            if (!(el.contains(hit) || hit.closest("label")?.contains(el))) continue;
            const dx = x - (r.left + r.width / 2);
            const dy = y - (r.top + r.height / 2);
            points.push({ x, y, d: dx * dx + dy * dy });
          }
        }
        if (points.length === 0) return null;
        points.sort((a, b) => a.d - b.d);
        const best = points[0]!;
        const borderLeft = "clientLeft" in el ? el.clientLeft : 0;
        const borderTop = "clientTop" in el ? el.clientTop : 0;
        return { x: best.x - r.left - borderLeft, y: best.y - r.top - borderTop };
      },
      undefined,
      { timeout: 500 },
    )
    .catch(() => null);
}

/**
 * #1525: pagando com runas a fileira se espalha sobre a Base de propósito (#640/#1336, a mesma
 * exceção da invariante "covered"); o Cancel da jogada devolve a carta, então não é defeito.
 */
async function underRuneSpread(button: Locator): Promise<boolean> {
  return button
    .evaluate(
      (el) => {
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return el.closest("[data-spread]") === null && !!hit?.closest("[data-spread]");
      },
      undefined,
      { timeout: 500 },
    )
    .catch(() => false);
}

export async function click(page: Page, name: string): Promise<string | null> {
  // A prévia grande é só um visualizador (fecha com Esc): não deixa ela bloquear a próxima ação.
  const preview = page.locator('[aria-label*="large preview" i]').first();
  if (await preview.isVisible().catch(() => false)) await page.keyboard.press("Escape");
  const matches = page.getByRole("button", { name, exact: true });
  // #1482: duas cartas diferentes podem ter o mesmo nome (uma na Base coberta pelo espalhamento
  // de runas e outra na mão à vista): usa a primeira que recebe o clique, como a pessoa faria.
  let button = matches.first();
  let point: { x: number; y: number } | null = null;
  const count = await matches.count().catch(() => 0);
  for (let index = 0; index < count; index++) {
    const candidate = matches.nth(index);
    const reachable = await reachablePoint(candidate);
    if (reachable !== null) {
      button = candidate;
      point = reachable;
      break;
    }
  }
  try {
    if (point === null) await button.click({ timeout: 2_500 });
    else await button.click({ timeout: 2_500, position: point });
    return null;
  } catch (error) {
    const failure = error;
    // Some entre um instante e outro (a vez do bot rolou): só é falha se o botão continua à vista.
    const stillThere = await button.isVisible().catch(() => false);
    // Com um destino aberto ("Play here"/"Move here") ou uma decisão, a mesa está em modo modal e o
    // overlay cobre o que não é alvo dele: clicar em outra coisa não é um defeito.
    const modal = await page
      .locator(
        '[data-testid="decision"], [role="dialog"], [aria-label*="large preview" i], button:is([aria-label^="Play here"], [aria-label^="Move here"])',
      )
      .first()
      .isVisible()
      .catch(() => false);
    const setupOpen = await page
      .getByRole("button", { name: /^Close setup/i })
      .first()
      .isVisible()
      .catch(() => false);
    if (setupOpen && !/^Close setup/i.test(name)) return null;
    if (await underRuneSpread(button)) return null;
    if (modal && !/^(Confirm|Yes|No|Resolve|Pass|End Turn|Auto pay|Hide|Equip)/.test(name))
      return null;
    return stillThere ? ((failure as Error).message.split("\n")[0] ?? "click failed") : null;
  }
}

async function afterClick(page: Page, before: string | null): Promise<void> {
  const deadline = Date.now() + 500;
  while (Date.now() < deadline && (await seqOf(page)) === before) await page.waitForTimeout(40);
}

/**
 * Joga até `steps` ações (ou a partida acabar). Com `script`, repete exatamente essas ações (as que
 * não estão mais na tela são puladas, o que o encolhimento usa); sem ele, escolhe pelo `mode`.
 */
export async function playRun(
  page: Page,
  config: RunConfig,
  script?: readonly string[],
  options: RunOptions = {},
): Promise<RunResult> {
  const watch = watchConsole(page);
  await startMatch(page, {
    deck: config.deck,
    seed: config.seed,
    skipAnimation: true,
    level: config.level ?? "facil",
  });
  const rng = createRng(config.playSeed);
  const actions: string[] = [];
  const total = script?.length ?? config.steps;
  const expired = () => options.deadline !== undefined && Date.now() >= options.deadline;
  const finish = async (
    violation: Violation | null,
    finished: boolean,
    step: number,
    expired = false,
  ): Promise<RunResult> => {
    let screenshot: Buffer | undefined;
    if (violation !== null && options.screenshot) {
      try {
        screenshot = await page.screenshot({ type: "png" });
      } catch {
        screenshot = undefined;
      }
    }
    return {
      violation,
      actions: [...actions],
      finished,
      step,
      expired,
      ...(screenshot === undefined ? {} : { screenshot }),
    };
  };
  const check = async (): Promise<Violation | null> => {
    const crash = await crashViolation(page, watch);
    if (crash !== null) return crash;
    const found = await checkInvariants(page);
    if (watch.errors.length > 0) found.push({ kind: "console-error", detail: watch.errors[0]! });
    return found[0] ?? null;
  };
  if (expired()) return finish(null, false, 0, true);
  const first = await check();
  if (first) return finish(first, false, 0);
  if (expired()) return finish(null, false, 0, true);
  for (let step = 1; step <= total; step++) {
    if (expired()) return finish(null, false, step - 1, true);
    const found = await waitForActions(page, script ? 4_000 : 15_000, options.deadline);
    if (expired()) return finish(null, false, step - 1, true);
    if (found === null) return finish(null, true, step);
    if (found.length === 0) {
      if (script) {
        const crash = await crashViolation(page, watch);
        if (crash !== null) return finish(crash, false, step);
        continue;
      }
      const stuck = await check();
      return finish(
        stuck ?? {
          kind: "no-action",
          detail: "no button to click for 15s on a match that has not finished",
        },
        false,
        step,
      );
    }
    let name: string | undefined;
    if (script) {
      name = script[step - 1];
      if (!found.some((c) => c.name === name)) continue;
    } else {
      name = pickAction(found, config.mode, rng, actions)?.name;
    }
    if (name === undefined) continue;
    const before = await seqOf(page);
    actions.push(name);
    const blocked = await click(page, name);
    if (blocked !== null) {
      return finish({ kind: "click-blocked", detail: `"${name}": ${blocked}` }, false, step);
    }
    await afterClick(page, before);
    const violation = await check();
    if (violation) return finish(violation, false, step);
  }
  return finish(null, await isFinished(page), total);
}

/** Joga `config` numa janela nova e devolve o resultado; fecha o contexto no fim. */
export async function runOnce(
  browser: Browser,
  config: RunConfig,
  script?: readonly string[],
  options: RunOptions = {},
): Promise<RunResult> {
  if (options.deadline !== undefined && Date.now() >= options.deadline) {
    return { violation: null, actions: [], finished: false, step: 0, expired: true };
  }
  const context = await newPlayContext(browser, config.viewport);
  try {
    return await playRun(await context.newPage(), config, script, options);
  } finally {
    await context.close().catch(() => {});
  }
}
