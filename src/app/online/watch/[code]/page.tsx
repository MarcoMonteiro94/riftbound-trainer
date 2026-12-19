import type { Metadata } from "next";
import { OnlineWatch } from "../../online-watch";

export const metadata: Metadata = { title: "Watch room · Riftbound Trainer" };
export const dynamic = "force-dynamic";

export default async function OnlineWatchPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <OnlineWatch code={decodeURIComponent(code).toUpperCase()} />;
}
