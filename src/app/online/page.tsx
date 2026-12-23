import type { Metadata } from "next";
import { canUseBetaFeatures } from "@/lib/auth/beta";
import { requirePageUser } from "@/lib/auth/guard";
import { loadDeckCatalog } from "@/app/play/deck-catalog";
import { getOwnerId } from "@/lib/auth/server";
import { loadTableAccount } from "@/app/play/play-page-data";
import { PlayScreen } from "@/app/play/play-screen";
import { OnlineHub } from "./online-hub";
import { onlineDeckOptions } from "./online-decks";

export const metadata: Metadata = { title: "Online · Riftbound Trainer" };
export const dynamic = "force-dynamic";

/**
 * `/online`: a mesa do Play no modo Online (#1302). A sala com amigo continua na
 * tela própria até a #1303: `?notice=create-room`, `?view=room` e `?seed=`
 * (só testes).
 */
export default async function OnlinePage({
  searchParams,
}: {
  searchParams: Promise<{
    seed?: string | string[];
    notice?: string | string[];
    mode?: string | string[];
    view?: string | string[];
  }>;
}) {
  const user = await requirePageUser("/online");
  const betaAccess = canUseBetaFeatures(user);
  const params = await searchParams;
  const seed = typeof params.seed === "string" ? params.seed : undefined;
  const notice = typeof params.notice === "string" ? params.notice : undefined;
  const { decks, unavailable } = await loadDeckCatalog(await getOwnerId());
  const table = await loadTableAccount();
  if (seed !== undefined || notice === "create-room" || params.view === "room") {
    return (
      <OnlineHub
        seedParam={seed}
        noticeParam={notice}
        decks={onlineDeckOptions(decks)}
        seatCosmetics={table.account.seatCosmetics}
        account={{ kind: "signed-in", name: table.account.name }}
        accountId={user.id}
        authToken={table.account.authToken}
      />
    );
  }
  return (
    <PlayScreen
      {...table}
      route="online"
      initialMode={params.mode === "ranked" ? "ranked" : "casual"}
      notice={notice}
      decks={decks}
      savedDecksUnavailable={unavailable}
      betaAccess={betaAccess}
    />
  );
}
