import type { Metadata } from "next";
import { requirePageUser } from "@/lib/auth/guard";
import { getViewer } from "@/lib/auth/profile";
import { AccountScreen } from "@/app/login/account-screen";

export const metadata: Metadata = { title: "Account · Riftbound Trainer" };
export const dynamic = "force-dynamic";

/** `/account` (aba You): conta logada, badge Premium e Sign out. */
export default async function AccountPage() {
  await requirePageUser("/account");
  const viewer = await getViewer();
  const displayName =
    viewer?.profile?.displayName ??
    viewer?.user.displayName ??
    viewer?.user.email?.split("@")[0] ??
    null;
  return (
    <AccountScreen
      email={viewer?.user.email ?? null}
      displayName={displayName}
      premium={viewer?.premium === true}
    />
  );
}
