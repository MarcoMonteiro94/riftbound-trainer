import type { Metadata } from "next";
import { PlayHub } from "./play-hub";
import { getOwnerId } from "@/lib/auth/server";
import { loadDeckCatalog } from "./deck-catalog";

export const metadata: Metadata = { title: "Play · Riftbound Trainer" };
export const dynamic = "force-dynamic";

/** `/play`: "Choose your mode" hub; the table itself lives at `/practice`. */
export default async function PlayPage() {
  const { decks, unavailable } = await loadDeckCatalog(await getOwnerId());
  return <PlayHub decks={decks} savedDecksUnavailable={unavailable} />;
}
