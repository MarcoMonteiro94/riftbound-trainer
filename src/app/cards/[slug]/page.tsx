import type { Metadata } from "next";
import { requirePageUser } from "@/lib/auth/guard";
import { notFound } from "next/navigation";
import {
  cardErrata,
  findCardBySlug,
  getCardCatalog,
  tokenVariants,
  toCatalogIndex,
} from "@/lib/sim/cards";
import { getOwnerId } from "@/lib/auth/server";
import { getDb } from "@/lib/db";
import { listSavedDecks } from "@/lib/db/decks";
import { readWithDeadline } from "@/lib/db/read";
import type { EditableDeck } from "../editable-decks";
import { CardDetail } from "./card-detail";

// The add-to-deck chooser lists the saved decks from the database.
export const dynamic = "force-dynamic";

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const card = findCardBySlug(getCardCatalog(), (await params).slug);
  return { title: card ? `${card.name} · Card library · Riftbound Trainer` : "Card not found" };
}

async function loadEditableDecks(): Promise<{ decks: EditableDeck[]; unavailable: boolean }> {
  try {
    const ownerId = await getOwnerId();
    const saved = await readWithDeadline(() => listSavedDecks(getDb(), ownerId), {
      label: "Saved decks",
    });
    return {
      decks: saved.map(({ id, name, list }) => ({ id, name, list })),
      unavailable: false,
    };
  } catch {
    return { decks: [], unavailable: true };
  }
}

/** `/cards/<slug>`: one card in full, with a URL of its own (#667). */
export default async function CardDetailPage({ params }: { params: Params }) {
  await requirePageUser("/cards");
  const catalog = getCardCatalog();
  const card = findCardBySlug(catalog, (await params).slug);
  if (!card) notFound();
  const { decks, unavailable } = await loadEditableDecks();
  const variants = tokenVariants(catalog, card).filter((other) => other.name !== card.name);
  return (
    <CardDetail
      card={card}
      errata={cardErrata(card.name)}
      variants={variants.map(({ name, imageUrl }) => ({ name, imageUrl }))}
      catalog={toCatalogIndex(catalog)}
      savedDecks={decks}
      savedDecksUnavailable={unavailable}
    />
  );
}
