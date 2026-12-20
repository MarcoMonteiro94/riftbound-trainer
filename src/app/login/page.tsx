import type { Metadata } from "next";
import { readSupabasePublicConfig } from "@/lib/auth/config";
import { oauthCallbackErrorCode, oauthCallbackErrorMessage } from "@/lib/auth/errors";
import { googleProviderStatus } from "@/lib/auth/oauth";
import { getViewer } from "@/lib/auth/profile";
import { safeNextPath } from "@/lib/auth/redirect";
import type { GoogleOAuthStatus } from "@/lib/auth/types";
import { findCatalogCard, getCardCatalog, libraryCardCount, STARTER_DECKS } from "@/lib/sim/cards";
import { AccountScreen } from "./account-screen";
import { signInAction, signUpAction, startGoogleAuthAction } from "./actions";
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
  searchParams: Promise<{
    next?: string | string[] | undefined;
    authError?: string | string[] | undefined;
  }>;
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
  const rawAuthError = Array.isArray(params.authError) ? params.authError[0] : params.authError;
  const authErrorCode = oauthCallbackErrorCode(rawAuthError);
  const initialError =
    authErrorCode === null ? undefined : oauthCallbackErrorMessage(authErrorCode);
  const config = readSupabasePublicConfig();
  const googleStatus: GoogleOAuthStatus =
    config === null ? "unavailable" : await googleProviderStatus(config);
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
      googleStatus={googleStatus}
      initialError={initialError}
      signInAction={signInAction}
      signUpAction={signUpAction}
      startGoogleAuthAction={startGoogleAuthAction}
    />
  );
}
