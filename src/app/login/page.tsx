import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { readSupabasePublicConfig } from "@/lib/auth/config";
import { oauthCallbackErrorCode, oauthCallbackErrorMessage } from "@/lib/auth/errors";
import { googleProviderStatus } from "@/lib/auth/oauth";
import { getViewer } from "@/lib/auth/profile";
import { safeLoginNext } from "@/lib/auth/routes";
import type { GoogleOAuthStatus } from "@/lib/auth/types";
import { signInAction, startGoogleAuthAction } from "./actions";
import { LoginScreen } from "./login-screen";

/** Neutral metadata for the only public page (#1307); the root layout adds noindex. */
export const metadata: Metadata = {
  title: "Sign in · Riftbound Trainer",
  description: "Sign in to your account.",
};

/** `/login`: single-column invite-only sign-in (or a signed-in visitor goes to its next path). */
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
  const nextPath = safeLoginNext(rawNext, "/");
  const viewer = await getViewer();
  if (viewer) {
    redirect(nextPath);
  }
  const rawAuthError = Array.isArray(params.authError) ? params.authError[0] : params.authError;
  const authErrorCode = oauthCallbackErrorCode(rawAuthError);
  const initialError =
    authErrorCode === null ? undefined : oauthCallbackErrorMessage(authErrorCode);
  const config = readSupabasePublicConfig();
  const googleStatus: GoogleOAuthStatus =
    config === null ? "unavailable" : await googleProviderStatus(config);
  return (
    <LoginScreen
      nextPath={nextPath}
      googleStatus={googleStatus}
      initialError={initialError}
      signInAction={signInAction}
      startGoogleAuthAction={startGoogleAuthAction}
    />
  );
}
