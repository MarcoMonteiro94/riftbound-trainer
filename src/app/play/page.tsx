import type { Metadata } from "next";
import { canUseBetaFeatures } from "@/lib/auth/beta";
import { requirePageUser } from "@/lib/auth/guard";
import { getOwnerId } from "@/lib/auth/server";
import { loadDeckCatalog } from "./deck-catalog";
import { loadTableAccount } from "./play-page-data";
import { PlayScreen } from "./play-screen";

export const metadata: Metadata = { title: "Play · Riftbound Trainer" };
export const dynamic = "force-dynamic";

/** `/play`: the face-to-face table (#1301, search in place #1302); the match lives at `/practice` and `/online`. */
export default async function PlayPage() {
  const user = await requirePageUser("/play");
  const { decks, unavailable } = await loadDeckCatalog(await getOwnerId());
  const table = await loadTableAccount();
  return (
    <PlayScreen
      {...table}
      decks={decks}
      savedDecksUnavailable={unavailable}
      betaAccess={canUseBetaFeatures(user)}
    />
  );
}
