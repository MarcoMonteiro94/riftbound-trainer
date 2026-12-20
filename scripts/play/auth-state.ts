import fs from "node:fs";
import path from "node:path";

/** Storage state da sessão de teste (projeto `auth` do Playwright) para rodar o app logado. */
export function authStatePath(account: "default" | "second" = "default"): string {
  if (process.env.E2E_AUTH_STATE) return process.env.E2E_AUTH_STATE;
  const dir = path.join(process.cwd(), "test-results", ".auth");
  return path.join(dir, account === "second" ? "account-1.json" : "player.json");
}

export function authStateExists(account: "default" | "second" = "default"): boolean {
  return fs.existsSync(authStatePath(account));
}
