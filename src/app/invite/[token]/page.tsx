import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { readSupabasePublicConfig } from "@/lib/auth/config";
import { invitesConfigured } from "@/lib/auth/invite-admin";
import { findOpenInvite } from "@/lib/auth/invite-service";
import { isInviteToken } from "@/lib/auth/invites";
import { googleProviderStatus } from "@/lib/auth/oauth";
import type { GoogleOAuthStatus } from "@/lib/auth/types";
import { getDb } from "@/lib/db";
import { acceptInviteAction } from "./actions";
import { InviteScreen } from "./invite-screen";

/** Página pública mínima do convite (#1320), no mesmo desenho do /login. */
export const metadata: Metadata = {
  title: "Invite · Riftbound Trainer",
  description: "Accept your invite.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/** GET só lê o convite: não consome, não cria usuário e não muda o banco. */
export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!isInviteToken(token) || !invitesConfigured()) redirect("/login");

  let open = false;
  try {
    open = (await findOpenInvite(getDb(), token, new Date())) !== null;
  } catch (error) {
    console.error("invite_lookup_failed", {
      name: error instanceof Error ? error.name : "unknown",
    });
  }
  if (!open) redirect("/login");

  const config = readSupabasePublicConfig();
  const googleStatus: GoogleOAuthStatus =
    config === null ? "unavailable" : await googleProviderStatus(config);
  return (
    <InviteScreen
      token={token}
      googleStatus={googleStatus}
      acceptInviteAction={acceptInviteAction}
    />
  );
}
