import type { Metadata } from "next";
import { loadDeckCatalog } from "@/app/play/deck-catalog";
import { getOwnerId } from "@/lib/auth/server";
import { getViewer } from "@/lib/auth/profile";
import { DEFAULT_SEAT_COSMETICS, normalizeSeatCosmetics } from "@/lib/cosmetics";
import { OnlineHub } from "./online-hub";
import { onlineDeckOptions } from "./online-decks";

export const metadata: Metadata = { title: "Online · Riftbound Trainer" };
export const dynamic = "force-dynamic";

export default async function OnlinePage({
  searchParams,
}: {
  searchParams: Promise<{
    seed?: string | string[];
    notice?: string | string[];
    mode?: string | string[];
  }>;
}) {
  const params = await searchParams;
  const seed = typeof params.seed === "string" ? params.seed : undefined;
  const notice = typeof params.notice === "string" ? params.notice : undefined;
  const mode = typeof params.mode === "string" ? params.mode : undefined;
  const { decks } = await loadDeckCatalog(await getOwnerId());
  const options = onlineDeckOptions(decks);
  let seatCosmetics = DEFAULT_SEAT_COSMETICS;
  try {
    const viewer = await getViewer();
    if (viewer?.premium && viewer.profile) {
      seatCosmetics = normalizeSeatCosmetics({
        playmat: viewer.profile.playmatId,
        cardback: viewer.profile.cardbackId,
      });
    }
  } catch {
    seatCosmetics = DEFAULT_SEAT_COSMETICS;
  }
  return (
    <OnlineHub
      seedParam={seed}
      noticeParam={notice}
      decks={options}
      modeParam={mode}
      seatCosmetics={seatCosmetics}
    />
  );
}
