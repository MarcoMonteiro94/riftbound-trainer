/**
 * Procura de seed (#778): imprime a mão inicial de cada seed para um deck, para escolher a seed
 * de um cenário. `pnpm play:hands --deck azir --seeds 1-30 [--need "Doran's Shield,Guardian Angel"]`.
 */
import { authStateExists, authStatePath } from "./auth-state";
import { chromium } from "@playwright/test";
import { handLabels, startMatch } from "./driver";
import { parseArgs } from "./cli";

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const deck = String(args.deck ?? "azir");
  const [from, to] = String(args.seeds ?? "1-20")
    .split("-")
    .map(Number);
  const need = String(args.need ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const baseURL = String(args.url ?? process.env.E2E_BASE_URL ?? "http://localhost:3100");
  const browser = await chromium.launch();
  for (let seed = from!; seed <= (to ?? from!); seed++) {
    const context = await browser.newContext({
      baseURL,
      viewport: { width: 1440, height: 900 },
      ...(authStateExists() ? { storageState: authStatePath() } : {}),
    });
    const page = await context.newPage();
    await startMatch(page, { deck, seed });
    const names = (await handLabels(page)).map((l) => l.replace(/^Select /, "").split(",")[0]!);
    if (need.every((n) => names.includes(n))) console.log(`seed ${seed}: ${names.join(" | ")}`);
    await context.close();
  }
  await browser.close();
}

void main();
