import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Table } from "@/components/table";
import { buildTableView } from "@/lib/sim/client";
import {
  isTablePreviewId,
  projectedPreview,
  TABLE_PREVIEW_IDS,
} from "@/lib/sim/client/fixtures/table-previews";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "Table preview · Riftbound Trainer" };

// Lido por requisição: a página só existe quando o servidor sobe com NEXT_PUBLIC_E2E=1.
export const dynamic = "force-dynamic";

export default async function TablePreviewPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (process.env.NEXT_PUBLIC_E2E !== "1") notFound();
  const { scenario } = await searchParams;
  const id = isTablePreviewId(scenario) ? scenario : "full-board";
  const { state, defs, viewer } = projectedPreview(id);
  const table = buildTableView(state, defs, viewer);
  return (
    <main className={styles.main}>
      <nav aria-label="Previews" className={styles.nav}>
        {TABLE_PREVIEW_IDS.map((preview) => (
          <Link
            key={preview}
            href={`/dev/table?scenario=${preview}`}
            aria-current={preview === id ? "page" : undefined}
            className={styles.navLink}
          >
            {preview}
          </Link>
        ))}
      </nav>
      <Table table={table} />
    </main>
  );
}
