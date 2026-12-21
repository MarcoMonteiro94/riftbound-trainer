import path from "node:path";
import { listStaticAssets, offlineAssetsResponse } from "@/lib/offline/assets";

// Gerado no build (prerender) para a lista ir junto do artefato/da função: em produção na
// Vercel o filesystem da função não tem `.next/static` em `process.cwd()` (#1170).
export const dynamic = "force-static";

/** The built hashed files under `/_next/static`, so the SW can precache lazy chunks (worker) (#997). */
export async function GET(): Promise<Response> {
  try {
    const files = await listStaticAssets(path.join(process.cwd(), ".next", "static"));
    return offlineAssetsResponse(files);
  } catch {
    return offlineAssetsResponse([]);
  }
}
