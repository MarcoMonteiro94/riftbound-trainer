"use server";

import { revalidatePath } from "next/cache";
import { getViewer } from "@/lib/auth/profile";
import { getDb } from "@/lib/db";
import { updateCosmetics } from "@/lib/db/profiles";
import { saveCosmeticsHandler, type CosmeticsSaveResult, type CosmeticsViewer } from "./handlers";

/** Salva playmat/card back do próprio usuário; premium checado aqui no servidor. */
export async function saveCosmeticsAction(input: unknown): Promise<CosmeticsSaveResult> {
  let viewer: CosmeticsViewer = null;
  try {
    const current = await getViewer();
    if (current !== null) {
      viewer = { userId: current.user.id, premium: current.premium };
    }
  } catch {
    viewer = null;
  }
  const result = await saveCosmeticsHandler(input, viewer, (userId, cosmetics) =>
    updateCosmetics(getDb(), userId, cosmetics),
  );
  if (result.ok) {
    revalidatePath("/cosmetics");
    revalidatePath("/", "layout");
  }
  return result;
}
