import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requirePageUser } from "@/lib/auth/guard";
import { loginRedirectPath } from "@/lib/auth/routes";
import { getViewer } from "@/lib/auth/profile";
import {
  COSMETICS_ENABLED,
  DEFAULT_CARDBACK_ID,
  DEFAULT_PLAYMAT_ID,
  normalizeSeatCosmetics,
} from "@/lib/cosmetics";
import { getDb } from "@/lib/db";
import { listSavedDecks } from "@/lib/db/decks";
import { readWithDeadline } from "@/lib/db/read";
import { cardArtChoices, findCatalogCard } from "@/lib/sim/cards";
import { CosmeticsScreen } from "./cosmetics-screen";

export const metadata: Metadata = { title: "Cosmetics · Riftbound Trainer" };
export const dynamic = "force-dynamic";

/** `/cosmetics` (You › Cosmetics): Wardrobe da conta (Opção A do craft #1015). */
export default async function CosmeticsPage() {
  if (!COSMETICS_ENABLED) redirect("/");
  await requirePageUser("/cosmetics");
  let viewer = null;
  try {
    viewer = await getViewer();
  } catch {
    viewer = null;
  }
  if (viewer === null) redirect(loginRedirectPath("/cosmetics"));
  const state = viewer.premium ? "premium" : "free";
  const name =
    viewer?.profile?.displayName ??
    viewer?.user.displayName ??
    viewer?.user.email?.split("@")[0] ??
    null;
  const cosmetics = normalizeSeatCosmetics({
    playmat: viewer?.profile?.playmatId ?? DEFAULT_PLAYMAT_ID,
    cardback: viewer?.profile?.cardbackId ?? DEFAULT_CARDBACK_ID,
  });
  const altArtDecks: { id: string; name: string; count: number }[] = [];
  if (state === "premium") {
    try {
      const userId = viewer.user.id;
      const decks = await readWithDeadline(() => listSavedDecks(getDb(), userId), {
        label: "Saved decks",
      });
      for (const deck of decks) {
        const count = Object.keys(deck.cardArts ?? {}).length;
        if (count > 0) altArtDecks.push({ id: deck.id, name: deck.name, count });
      }
    } catch {
      // Sem banco: o resumo de alt art fica sem contagem.
    }
  }
  const sample = findCatalogCard("Vi - Destructive") ?? findCatalogCard("Incinerate");
  const sampleChoices = sample === undefined ? null : cardArtChoices(sample);
  const sampleAltArt =
    sampleChoices === null
      ? null
      : (sampleChoices.alternates[0]?.artUrl ?? sampleChoices.default.artUrl);
  return (
    <main>
      <CosmeticsScreen
        account={state}
        displayName={name}
        email={viewer.user.email}
        initialCosmetics={cosmetics}
        altArtDecks={altArtDecks}
        sampleAltArtUrl={sampleAltArt}
      />
    </main>
  );
}
