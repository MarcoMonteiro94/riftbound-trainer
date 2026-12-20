import type { Metadata } from "next";
import { requirePageUser } from "@/lib/auth/guard";
import Link from "next/link";

export const metadata: Metadata = { title: "Offline · Riftbound Trainer" };

/** Fallback page when a route is not in the offline cache (#997). */
export default async function OfflinePage() {
  await requirePageUser("/offline");
  return (
    <main data-testid="offline-page">
      <p className="overline">Connection</p>
      <h1>You&apos;re offline</h1>
      <p className="muted" style={{ marginBottom: "var(--space-6)", maxWidth: "42rem" }}>
        This page isn&apos;t saved on this device yet. Open Play to practice against the bot, or
        reconnect and try again.
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-3)" }}>
        <Link href="/play" className="btn btn-primary">
          Open Play
        </Link>
        <Link href="/cards" className="btn btn-secondary">
          Card library
        </Link>
        <Link href="/decks" className="btn btn-secondary">
          Decks
        </Link>
      </div>
    </main>
  );
}
