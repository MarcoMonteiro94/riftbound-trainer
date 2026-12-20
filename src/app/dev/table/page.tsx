import type { Metadata } from "next";
import { requirePageUser } from "@/lib/auth/guard";
import Link from "next/link";
import { notFound } from "next/navigation";
import shell from "@/app/practice/match-table.module.css";
import { Table } from "@/components/table";
import { PlayerNamesProvider, type SeatPlates } from "@/components/table/player-names";
import { buildTableView } from "@/lib/sim/client";
import {
  isTablePreviewId,
  projectedPreview,
  TABLE_PREVIEW_IDS,
  tablePreviewViewer,
} from "@/lib/sim/client/fixtures/table-previews";
import styles from "./page.module.css";
import { CanvasField } from "./canvas-field";
import { ScenarioMenu } from "./scenario-menu";

export const metadata: Metadata = { title: "Table preview · Riftbound Trainer" };

// A página só existe com NEXT_PUBLIC_E2E=1 no servidor. Dinâmica, então a flag é lida por
// requisição (o webServer do Playwright a liga); um build feito com a flag a fixa ligada.
export const dynamic = "force-dynamic";

export default async function TablePreviewPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePageUser("/dev/table");
  if (process.env.NEXT_PUBLIC_E2E !== "1") notFound();
  const { scenario, you, opponent, clock, youRunes, opponentRunes, youHand } = await searchParams;
  const id = isTablePreviewId(scenario) ? scenario : "full-board";
  // `?youRunes=RRE&opponentRunes=EEEE` sets each rune row: R ready, E exhausted (#539).
  const row = (value: string | string[] | undefined) =>
    typeof value === "string" ? value.toUpperCase() : undefined;
  const viewerSeat = tablePreviewViewer(id);
  // `?youHand=14` leva a mão de quem vê a 14 cartas (#747).
  const handSize =
    typeof youHand === "string" && /^\d{1,2}$/.test(youHand) ? Number(youHand) : undefined;
  const { state, defs, viewer } = projectedPreview(
    id,
    {
      [viewerSeat]: row(youRunes),
      [viewerSeat === "p1" ? "p2" : "p1"]: row(opponentRunes),
    },
    { [viewerSeat]: handSize },
  );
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
  // The game screen's shell (match-table.module.css): fixed 100dvh frame, header, field and
  // the right rail, so the preview has the same board geometry as /practice and never scrolls
  // (#510). The scenario list is a menu in the header, never on top of the board.
  return (
    <main className={shell.table} data-testid="table-preview">
      <header className={`${shell.header} ${styles.header}`}>
        <h1 className={`${shell.title} ${styles.title}`}>Table preview</h1>
        {/* `key` remounts the menu closed after picking a scenario. */}
        <ScenarioMenu
          key={id}
          className={styles.picker}
          summary={
            <summary className={styles.pickerButton}>
              <span className={styles.pickerLabel}>Scenario</span>
              <span className={styles.pickerValue}>{id}</span>
            </summary>
          }
        >
          <nav aria-label="Previews" className={styles.menu}>
            {TABLE_PREVIEW_IDS.map((preview) => (
              <Link
                key={preview}
                href={`/dev/table?scenario=${preview}`}
                aria-current={preview === id ? "page" : undefined}
                className={styles.menuLink}
              >
                {preview}
              </Link>
            ))}
          </nav>
        </ScenarioMenu>
      </header>
      <div className={shell.body}>
        <CanvasField className={shell.field}>
          <PlayerNamesProvider plates={plates}>
            <Table table={table} />
          </PlayerNamesProvider>
        </CanvasField>
        <aside className={`${shell.panel} ${styles.panel}`} aria-label="Match panel">
          <section className={`${shell.panelSection} ${styles.panelNote}`}>
            <h2 className={shell.panelTitle}>Match panel</h2>
            <p className={styles.muted}>In a match, the chain and decisions show here.</p>
          </section>
        </aside>
      </div>
      {/* The game's board rail (Log, Setup, Help) on phones: kept empty so the field
          reserves the same space as on /practice. */}
      <div className={shell.rail} aria-hidden="true" />
    </main>
  );
}
