import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Table } from "@/components/table";
import { PlayerNamesProvider, type SeatPlates } from "@/components/table/player-names";
import { buildTableView } from "@/lib/sim/client";
import {
  isTablePreviewId,
  projectedPreview,
  TABLE_PREVIEW_IDS,
} from "@/lib/sim/client/fixtures/table-previews";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "Table preview · Riftbound Trainer" };

// A página só existe com NEXT_PUBLIC_E2E=1 no servidor. Dinâmica, então a flag é lida por
// requisição (o webServer do Playwright a liga); um build feito com a flag a fixa ligada.
export const dynamic = "force-dynamic";

export default async function TablePreviewPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (process.env.NEXT_PUBLIC_E2E !== "1") notFound();
  const { scenario, you, opponent, clock } = await searchParams;
  const id = isTablePreviewId(scenario) ? scenario : "full-board";
  const { state, defs, viewer } = projectedPreview(id);
  const table = buildTableView(state, defs, viewer);
  // `?you=` / `?opponent=` name the plates and `?clock=` gives both a clock (E2E of #509).
  const text = (value: string | string[] | undefined) =>
    typeof value === "string" && value.length > 0 ? value : undefined;
  const plate = (name: string | undefined) =>
    name === undefined ? undefined : { name, clock: text(clock) };
  const plates: SeatPlates = {
    [table.you.seat]: plate(text(you)),
    [table.opponent.seat]: plate(text(opponent)),
  };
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
      <PlayerNamesProvider plates={plates}>
        <Table table={table} />
      </PlayerNamesProvider>
    </main>
  );
}
