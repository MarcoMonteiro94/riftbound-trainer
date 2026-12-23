import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { isAdminEmail } from "@/lib/admin";
import { requirePageUser } from "@/lib/auth/guard";
import { legendArt } from "@/lib/sim/cards/legend-art";
import { EvolutionScreen } from "./evolution-screen";
import { LiveMatchesScreen } from "./live-matches-screen";
import styles from "./live-matches.module.css";

export const dynamic = "force-dynamic";

/** Sem título estático: o 404 de quem não é admin não pode nomear a página. */
export async function generateMetadata(): Promise<Metadata> {
  const user = await requirePageUser("/admin/personas");
  return isAdminEmail(user.email) ? { title: "Personas · Riftbound Trainer" } : {};
}

const one = (value: string | string[] | undefined): string | null =>
  typeof value === "string" ? value : null;

/**
 * `/admin/personas`: "Matches" (#1362, abre primeiro) e "Evolution" (#1319,
 * `?tab=evolution`). Só o admin; o proxy responde 404 aos outros antes de chegar
 * aqui. O nome e as rotas das APIs descem como props para não ficarem no
 * JavaScript público.
 */
export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePageUser("/admin/personas");
  if (!isAdminEmail(user.email)) notFound();
  const params = await searchParams;
  const evolution = one(params.tab) === "evolution";
  const ruler = one(params.ruler);
  const query = ruler === null ? "" : `?${new URLSearchParams({ ruler })}`;
  return (
    <main className={styles.page}>
      <header className={styles.head}>
        <div>
          <h1>Personas</h1>
          <p>
            {evolution
              ? "Every version plays the same games against the four fixed bots."
              : "Tables being played now and the last matches that finished."}
          </p>
        </div>
        <nav className={styles.tabs} aria-label="Sections">
          <Link href="/admin/personas" aria-current={evolution ? undefined : "page"}>
            Matches
          </Link>
          <Link href="/admin/personas?tab=evolution" aria-current={evolution ? "page" : undefined}>
            Evolution
          </Link>
        </nav>
      </header>
      {evolution ? (
        <EvolutionScreen key={query} endpoint={`/api/admin/personas/evolution${query}`} />
      ) : (
        <LiveMatchesScreen endpoint="/api/admin/personas" art={legendArt()} />
      )}
    </main>
  );
}
