import type { Metadata } from "next";
import { canUseBetaFeatures } from "@/lib/auth/beta";
import { requirePageUser } from "@/lib/auth/guard";
import { loadDeckCatalog } from "@/app/play/deck-catalog";
import { getOwnerId } from "@/lib/auth/server";
import { loadTableAccount } from "@/app/play/play-page-data";
import { PlayScreen } from "@/app/play/play-screen";

export const metadata: Metadata = { title: "Online · Riftbound Trainer" };
export const dynamic = "force-dynamic";

const FRIEND_NOTICES: ReadonlySet<string> = new Set([
  "create-room",
  "room-closed",
  "no-room",
  "room-full",
]);

/** `?seed=<n>` é só para testes e replay; sem ele o servidor sorteia. */
function parseSeed(raw: string | string[] | undefined): number | undefined {
  if (typeof raw !== "string" || !/^\d+$/.test(raw)) return undefined;
  const value = Number(raw);
  return value <= 0xffffffff ? value : undefined;
}

/**
 * `/online`: a mesa do Play no modo Online (#1302). Os links da sala com amigo
 * (`?view=room`, `?notice=`, `?seed=` dos testes) abrem o modo Friend (#1303).
 */
export default async function OnlinePage({
  searchParams,
}: {
  searchParams: Promise<{
    seed?: string | string[];
    notice?: string | string[];
    mode?: string | string[];
    view?: string | string[];
    code?: string | string[];
  }>;
}) {
  const user = await requirePageUser("/online");
  const params = await searchParams;
  const seed = parseSeed(params.seed);
  const notice = typeof params.notice === "string" ? params.notice : undefined;
  const { decks, unavailable } = await loadDeckCatalog(await getOwnerId());
  const table = await loadTableAccount();
  const friend =
    params.seed !== undefined ||
    params.view === "room" ||
    (notice !== undefined && FRIEND_NOTICES.has(notice));
  return (
    <PlayScreen
      {...table}
      route="online"
      initialMode={friend ? "friend" : params.mode === "ranked" ? "ranked" : "casual"}
      notice={notice}
      {...(seed === undefined ? {} : { seed })}
      {...(typeof params.code === "string" ? { roomCode: params.code } : {})}
      decks={decks}
      savedDecksUnavailable={unavailable}
      betaAccess={canUseBetaFeatures(user)}
    />
  );
}
