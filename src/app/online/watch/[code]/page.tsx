import type { Metadata } from "next";
import { requirePageUser } from "@/lib/auth/guard";
import { getSessionAccessToken } from "@/lib/auth/server";
import { OnlineWatch } from "../../online-watch";

export const metadata: Metadata = { title: "Watch room · Riftbound Trainer" };
export const dynamic = "force-dynamic";

export default async function OnlineWatchPage({ params }: { params: Promise<{ code: string }> }) {
  await requirePageUser("/online/watch");
  const { code } = await params;
  const authToken = (await getSessionAccessToken()) ?? undefined;
  return <OnlineWatch code={decodeURIComponent(code).toUpperCase()} authToken={authToken} />;
}
