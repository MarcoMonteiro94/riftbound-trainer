import type { Metadata } from "next";
import { canUseBetaFeatures } from "@/lib/auth/beta";
import { requirePageUser } from "@/lib/auth/guard";
import { loadDeckCatalog } from "@/app/play/deck-catalog";
import { getOwnerId, getSessionAccessToken } from "@/lib/auth/server";
import { getViewer } from "@/lib/auth/profile";
import { displayNameForAccount } from "@/lib/auth/user-metadata";
import { DEFAULT_SEAT_COSMETICS, normalizeSeatCosmetics } from "@/lib/cosmetics";
import { OnlineRoom } from "../online-room";
import { onlineDeckOptions } from "../../online-decks";

export const metadata: Metadata = { title: "Online room · Riftbound Trainer" };
export const dynamic = "force-dynamic";

export default async function OnlineRoomPage({ params }: { params: Promise<{ code: string }> }) {
  const user = await requirePageUser("/online/room");
  const betaAccess = canUseBetaFeatures(user);
  const authToken = (await getSessionAccessToken()) ?? undefined;
  const { code } = await params;
  const { decks } = await loadDeckCatalog(await getOwnerId());
  const options = onlineDeckOptions(decks);
  const viewer = await getViewer();
  let seatCosmetics = DEFAULT_SEAT_COSMETICS;
  try {
    if (viewer?.premium && viewer.profile) {
      seatCosmetics = normalizeSeatCosmetics({
        playmat: viewer.profile.playmatId,
        cardback: viewer.profile.cardbackId,
      });
    }
  } catch {
    seatCosmetics = DEFAULT_SEAT_COSMETICS;
  }
  const accountName = displayNameForAccount({
    profileName: viewer?.profile?.displayName,
    userName: viewer?.user.displayName,
    email: viewer?.user.email,
  });
  return (
    <OnlineRoom
      code={decodeURIComponent(code).toUpperCase()}
      decks={options}
      seatCosmetics={seatCosmetics}
      authToken={authToken}
      accountId={user.id}
      accountName={accountName}
      betaAccess={betaAccess}
    />
  );
}
