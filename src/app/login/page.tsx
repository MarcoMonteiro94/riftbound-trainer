import type { Metadata } from "next";
import { findCatalogCard, getCardCatalog, libraryCardCount, STARTER_DECKS } from "@/lib/sim/cards";
import { LoginScreen, type LoginArtCard } from "./login-screen";

export const metadata: Metadata = { title: "Sign in · Riftbound Trainer" };

/** Real cards from the catalog, in the stacked order of the Proposta C art panel. */
const ART_CARD_NAMES = [
  "Annie - Dark Child",
  "Incinerate",
  "Pouty Poro",
  "Flash",
  "Firestorm",
] as const;

/** `/login`: full-bleed sign-in screen; accounts are not connected yet. */
export default function LoginPage() {
  const catalog = getCardCatalog();
  const artCards: LoginArtCard[] = ART_CARD_NAMES.map((name) => {
    const card = findCatalogCard(name);
    return { name, imageUrl: card?.imageUrl ?? null };
  });
  return (
    <LoginScreen
      artCards={artCards}
      cardCount={libraryCardCount(catalog)}
      starterDeckCount={STARTER_DECKS.length}
    />
  );
}
