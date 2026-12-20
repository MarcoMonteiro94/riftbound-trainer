import type { Metadata } from "next";
import { loadDeckCatalog } from "@/app/play/deck-catalog";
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
  const params = await searchParams;
  const seed = typeof params.seed === "string" ? params.seed : undefined;
  const notice = typeof params.notice === "string" ? params.notice : undefined;
  const mode = typeof params.mode === "string" ? params.mode : undefined;
  const { decks } = await loadDeckCatalog();
  const options = onlineDeckOptions(decks, { legalOnly: true });
  return <OnlineHub seedParam={seed} noticeParam={notice} decks={options} modeParam={mode} />;
}
