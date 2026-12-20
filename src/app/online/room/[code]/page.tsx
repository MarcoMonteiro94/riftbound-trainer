import type { Metadata } from "next";
import { requirePageUser } from "@/lib/auth/guard";
import { loadDeckCatalog } from "@/app/play/deck-catalog";
import { getOwnerId, getSessionAccessToken } from "@/lib/auth/server";
import { getViewer } from "@/lib/auth/profile";
import { DEFAULT_SEAT_COSMETICS, normalizeSeatCosmetics } from "@/lib/cosmetics";
import { OnlineRoom } from "../online-room";
import { onlineDeckOptions } from "../../online-decks";

export const metadata: Metadata = { title: "Online room · Riftbound Trainer" };
export const dynamic = "force-dynamic";

export default async function OnlineRoomPage({ params }: { params: Promise<{ code: string }> }) {
  await requirePageUser("/online/room");
  const authToken = (await getSessionAccessToken()) ?? undefined;
  const { code } = await params;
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
    <OnlineRoom
      code={decodeURIComponent(code).toUpperCase()}
      decks={options}
      seatCosmetics={seatCosmetics}
      authToken={authToken}
    />
  );
}
