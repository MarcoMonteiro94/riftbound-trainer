import type { Metadata } from "next";
import { requirePageUser } from "@/lib/auth/guard";
import Link from "next/link";
import { loadDeckCatalog } from "@/app/play/deck-catalog";
import { getOwnerId } from "@/lib/auth/server";
import { placementLabel, tournamentDateLabel } from "@/lib/sim/cards";
import type { PlayDeckView } from "@/app/play/play-decks";
import { DeckSnapshotSync } from "@/components/offline/DeckSnapshotSync";
import { DeckCover, DomainGlyphs, domainList } from "./deck-art";
import { LocalDeckList } from "./local-deck-list";
import { PersistenceNotice } from "./persistence-notice";
import styles from "./decks.module.css";
import { SUPPORT_DECK_MISSING, SUPPORT_READY } from "@/components/cards/support-labels";

export const metadata: Metadata = { title: "Decks · Riftbound Trainer" };
// The list reads the database on every request.
export const dynamic = "force-dynamic";

const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });

const counts = (deck: PlayDeckView) =>
  `${deck.mainCount} main · ${deck.runeCount} runes · ${deck.battlefieldCount} battlefields`;

function DeckRow({ deck }: { readonly deck: PlayDeckView }) {
  const isStarter = deck.kind === "starter";
  const tournament = deck.kind === "tournament" ? deck.tournament : undefined;
  const body = (
    <>
      <DeckCover artUrls={deck.artUrls} size="large" />
      <span className={styles.text}>
        <span className={styles.name}>
          {deck.name}
          <DomainGlyphs domains={deck.domains} />
        </span>
        <span className={styles.meta}>
          {deck.legendName} · {domainList(deck.domains)}
        </span>
        <span className={styles.meta}>
          {isStarter
            ? `Starter · ${counts(deck)}`
            : tournament !== undefined
              ? `${placementLabel(tournament.placement)} · ${tournament.event} · ${tournamentDateLabel(tournament)} · ${counts(deck)}`
              : `Updated ${dateFormat.format(deck.updatedAt ?? 0)} · ${counts(deck)}`}
        </span>
      </span>
      <span className={styles.badges}>
        {isStarter ? (
          <span className={styles.legal} data-testid="deck-status">
            Starter
          </span>
        ) : tournament !== undefined ? (
          <span className={styles.legal} data-testid="deck-status">
            Tournament
          </span>
        ) : (
          <>
            <span className={deck.isLegal ? styles.legal : styles.draft} data-testid="deck-status">
              {deck.isLegal ? "Legal" : "Draft"}
            </span>
            <span
              className={deck.unsupportedCount > 0 ? styles.unsupported : styles.supported}
              data-testid="deck-support"
            >
              {deck.unsupportedCount > 0 ? SUPPORT_DECK_MISSING : SUPPORT_READY}
            </span>
          </>
        )}
      </span>
    </>
  );
  return (
    <li className={styles.rowWrap}>
      {deck.editHref ? (
        <Link href={deck.editHref} className={styles.row} data-testid="deck-row">
          {body}
        </Link>
      ) : (
        <div
          className={styles.row}
          data-testid={tournament !== undefined ? "tournament-row" : "starter-row"}
        >
          {body}
        </div>
      )}
      {deck.isLegal && (
        <Link
          href={`/practice?p1=${encodeURIComponent(deck.id)}`}
          className={styles.play}
          aria-label={`Play ${deck.name}`}
          data-testid="deck-play"
        >
          Play
        </Link>
      )}
    </li>
  );
}

/** `/decks`: the starters and the saved decks, the same set `/play` lists. */
export default async function DecksPage() {
  await requirePageUser("/decks");
  const { decks, unavailable } = await loadDeckCatalog(await getOwnerId());
  const hasSaved = decks.some((deck) => deck.kind === "saved");
  return (
    <main>
      <DeckSnapshotSync decks={decks} />
      <div className={styles.head}>
        <h1>Decks</h1>
        <div className={styles.actions}>
          <Link href="/decks/import" className={styles.secondary}>
            Import list
          </Link>
          <Link href="/decks/new" className={styles.primary}>
            New deck
          </Link>
        </div>
      </div>
      {unavailable && <PersistenceNotice testId="decks-unavailable" />}
      <ul className={styles.list} data-testid="deck-list">
        {decks.map((deck) => (
          <DeckRow key={deck.id} deck={deck} />
        ))}
      </ul>
      {!unavailable && !hasSaved && (
        <div className={styles.empty} data-testid="decks-empty">
          <p className={styles.emptyTitle}>No saved decks yet.</p>
          <p className={styles.muted}>
            The starter and tournament decks above are ready to play. Build your own or bring a list
            from elsewhere.
          </p>
          <div className={styles.emptyActions}>
            <Link href="/decks/new" className={styles.primary}>
              New deck
            </Link>
            <Link href="/decks/import" className={styles.secondary}>
              Import list
            </Link>
          </div>
        </div>
      )}
      <LocalDeckList />
    </main>
  );
}
