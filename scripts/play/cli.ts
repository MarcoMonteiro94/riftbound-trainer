/**
 * `pnpm play`: joga uma partida real pela UI (deck e seed fixos, sem estado injetado), executa
 * os passos dados e grava um snapshot (`proof.png` + `snapshot.json`). É o mesmo driver dos E2E.
 *
 *   pnpm play --deck azir --seed 1 --steps "play:Clockwork Keeper,no,end,play:Doran's Shield,equip" \
 *     [--out out/play] [--viewport 1440x900|390x844] [--headed] [--url http://localhost:3100]
 *
 * Passos: play:<carta> · yes · no · equip · end · pass · focus · move:<unidade>><campo> ·
 *         hide:<carta> · facedown:<carta> · target:<nome> · pay:<carta> · ability:<fonte>><texto> ·
 *         click:<botão> · confirm · see:<texto> · snapshot[:<arquivo>]
 * Sai com código 1 se um passo falhar (o snapshot do estado final é gravado mesmo assim).
 */
import { authStateExists, authStatePath } from "./auth-state";
import fs from "node:fs";
import path from "node:path";
import { chromium, expect, type Page } from "@playwright/test";
import {
  activateAbility,
  answer,
  clickButton,
  chooseTarget,
  endTurn,
  equipPopover,
  handCard,
  observe,
  passChain,
  payAndPlay,
  playFromHand,
  startMatch,
} from "./driver";

export type Step = string;

/** Executa um passo da DSL na página. Exportado para os E2E e o teste unitário do parser. */
export async function runStep(page: Page, step: Step): Promise<void> {
  const [verb, ...rest] = step.split(":");
  const arg = rest.join(":");
  switch (verb) {
    case "play":
      return playFromHand(page, arg);
    case "yes":
      return answer(page, true);
    case "no":
      return answer(page, false);
    case "equip":
      return equipPopover(page);
    case "end":
      return endTurn(page);
    case "pass":
      return passChain(page);
    case "focus":
      return void (await page.getByRole("button", { name: "Pass Focus" }).click());
    case "move": {
      const [unit, field] = arg.split(">");
      await page
        .getByRole("button", { name: new RegExp(`^Move ${unit}`) })
        .first()
        .click();
      return void (await page.getByRole("button", { name: `Move here: ${field}` }).click());
    }
    case "hide":
      await handCard(page, arg).click();
      return void (await page.getByRole("button", { name: "Hide card" }).click());
    case "facedown":
      return void (await page
        .getByRole("region", { name: /^Facedown Zone at/ })
        .getByRole("button", { name: new RegExp(`^Select ${arg}`) })
        .click());
    case "ability": {
      const [source, text] = arg.split(">");
      return activateAbility(page, source!, text!);
    }
    case "click":
      return clickButton(page, arg);
    case "confirm":
      return clickButton(page, "Confirm");
    case "see":
      return expect(page.getByText(arg).first()).toBeVisible();
    case "target":
      return chooseTarget(page, arg);
    case "pay":
      return payAndPlay(page, arg);
    case "snapshot":
      return;
    default:
      throw new Error(`Unknown step "${step}"`);
  }
}

export function parseArgs(argv: readonly string[]): Record<string, string | true> {
  const out: Record<string, string | true> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (!a.startsWith("--")) continue;
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) out[a.slice(2)] = true;
    else {
      out[a.slice(2)] = next;
      i++;
    }
  }
  return out;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const deck = String(args.deck ?? "azir");
  const seed = Number(args.seed ?? 1);
  const steps = String(args.steps ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const out = path.resolve(String(args.out ?? "out/play"));
  const [w, h] = String(args.viewport ?? "1440x900")
    .split("x")
    .map(Number);
  const baseURL = String(args.url ?? process.env.E2E_BASE_URL ?? "http://localhost:3100");
  fs.mkdirSync(out, { recursive: true });

  const browser = await chromium.launch({ headless: args.headed !== true });
  const context = await browser.newContext({
    baseURL,
    viewport: { width: w!, height: h! },
    recordVideo: { dir: out, size: { width: w!, height: h! } },
    ...(authStateExists() ? { storageState: authStatePath() } : {}),
  });
  const page = await context.newPage();
  const log: string[] = [];
  let failure: string | null = null;
  try {
    await startMatch(page, { deck, seed });
    log.push(`start deck=${deck} seed=${seed}`);
    for (const step of steps) {
      await runStep(page, step);
      const snap = await observe(page);
      log.push(`${step} -> turn ${snap.turn} seq ${snap.seq} base ${JSON.stringify(snap.base)}`);
      if (step.startsWith("snapshot")) {
        await page.screenshot({ path: path.join(out, step.split(":")[1] ?? "proof.png") });
      }
    }
  } catch (error) {
    failure = error instanceof Error ? error.message : String(error);
    log.push(`FAILED: ${failure}`);
  }
  await page.screenshot({ path: path.join(out, "proof.png") });
  fs.writeFileSync(
    path.join(out, "snapshot.json"),
    JSON.stringify(
      { deck, seed, steps, log, failure, final: await observe(page).catch(() => null) },
      null,
      2,
    ),
  );
  await context.close();
  await browser.close();
  console.log(log.join("\n"));
  console.log(`proof: ${path.join(out, "proof.png")}`);
  process.exit(failure === null ? 0 : 1);
}

if (process.argv[1] && path.basename(process.argv[1]).startsWith("cli")) void main();
