import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { formatDeckText, STARTER_DECKS } from "../../src/lib/sim/cards";
import { openSetup } from "./helpers";

// A 1x1 PNG answers the Next image optimizer, so no spec touches the network.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLjDgAAAABJRU5ErkJggg==",
  "base64",
);

const annie = STARTER_DECKS[0]!;

/** Portuguese UI words that must never appear in the English interface. */
const PORTUGUESE =
  /\b(não|você|cartas|baralho|jogar|jogador|monte|salvar|criar|excluir|voltar|procurar|filtros|carregando|erro|início|próximo|anterior|todas|todos|escolha|selecione|apagar|editar|copiar|sair|entrar|ganhar|perder|feiticeiro|unidade|exército|mão|turno|runa|runas|pontos|vitória|derrota|empate|oponente|reino|campo|batalha|sincronizar|enviado|salvo|rascunho|importar|exportar|adicionar|remover|confirmar|cancelar|sim|fechar|abrir|ajuda|prática|praticar|partida|partidas|histórico|conta|convidado|biblioteca|arquivo|construir|carta)\b/gi;

const isMobile = (testInfo: TestInfo) => testInfo.project.name === "mobile";

interface PageIssues {
  overflow: number;
  clipped: string[];
  targets: string[];
  contrast: string[];
  primaries: number;
  rawTokens: string[];
  portuguese: string[];
}

async function pageIssues(page: Page, mobile: boolean): Promise<PageIssues> {
  return page.evaluate(
    ({ mobile, ptSource, ptFlags }) => {
      const visible = (el: Element) => {
        const s = getComputedStyle(el);
        if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) === 0)
          return false;
        if (s.clipPath.includes("inset(50%)")) return false;
        const r = el.getBoundingClientRect();
        return r.width > 1 && r.height > 1;
      };
      const labelOf = (el: Element) =>
        (el.getAttribute("aria-label") || el.getAttribute("title") || el.textContent || el.tagName)
          .trim()
          .replace(/\s+/g, " ")
          .slice(0, 60);
      const issues: PageIssues = {
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        clipped: [],
        targets: [],
        contrast: [],
        primaries: 0,
        rawTokens: [],
        portuguese: [],
      };
      const vw = window.innerWidth;
      for (const el of document.querySelectorAll("body *")) {
        if (!visible(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.right > vw + 1 || r.left < -1) {
          let parent = el.parentElement;
          let inScroller = false;
          while (parent) {
            const ps = getComputedStyle(parent);
            if (["auto", "scroll", "hidden", "clip"].includes(ps.overflowX)) {
              inScroller = true;
              break;
            }
            parent = parent.parentElement;
          }
          if (!inScroller) issues.clipped.push(`${labelOf(el)} (${Math.round(r.right)} > ${vw})`);
        }
      }
      for (const el of document.querySelectorAll("h1,h2,h3,h4,p,a,button,label,span,li,td,th")) {
        if (!visible(el)) continue;
        const s = getComputedStyle(el);
        if (s.overflow === "auto" || s.overflowX === "auto" || s.textOverflow === "ellipsis")
          continue;
        if (s.webkitLineClamp && s.webkitLineClamp !== "none") continue;
        if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 && el.children.length === 0)
          issues.clipped.push(`${labelOf(el)} (${el.scrollWidth} > ${el.clientWidth})`);
      }
      if (mobile) {
        for (const el of document.querySelectorAll(
          "a,button,input:not([type=hidden]),select,textarea,[role=button],[role=tab]",
        )) {
          if (!visible(el) || el.closest("[aria-hidden='true']")) continue;
          if (
            el.tagName === "INPUT" &&
            ["checkbox", "radio"].includes((el as HTMLInputElement).type) &&
            el.closest("label")
          )
            continue;
          const r = el.getBoundingClientRect();
          // The phone rails (#504) are 40px pills and 44x40 icons.
          const min = el.closest(
            '[data-testid="board-rail"], [data-testid="board-icons"], [data-testid="match-menu-toggle"]',
          )
            ? 40
            : 44;
          if (r.height < min - 0.5) issues.targets.push(`${labelOf(el)} h=${r.height.toFixed(1)}`);
          if (r.width < min - 0.5 && !["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))
            issues.targets.push(`${labelOf(el)} w=${r.width.toFixed(1)}`);
        }
      }
      const text = document.body.innerText;
      const raw = text.match(/:rb_[a-z0-9_]+:/g);
      if (raw) issues.rawTokens = [...new Set(raw)];
      const pt = text.match(new RegExp(ptSource, ptFlags));
      if (pt) issues.portuguese = [...new Set(pt.map((word) => word.toLowerCase()))];

      for (const el of document.querySelectorAll("a,button,[role=button]")) {
        if (!visible(el)) continue;
        const bg = getComputedStyle(el).backgroundColor;
        if (bg === "rgb(214, 164, 70)" || bg === "rgb(135, 90, 19)") issues.primaries += 1;
      }

      const parse = (value: string) => {
        if (value.startsWith("color(")) {
          const [rgbPart, alphaPart] = value.slice(6, -1).split("/");
          const channels = rgbPart!.trim().split(/\s+/).map(Number);
          return {
            r: channels[0]! * 255,
            g: channels[1]! * 255,
            b: channels[2]! * 255,
            a: alphaPart ? Number(alphaPart) : 1,
          };
        }
        const parts = (value.match(/[\d.]+/g) ?? []).map(Number);
        return { r: parts[0] ?? 0, g: parts[1] ?? 0, b: parts[2] ?? 0, a: parts[3] ?? 1 };
      };
      const value = (channel: { r: number; g: number; b: number }) => {
        const linear = (v: number) => {
          const c = v / 255;
          return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * linear(channel.r) + 0.7152 * linear(channel.g) + 0.0722 * linear(channel.b);
      };
      const bgOf = (el: Element) => {
        const layers: { r: number; g: number; b: number; a: number }[] = [];
        let node: Element | null = el;
        while (node) {
          const layer = parse(getComputedStyle(node).backgroundColor);
          if (layer.a > 0) {
            layers.unshift(layer);
            if (layer.a >= 1) break;
          }
          node = node.parentElement;
        }
        let r = 15,
          g = 23,
          b = 28;
        for (const layer of layers) {
          r = layer.r * layer.a + r * (1 - layer.a);
          g = layer.g * layer.a + g * (1 - layer.a);
          b = layer.b * layer.a + b * (1 - layer.a);
        }
        return { r: Math.round(r), g: Math.round(g), b: Math.round(b) };
      };
      const seen = new Set<string>();
      for (const el of document.querySelectorAll("body *")) {
        if (!visible(el) || el.closest("[disabled],[aria-disabled='true']")) continue;
        const hasText = [...el.childNodes].some(
          (node) => node.nodeType === 3 && node.textContent!.trim().length > 0,
        );
        if (!hasText) continue;
        const style = getComputedStyle(el);
        const fg = parse(style.color);
        const bg = bgOf(el);
        const composed =
          fg.a < 1
            ? {
                r: fg.r * fg.a + bg.r * (1 - fg.a),
                g: fg.g * fg.a + bg.g * (1 - fg.a),
                b: fg.b * fg.a + bg.b * (1 - fg.a),
              }
            : fg;
        const la = value(composed);
        const lb = value(bg);
        const ratio = (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
        const size = parseFloat(style.fontSize);
        const bold = Number(style.fontWeight) >= 700;
        const required = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
        if (ratio < required - 0.02) {
          const key = `${style.color}|${bg.r},${bg.g},${bg.b}|${size}`;
          if (seen.has(key)) continue;
          seen.add(key);
          issues.contrast.push(
            `${labelOf(el)} ${ratio.toFixed(2)} < ${required} (${style.color} on rgb(${bg.r},${bg.g},${bg.b}))`,
          );
        }
      }
      return issues;
    },
    { mobile, ptSource: PORTUGUESE.source, ptFlags: PORTUGUESE.flags },
  );
}

async function expectClean(page: Page, testInfo: TestInfo, label: string) {
  const issues = await pageIssues(page, isMobile(testInfo));
  expect(issues.overflow, `${label}: horizontal overflow`).toBeLessThanOrEqual(0);
  expect(issues.clipped, `${label}: clipped or overflowing content`).toEqual([]);
  expect(issues.targets, `${label}: touch targets below 44px`).toEqual([]);
  expect(issues.contrast, `${label}: contrast below WCAG AA`).toEqual([]);
  expect(issues.primaries, `${label}: more than one gold primary button`).toBeLessThanOrEqual(1);
  expect(issues.rawTokens, `${label}: raw :rb_ tokens in UI`).toEqual([]);
  expect(issues.portuguese, `${label}: Portuguese copy in UI`).toEqual([]);
}

async function expectNoFixedOverlap(page: Page, testInfo: TestInfo, label: string) {
  const top = await page.evaluate(() => {
    const header = document.querySelector('[data-testid="site-header"]');
    const main = document.querySelector("#main-content");
    if (!header || !main) return null;
    return main.getBoundingClientRect().top - header.getBoundingClientRect().bottom;
  });
  if (top !== null)
    expect(top, `${label}: sticky header covers main content`).toBeGreaterThanOrEqual(-1);
  if (!isMobile(testInfo)) return;
  await page.evaluate(() => window.scrollTo(0, 1e9));
  await page.waitForTimeout(120);
  await page.evaluate(() => window.scrollTo(0, 1e9));
  await page.waitForTimeout(120);
  const covered = await page.evaluate(() => {
    const tab = document.querySelector('[data-testid="mobile-tab-bar"]');
    const footer = document.querySelector('[data-testid="site-footer"]');
    if (!tab || !footer) return 0;
    const tabTop = tab.getBoundingClientRect().top;
    const content = [...footer.querySelectorAll("a,p")].filter((el) => {
      const s = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return s.display !== "none" && r.width > 0 && r.height > 0;
    });
    return Math.max(0, ...content.map((el) => el.getBoundingClientRect().bottom - tabTop));
  });
  expect(covered, `${label}: mobile tab bar covers footer content`).toBeLessThanOrEqual(1);
  await page.evaluate(() => window.scrollTo(0, 0));
}

async function setTheme(page: Page, theme: "dark" | "light") {
  await page.evaluate((next) => document.documentElement.setAttribute("data-theme", next), theme);
  await page.waitForTimeout(260);
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

test("all routes pass visual QA in dark and light without overflow or off-palette states", async ({
  page,
}, testInfo) => {
  const routes = [
    "/",
    "/play",
    "/cards",
    "/decks",
    "/decks/new",
    "/decks/import",
    "/practice?seed=1&setup=auto",
    "/practice?scenario=main-three-runes",
    "/decks/00000000-0000-4000-8000-000000000000",
    "/login",
  ];
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  for (const route of routes) {
    await page.goto(route, { waitUntil: "networkidle" });
    await expectClean(page, testInfo, `${route} dark`);
    await setTheme(page, "light");
    await expectClean(page, testInfo, `${route} light`);
    await setTheme(page, "dark");
    await expectNoFixedOverlap(page, testInfo, route);
  }
  expect(errors, "console errors while auditing routes").toEqual([]);
});

test("expanded states keep the same visual rules", async ({ page }, testInfo) => {
  const check = async (label: string) => {
    await expectClean(page, testInfo, `${label} dark`);
    await setTheme(page, "light");
    await expectClean(page, testInfo, `${label} light`);
    await setTheme(page, "dark");
  };

  await page.goto("/cards?q=Annie", { waitUntil: "networkidle" });
  if (isMobile(testInfo)) await page.getByRole("button", { name: /^Filters/ }).click();
  await check("/cards filtered");
  const previewTrigger = page
    .getByTestId("card-tile")
    .first()
    .getByRole("button", { name: /^Preview/ });
  await previewTrigger.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await check("/cards preview dialog");
  await page.keyboard.press("Escape");

  await page.goto("/decks/new", { waitUntil: "networkidle" });
  await page.getByTestId("legend-select").selectOption({ index: 1 });
  await page.getByTestId("champion-select").selectOption({ index: 1 });
  await expect(page.getByTestId("catalog").getByTestId("card-tile").first()).toBeVisible();
  await check("/decks/new catalog");

  await page.goto("/decks/import", { waitUntil: "networkidle" });
  await page.getByTestId("import-text").fill(formatDeckText(annie));
  await expect(page.getByTestId("import-status")).toHaveText("Legal deck");
  await check("/decks/import preview");

  await page.goto("/practice?seed=1&vs=hotseat", { waitUntil: "networkidle" });
  await openSetup(page);
  await check("/practice hotseat setup");
});

test("the saved deck editor passes visual QA in dark and light", async ({ page }, testInfo) => {
  await page.goto("/decks/import", { waitUntil: "networkidle" });
  await page.getByTestId("import-text").fill(formatDeckText(annie));
  await page
    .getByLabel("Deck name")
    .fill(`Visual QA ${Date.now()}-${Math.floor(Math.random() * 1e6)}`);
  await page.getByRole("button", { name: "Save deck" }).click();

  const unavailable = page.getByTestId("import-unavailable");
  const outcome = await Promise.race([
    unavailable.waitFor({ state: "visible" }).then(() => "unavailable" as const),
    page
      .waitForURL(/\/decks\/(?!import|new)[\w/-]+/, { timeout: 10_000 })
      .then(() => "saved" as const),
  ]).catch(() => "saved" as const);
  if (outcome === "unavailable") {
    await page.getByRole("button", { name: "Save draft locally" }).click();
  }
  await expect(page).toHaveURL(/\/decks\/(local\/)?[\w-]+(?:\?.*)?$/);
  await expect(page.getByTestId("deck-editor")).toBeVisible();

  await expectClean(page, testInfo, "/decks/[id] dark");
  await setTheme(page, "light");
  await expectClean(page, testInfo, "/decks/[id] light");
  await setTheme(page, "dark");

  const deleteButton = page.getByRole("button", { name: "Delete deck" });
  if (await deleteButton.isVisible()) {
    await deleteButton.click();
    await page.getByRole("button", { name: "Confirm delete" }).click();
    await expect(page).toHaveURL(/\/decks$/);
  }
});
