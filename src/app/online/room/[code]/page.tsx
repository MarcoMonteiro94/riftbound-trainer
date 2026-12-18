import type { Metadata } from "next";
import { OnlineRoom } from "../online-room";

export const metadata: Metadata = { title: "Online room · Riftbound Trainer" };

export default async function OnlineRoomPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <OnlineRoom code={decodeURIComponent(code).toUpperCase()} />;
}
