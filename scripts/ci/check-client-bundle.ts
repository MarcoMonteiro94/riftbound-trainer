/**
 * Falha se o JavaScript público do build entregar que personas existem (#1370):
 * nenhum arquivo de `.next/static` pode conter a palavra, no nome ou no conteúdo.
 * Roda depois do `next build` (`pnpm check:bundle`).
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const FORBIDDEN = /persona/i;

/** Caminhos (relativos a `root`) que citam o termo proibido, em ordem. */
export function findLeaks(root: string): string[] {
  if (!existsSync(root)) throw new Error(`${root} not found: run the build first.`);
  return readdirSync(root, { recursive: true, encoding: "utf8" })
    .map((file) => file.split(path.sep).join("/"))
    .filter((file) => {
      const full = path.join(root, file);
      if (!statSync(full).isFile()) return false;
      return FORBIDDEN.test(file) || FORBIDDEN.test(readFileSync(full, "latin1"));
    })
    .sort();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const leaks = findLeaks(".next/static");
  if (leaks.length > 0) {
    console.error(`Public bundle matches ${FORBIDDEN}:\n${leaks.join("\n")}`);
    process.exit(1);
  }
  console.log("Public bundle is clean.");
}
