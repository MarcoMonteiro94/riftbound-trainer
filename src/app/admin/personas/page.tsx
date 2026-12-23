import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isAdminEmail } from "@/lib/admin";
import { requirePageUser } from "@/lib/auth/guard";
import { legendArt } from "@/lib/sim/cards/legend-art";
import { LiveMatchesScreen } from "./live-matches-screen";
import styles from "./live-matches.module.css";

export const dynamic = "force-dynamic";

/** Sem título estático: o 404 de quem não é admin não pode nomear a página. */
export async function generateMetadata(): Promise<Metadata> {
  const user = await requirePageUser("/admin/personas");
  return isAdminEmail(user.email) ? { title: "Personas · Riftbound Trainer" } : {};
}

/**
 * `/admin/personas` (#1362): mesas ao vivo e partidas recentes. Só o admin; o
 * proxy responde 404 aos outros antes de chegar aqui. O nome e a rota da API
 * descem como props para não ficarem no JavaScript público.
 */
export default async function AdminLiveMatchesPage() {
  const user = await requirePageUser("/admin/personas");
  if (!isAdminEmail(user.email)) notFound();
  return (
    <main className={styles.page}>
      <LiveMatchesScreen title="Personas" endpoint="/api/admin/personas" art={legendArt()} />
    </main>
  );
}
