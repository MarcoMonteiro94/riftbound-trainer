import { readdir } from "node:fs/promises";
import path from "node:path";

const ASSET_FILE = /\.(?:js|css|woff2?|png|webp|svg|json|wasm)$/;

/** Arquivos hasheados do build sob `.next/static`, prefixados com `/_next/static` (#997). */
export async function listStaticAssets(
  staticDir: string,
  prefix = "/_next/static",
): Promise<string[]> {
  const entries = await readdir(staticDir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const relative = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      files.push(...(await listStaticAssets(path.join(staticDir, entry.name), relative)));
    } else if (ASSET_FILE.test(entry.name)) {
      files.push(relative);
    }
  }
  return files.sort();
}

export function offlineAssetsResponse(files: string[]): Response {
  return Response.json(files, { headers: { "Cache-Control": "no-store" } });
}
