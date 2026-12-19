import type { Metadata } from "next";
import { loadDeckCatalog } from "@/app/play/deck-catalog";
import { OnlineRoom } from "../online-room";
import type { OnlineDeckOption } from "../../online-lobby";

export const metadata: Metadata = { title: "Online room · Riftbound Trainer" };
export const dynamic = "force-dynamic";

export default async function OnlineRoomPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const { decks } = await loadDeckCatalog();
  const options: OnlineDeckOption[] = decks
    .filter((deck) => deck.kind === "starter" || deck.kind === "saved")
    .map((deck) => ({
      kind: deck.kind === "starter" ? "starter" : "saved",
      id: deck.id,
      name: deck.name,
      legend: deck.legendName,
      isLegal: deck.isLegal,
    }));
  return <OnlineRoom code={decodeURIComponent(code).toUpperCase()} decks={options} />;
}
