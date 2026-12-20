import { readSupabasePublicConfig } from "@/lib/auth/config";
import { googleProviderStatus } from "@/lib/auth/oauth";
import { getViewer } from "@/lib/auth/profile";
import type { GoogleOAuthStatus } from "@/lib/auth/types";
import HomePage from "./home-screen";
import { PublicLanding } from "./landing/public-landing";
import { startGoogleAuthAction } from "./login/actions";

// The session decides public landing vs workspace home, so `/` renders per request.
export const dynamic = "force-dynamic";

/** `/` (#1043): guests get the public landing; a signed-in session keeps the workspace home. */
export default async function Page() {
  if (await getViewer()) return <HomePage />;
  const config = readSupabasePublicConfig();
  const googleStatus: GoogleOAuthStatus =
    config === null ? "unavailable" : await googleProviderStatus(config);
  return (
    <PublicLanding googleStatus={googleStatus} startGoogleAuthAction={startGoogleAuthAction} />
  );
}
