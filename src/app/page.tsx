import { requirePageUser } from "@/lib/auth/guard";
import HomePage from "./home-screen";

/* The session decides the signed-in workspace home; `/` is protected (login wall). */
export const dynamic = "force-dynamic";

/** `/` (#1043/#1307): only a signed-in session opens the workspace home. */
export default async function Page() {
  await requirePageUser("/");
  return <HomePage />;
}
