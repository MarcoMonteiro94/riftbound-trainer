import type { Metadata } from "next";
import { canUseBetaFeatures } from "@/lib/auth/beta";
import { requirePageUser } from "@/lib/auth/guard";
import { loadDeckCatalog } from "@/app/play/deck-catalog";
import { getOwnerId, getSessionAccessToken } from "@/lib/auth/server";
import { getViewer } from "@/lib/auth/profile";
import { displayNameForAccount } from "@/lib/auth/user-metadata";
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
  const user = await requirePageUser("/online");
  const betaAccess = canUseBetaFeatures(user);
  const viewer = await getViewer();
  const authToken = (await getSessionAccessToken()) ?? undefined;
  const params = await searchParams;
  const seed = typeof params.seed === "string" ? params.seed : undefined;
  const notice = typeof params.notice === "string" ? params.notice : undefined;
  const mode = typeof params.mode === "string" ? params.mode : undefined;
  const { decks } = await loadDeckCatalog(await getOwnerId());
  const options = onlineDeckOptions(decks);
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
  const displayName = displayNameForAccount({
    profileName: viewer?.profile?.displayName,
    userName: viewer?.user.displayName,
    email: viewer?.user.email,
  });
  return (
    <OnlineHub
      seedParam={seed}
      noticeParam={notice}
      decks={options}
      modeParam={mode}
      seatCosmetics={seatCosmetics}
      account={{ kind: "signed-in", name: displayName }}
      accountId={user.id}
      authToken={authToken}
      betaAccess={betaAccess}
    />
  );
}
