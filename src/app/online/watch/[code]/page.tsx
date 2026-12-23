import type { Metadata } from "next";
import { isAdminEmail } from "@/lib/admin";
import { LIVE_MATCHES_PATH } from "@/lib/admin-links";
import { requirePageUser } from "@/lib/auth/guard";
import { getSessionAccessToken } from "@/lib/auth/server";
import { OnlineWatch } from "../../online-watch";

export const metadata: Metadata = { title: "Watch room · Riftbound Trainer" };
export const dynamic = "force-dynamic";

export default async function OnlineWatchPage({ params }: { params: Promise<{ code: string }> }) {
  const user = await requirePageUser("/online/watch");
  const { code } = await params;
  const authToken = (await getSessionAccessToken()) ?? undefined;
  // #1362: só o admin recebe o caminho de volta para a lista ao vivo.
  const backLink = isAdminEmail(user.email)
    ? { href: LIVE_MATCHES_PATH, label: "Back to live matches" }
    : undefined;
  return (
    <OnlineWatch
      code={decodeURIComponent(code).toUpperCase()}
      authToken={authToken}
      backLink={backLink}
    />
  );
}
