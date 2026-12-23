import type { Metadata } from "next";
import { canUseBetaFeatures } from "@/lib/auth/beta";
import { requirePageUser } from "@/lib/auth/guard";
import { invitesConfigured } from "@/lib/auth/invite-admin";
import { listInvitesForAdmin } from "@/lib/auth/invite-service";
import { toInviteListItem, type InviteListItem } from "@/lib/auth/invites";
import { getViewer } from "@/lib/auth/profile";
import { isAdminEmail } from "@/lib/admin";
import { adminLinksFor } from "@/lib/admin-links";
import { getDb } from "@/lib/db";
import { readWithDeadline } from "@/lib/db/read";
import { getOwnerId } from "@/lib/auth/server";
import { AccountScreen } from "@/app/login/account-screen";
import { loadDeckCatalog } from "@/app/play/deck-catalog";
import { AccountOfflinePack } from "./account-offline-pack";

export const metadata: Metadata = { title: "Account · Riftbound Trainer" };
export const dynamic = "force-dynamic";

/** `/account` (aba You): conta logada, badge Premium, Sign out e convites do admin (#1320). */
export default async function AccountPage() {
  const user = await requirePageUser("/account");
  const viewer = await getViewer();
  const displayName =
    viewer?.profile?.displayName ??
    viewer?.user.displayName ??
    viewer?.user.email?.split("@")[0] ??
    null;
  const admin = isAdminEmail(user.email);
  const configured = admin ? invitesConfigured() : false;
  let initialInvites: readonly InviteListItem[] = [];
  if (configured) {
    try {
      const now = new Date();
      const records = await readWithDeadline(() => listInvitesForAdmin(getDb()), {
        label: "Invites list",
      });
      initialInvites = records.map((record) => toInviteListItem(record, now));
    } catch (error) {
      console.error("invites_list_failed", {
        name: error instanceof Error ? error.name : "unknown",
      });
    }
  }
  const { decks } = await loadDeckCatalog(await getOwnerId());
  return (
    <AccountScreen
      email={viewer?.user.email ?? null}
      displayName={displayName}
      premium={viewer?.premium === true}
      showStatsLink={canUseBetaFeatures(user)}
      admin={admin}
      adminLinks={adminLinksFor(user.email)}
      invitesConfigured={configured}
      initialInvites={initialInvites}
      offlinePack={<AccountOfflinePack decks={decks} />}
    />
  );
}
