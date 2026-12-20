import type { Metadata } from "next";
import { safeNextPath } from "@/lib/auth/redirect";
import { getViewer } from "@/lib/auth/profile";
import { findCatalogCard, getCardCatalog, libraryCardCount, STARTER_DECKS } from "@/lib/sim/cards";
import { AccountScreen } from "./account-screen";
import { signInAction, signUpAction } from "./actions";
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

/** `/login`: full-bleed sign-in screen (or the signed-in account panel). */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const rawNext = Array.isArray(params.next) ? params.next[0] : params.next;
  const nextPath = safeNextPath(rawNext);
  const viewer = await getViewer();
  if (viewer) {
    const displayName =
      viewer.profile?.displayName ??
      viewer.user.displayName ??
      viewer.user.email?.split("@")[0] ??
      null;
    return (
      <AccountScreen email={viewer.user.email} displayName={displayName} premium={viewer.premium} />
    );
  }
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
      nextPath={nextPath}
      signInAction={signInAction}
      signUpAction={signUpAction}
    />
  );
}
