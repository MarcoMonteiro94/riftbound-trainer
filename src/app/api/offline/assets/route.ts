import { readdir } from "node:fs/promises";
import path from "node:path";

export const dynamic = "force-dynamic";

async function walk(dir: string, prefix: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const relative = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) files.push(...(await walk(path.join(dir, entry.name), relative)));
    else if (/\.(?:js|css|woff2?|png|webp|svg|json|wasm)$/.test(entry.name)) files.push(relative);
  }
  return files;
}

/** The built hashed files under `/_next/static`, so the SW can precache lazy chunks (worker) (#997). */
export async function GET(): Promise<Response> {
  try {
    const files = await walk(path.join(process.cwd(), ".next", "static"), "/_next/static");
    return Response.json(files, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json([]);
  }
}
