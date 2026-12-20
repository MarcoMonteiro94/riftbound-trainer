/**
 * Craft audit da implementação da Opção B — Spotlight (#988).
 *
 * Sobe um servidor online em memória, joga uma partida real (seed 7, Annie ×
 * Garen) com dois contextos + espectador e, em desktop 1440x900, mobile
 * 390x844 e paisagem 844x390 (dark e light), mede por texto: scroll da página,
 * clipping de texto nas superfícies de foco, sobreposição de chip/hero sobre
 * cartas/controles, alvos de som < 44px e contraste AA dos tokens. Salva as
 * capturas "depois" em `screenshots/implemented/` (os "antes" são
 * `screenshots/option-b/`) e o resultado em `evidence/implemented-audit.json`.
 *
 * Uso: `pnpm build && pnpm start --port 3100` noutro terminal, depois
 * `node factory/proposals/focus-cue/tools/audit-implemented.mjs`.
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const ROOT = process.cwd();
const BASE = (process.env.E2E_BASE_URL ?? "http://localhost:3100").replace(/\/+$/, "");
const PORT = Number(process.env.ONLINE_AUDIT_PORT ?? 3012) || 3012;
const OUT_SHOTS = path.join(ROOT, "factory/proposals/focus-cue/screenshots/implemented");
const OUT_AUDIT = path.join(ROOT, "factory/proposals/focus-cue/evidence/implemented-audit.json");

const visible = (locator) => locator.isVisible().catch(() => false);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function startServer() {
  const child = spawn(path.join(ROOT, "node_modules/.bin/tsx"), ["src/server/online/main.ts"], {
    cwd: ROOT,
    env: {
      ...process.env,
      ONLINE_PORT: String(PORT),
      ONLINE_HOST: "127.0.0.1",
      ONLINE_STORE: "memory",
    },
    stdio: "ignore",
  });
  const deadline = Date.now() + 20_000;
  for (;;) {
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}/health`);
      if (response.ok) break;
    } catch {
      // not listening yet
    }
    if (Date.now() > deadline) throw new Error("online server did not become healthy");
    await sleep(100);
  }
  return async () => {
    if (child.exitCode !== null) return;
    await new Promise((resolve) => {
      const timer = setTimeout(() => child.kill("SIGKILL"), 3_000);
      child.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
      child.kill("SIGTERM");
    });
  };
}

async function passSetup(pageA, pageB) {
  for (let step = 0; step < 80; step += 1) {
    const inPlay = (page) => visible(page.locator("header").getByText(/^Turn \d/));
    if ((await inPlay(pageA)) && (await inPlay(pageB))) return;
    for (const page of [pageA, pageB]) {
      const pick = page.getByTestId("battlefield-pick");
      if (await visible(pick)) await pick.locator("[data-battlefield-index]").first().click();
      const toss = page.getByTestId("turn-order-pick");
      if (await visible(toss)) await toss.getByRole("button", { name: "Go second" }).click();
      const mulligan = page.getByTestId("mulligan");
      if (await visible(mulligan))
        await mulligan.getByRole("button", { name: "Keep hand" }).click();
      const ready = page.getByTestId("ready-to-start");
      if (await visible(ready)) {
        const start = ready.getByRole("button", { name: "Start game" });
        if (await visible(start)) await start.click();
      }
    }
    await pageA.waitForTimeout(120);
  }
  throw new Error("setup did not finish");
}

async function playFromHand(page, name) {
  const card = page
    .getByRole("list", { name: "Cards in your hand" })
    .getByRole("button", { name: new RegExp(`^Select ${name},`) })
    .first();
  await card.click();
  await sleep(200);
  const here = page.getByRole("button", { name: /^Play here:/ });
  for (let index = 0; index < (await here.count()); index += 1) {
    const button = here.nth(index);
    if ((await button.isVisible().catch(() => false)) && (await button.isEnabled())) {
      await button.click();
      await sleep(150);
      break;
    }
  }
  const confirm = page.getByRole("button", { name: "Confirm play" });
  if ((await confirm.isVisible().catch(() => false)) && (await confirm.isEnabled())) {
    await confirm.click();
    return;
  }
  const auto = page.getByRole("button", { name: `Auto pay for ${name}` });
  if (await auto.isVisible().catch(() => false)) await auto.click();
}

async function auditInPage(page, spectator, theme) {
  return page.evaluate(
    ({ isSpectator, themeName }) => {
      document.documentElement.dataset.theme = themeName;
      const root = document.querySelector(
        isSpectator ? '[data-testid="online-watch"]' : '[data-testid="match-table"]',
      );
      if (root === null) return { error: "missing root" };
      const shown = (el) => {
        if (el === null) return false;
        const rect = el.getBoundingClientRect();
        return (
          rect.width > 0 && rect.height > 0 && el.checkVisibility({ checkVisibilityCSS: true })
        );
      };
      const box = (el) => {
        if (el === null) return null;
        const rect = el.getBoundingClientRect();
        return {
          x: Math.round(rect.x),
          y: Math.round(rect.y),
          w: Math.round(rect.width),
          h: Math.round(rect.height),
        };
      };
      const chip = root.querySelector('[data-testid="spotlight-chip"]');
      const hero = root.querySelector(
        isSpectator
          ? '[data-testid="spectator-focus-hero"]'
          : '[data-testid="online-priority-notice"]',
      );
      const sound = root.querySelector('[data-testid="cue-settings-toggle"]');
      const clipped = [];
      for (const [name, surface] of [
        ["chip", chip],
        ["hero", hero],
      ]) {
        if (!shown(surface)) continue;
        for (const leaf of surface.querySelectorAll("h2, p, span")) {
          if (leaf.children.length > 0 || (leaf.textContent ?? "").trim() === "") continue;
          if (
            leaf.scrollWidth > leaf.clientWidth + 1 ||
            leaf.scrollHeight > leaf.clientHeight + 1
          ) {
            clipped.push(`${name}: ${(leaf.textContent ?? "").trim().slice(0, 40)}`);
          }
        }
      }
      const protectedEls = [
        '[data-area="hand"] button',
        '[data-area="hand"] [role="img"]',
        '[data-area="battlefields"] [data-testid="card"]',
        '[data-testid="chain-action"]',
        '[data-testid="decision"] button',
        '[data-testid="match-header"] button',
        '[data-testid="match-header"] a',
        '[data-testid="spectator-header"] button',
        '[data-testid="spectator-header"] a',
      ].flatMap((selector) => [...root.querySelectorAll(selector)]);
      const overlaps = [];
      for (const [name, surface] of [
        ["chip", chip],
        ["hero", hero],
      ]) {
        if (!shown(surface)) continue;
        const sr = surface.getBoundingClientRect();
        for (const element of protectedEls) {
          if (!element.checkVisibility({ checkVisibilityCSS: true })) continue;
          if (element.contains(surface) || surface.contains(element)) continue;
          const rect = element.getBoundingClientRect();
          if (rect.width < 1 || rect.height < 1) continue;
          const overlapX = Math.min(sr.right, rect.right) - Math.max(sr.left, rect.left);
          const overlapY = Math.min(sr.bottom, rect.bottom) - Math.max(sr.top, rect.top);
          if (overlapX > 2 && overlapY > 2) {
            overlaps.push(
              `${name} covers ${
                element.getAttribute("data-testid") ??
                element.getAttribute("aria-label") ??
                element.textContent?.trim().slice(0, 24)
              }`,
            );
          }
        }
      }
      const doc = document.scrollingElement;
      return {
        theme: themeName,
        scroll: { sw: doc.scrollWidth, sh: doc.scrollHeight, iw: innerWidth, ih: innerHeight },
        chip: {
          visible: shown(chip),
          box: box(chip),
          status: chip?.getAttribute("data-status"),
          you: chip?.getAttribute("data-you"),
          text: (chip?.textContent ?? "").trim(),
        },
        hero: { visible: shown(hero), box: box(hero) },
        sound: shown(sound) ? box(sound) : null,
        clipped,
        overlaps,
        activeSides: [...root.querySelectorAll('[data-area="you"], [data-area="opponent"]')].map(
          (el) => `${el.getAttribute("data-area")}:${el.getAttribute("data-active")}`,
        ),
      };
    },
    { isSpectator: spectator, themeName: theme },
  );
}

function tokenContrast() {
  const css = fs.readFileSync(path.join(ROOT, "src/app/tokens.css"), "utf8");
  const decls = (selector) => {
    const out = {};
    const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
    for (const [, sel = "", body = ""] of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!selector.test(sel.trim())) continue;
      for (const [, name = "", value = ""] of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
        out[name] = value.trim();
      }
    }
    return out;
  };
  const parse = (hex) => {
    let value = hex.replace("#", "");
    if (value.length === 6) value += "ff";
    return [
      parseInt(value.slice(0, 2), 16),
      parseInt(value.slice(2, 4), 16),
      parseInt(value.slice(4, 6), 16),
      parseInt(value.slice(6, 8), 16) / 255,
    ];
  };
  const composite = (fg, bg) =>
    [0, 1, 2].map((index) => Math.round(fg[index] * fg[3] + bg[index] * (1 - fg[3])));
  const luminance = ([r, g, b]) => {
    const channel = (value) => {
      const normalized = value / 255;
      return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  };
  const contrast = (a, b) => {
    const la = luminance(a);
    const lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  };
  const result = {};
  for (const [name, tokens] of [
    ["dark", decls(/^:root,\s*\[data-theme="dark"\]$/)],
    ["light", decls(/^\[data-theme="light"\]$/)],
  ]) {
    const color = (token) => parse(tokens[token]);
    const bg = color("--color-bg");
    const surface = color("--color-surface");
    const fill1 = color("--color-fill-1");
    const bgDeep = color("--color-bg-deep");
    const primary = color("--color-primary");
    const soft = color("--color-primary-soft");
    const text = color("--color-text");
    const muted = color("--color-text-muted");
    const softSurface = composite(soft, surface);
    const softBg = composite(soft, bg);
    const pairs = [
      ["your chip/hero title", primary, softSurface],
      ["your chip/hero title (mobile header)", primary, softBg],
      ["your chip sub", muted, softSurface],
      ["your chip sub (mobile header)", muted, softBg],
      ["your hero detail", muted, softSurface],
      ["waiting chip title", text, fill1],
      ["waiting chip sub", muted, fill1],
      ["waiting hero detail", muted, surface],
      ["plate active task", text, bgDeep],
      ["plate inactive task", muted, bgDeep],
    ];
    result[name] = Object.fromEntries(
      pairs.map(([label, fg, background]) => [label, Number(contrast(fg, background).toFixed(2))]),
    );
  }
  return result;
}

async function main() {
  fs.mkdirSync(OUT_SHOTS, { recursive: true });
  const stopServer = await startServer();
  const browser = await chromium.launch();
  const context = async (viewport = { width: 1440, height: 900 }) => {
    const created = await browser.newContext({ viewport });
    await created.addInitScript((wsUrl) => {
      window.__RIFTBOUND_ONLINE_WS_URL__ = wsUrl;
    }, `ws://127.0.0.1:${PORT}/ws`);
    return created;
  };
  const ctxA = await context();
  const ctxB = await context();
  const ctxC = await context();
  const A = await ctxA.newPage();
  const B = await ctxB.newPage();
  const C = await ctxC.newPage();
  try {
    await A.goto(`${BASE}/online?seed=7`);
    await A.getByTestId("online-create-name").fill("Ana");
    await A.getByTestId("online-create").click();
    await A.waitForURL(/\/online\/room\//);
    const code = (await A.getByTestId("online-room-code").textContent()).trim();
    await B.goto(`${BASE}/online`);
    await B.getByTestId("online-join-name").fill("Bia");
    await B.getByTestId("online-join-code").fill(code);
    await B.getByTestId("online-join").click();
    await B.waitForURL(new RegExp(`${code}$`));
    await C.goto(`${BASE}/online/watch/${code}`);
    await A.getByTestId("online-deck-select").selectOption("starter:annie");
    await B.getByTestId("online-deck-select").selectOption("starter:garen");
    await A.getByTestId("online-ready").click();
    await B.getByTestId("online-ready").click();
    await A.getByTestId("match-table").waitFor();
    await B.getByTestId("match-table").waitFor();
    await C.getByTestId("spectator-table").waitFor();
    await passSetup(A, B);
    await sleep(450);

    const viewports = [
      { name: "desktop-1440", width: 1440, height: 900 },
      { name: "mobile-390", width: 390, height: 844 },
      { name: "landscape-844", width: 844, height: 390 },
    ];
    const desktop = viewports[0];
    const metrics = [];
    const setViewport = async (viewport) => {
      for (const page of [A, B, C]) {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
      }
      await sleep(320);
    };
    const auditViewport = async (label, viewport) => {
      await setViewport(viewport);
      for (const [role, page, spectator] of [
        ["p1", A, false],
        ["p2", B, false],
        ["spectator", C, true],
      ]) {
        for (const theme of ["dark", "light"]) {
          metrics.push({
            label,
            viewport: viewport.name,
            role,
            ...(await auditInPage(page, spectator, theme)),
          });
        }
        await auditInPage(page, spectator, "dark");
      }
    };
    const shot = async (viewport, file) => {
      await setViewport(viewport);
      await auditInPage(A, false, "dark");
      await A.screenshot({ path: path.join(OUT_SHOTS, file) });
    };

    await setViewport(desktop);
    await auditViewport("turn", desktop);
    await B.screenshot({ path: path.join(OUT_SHOTS, "desktop-1440-waiting.png") });

    await playFromHand(A, "Traveling Merchant");
    await A.getByRole("button", { name: /^End Turn/ }).click();
    await A.getByTestId("decision").waitFor();
    await sleep(450);
    await shot(desktop, "desktop-1440-decision.png");
    await shot(viewports[1], "mobile-390-decision.png");
    await shot(viewports[2], "landscape-844-decision.png");
    await auditViewport("decision", viewports[1]);
    await auditViewport("decision", viewports[2]);
    await auditViewport("decision", desktop);

    await setViewport(desktop);
    await A.getByRole("button", { name: "More: Fury Rune" }).click();
    await A.getByTestId("decision").getByRole("button", { name: "Confirm", exact: true }).click();
    await sleep(450);
    await shot(desktop, "desktop-1440-priority.png");
    await shot(viewports[1], "mobile-390-priority.png");
    await shot(viewports[2], "landscape-844-priority.png");
    await auditViewport("priority", viewports[1]);
    await auditViewport("priority", viewports[2]);
    await auditViewport("priority", desktop);

    await setViewport(desktop);
    await A.getByTestId("cue-settings-toggle").click();
    await A.getByTestId("cue-settings-dialog").waitFor();
    await sleep(150);
    const dialog = await A.evaluate(() => {
      const element = document.querySelector('[data-testid="cue-settings-dialog"]');
      const rect = element.getBoundingClientRect();
      const controls = [...element.querySelectorAll("button, input")]
        .filter((control) => control.checkVisibility({ checkVisibilityCSS: true }))
        .map((control) => {
          const box = control.getBoundingClientRect();
          return {
            id:
              control.getAttribute("data-testid") ??
              control.getAttribute("data-cue") ??
              control.getAttribute("aria-label") ??
              (control.textContent ?? "").trim().slice(0, 20),
            w: Math.round(box.width),
            h: Math.round(box.height),
          };
        });
      return {
        box: {
          x: Math.round(rect.x),
          y: Math.round(rect.y),
          w: Math.round(rect.width),
          h: Math.round(rect.height),
        },
        controlsUnder44: controls.filter((control) => control.w < 44 || control.h < 44),
        scroll: {
          sw: document.scrollingElement.scrollWidth,
          sh: document.scrollingElement.scrollHeight,
          iw: innerWidth,
          ih: innerHeight,
        },
      };
    });
    await A.screenshot({ path: path.join(OUT_SHOTS, "desktop-1440-sound-settings.png") });
    await A.keyboard.press("Escape");

    const contrast = tokenContrast();
    const problems = metrics.flatMap((entry) => {
      const out = [];
      if (entry.scroll.sw > entry.scroll.iw)
        out.push(
          `${entry.label}/${entry.viewport}/${entry.role}/${entry.theme}: horizontal scroll`,
        );
      if (entry.scroll.sh > entry.scroll.ih)
        out.push(`${entry.label}/${entry.viewport}/${entry.role}/${entry.theme}: vertical scroll`);
      if (!entry.chip.visible)
        out.push(`${entry.label}/${entry.viewport}/${entry.role}/${entry.theme}: chip hidden`);
      for (const clip of entry.clipped)
        out.push(`${entry.label}/${entry.viewport}/${entry.role}/${entry.theme}: clipped ${clip}`);
      for (const overlap of entry.overlaps)
        out.push(`${entry.label}/${entry.viewport}/${entry.role}/${entry.theme}: ${overlap}`);
      if (entry.sound && (entry.sound.w < 44 || entry.sound.h < 44))
        out.push(`${entry.label}/${entry.viewport}/${entry.role}/${entry.theme}: sound < 44px`);
      return out;
    });
    for (const control of dialog.controlsUnder44)
      problems.push(`dialog control < 44: ${control.id}`);
    for (const [theme, pairs] of Object.entries(contrast)) {
      for (const [pair, value] of Object.entries(pairs)) {
        if (value < 4.5) problems.push(`${theme} contrast ${pair} = ${value}`);
      }
    }
    const report = {
      generatedAt: new Date().toISOString(),
      baseUrl: BASE,
      screenshots: fs
        .readdirSync(OUT_SHOTS)
        .filter((file) => file.endsWith(".png"))
        .sort()
        .map((file) => path.join("factory/proposals/focus-cue/screenshots/implemented", file)),
      minContrast: Math.min(...Object.values(contrast).flatMap((pairs) => Object.values(pairs))),
      contrast,
      dialog,
      metrics,
      problems,
    };
    fs.writeFileSync(OUT_AUDIT, `${JSON.stringify(report, null, 2)}\n`);
    console.log(
      JSON.stringify(
        {
          screenshots: report.screenshots.length,
          minContrast: report.minContrast,
          problems,
          dialog,
        },
        null,
        2,
      ),
    );
    if (problems.length > 0) process.exitCode = 1;
  } finally {
    await ctxA.close();
    await ctxB.close();
    await ctxC.close();
    await browser.close();
    await stopServer();
  }
}

await main();
