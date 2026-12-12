import type { TableView } from "@/lib/sim/client";
import { Battlefield } from "./Battlefield";
import { PlayerArea } from "./PlayerArea";
import { Scoreboard } from "./Scoreboard";
import styles from "./table.module.css";

/** The whole table as one seat sees it, read-only. */
export function Table({ table }: { readonly table: TableView }) {
  return (
    <div className={styles.table} data-testid="table" data-viewer={table.viewer} lang="en">
      <Scoreboard table={table} />
      <PlayerArea player={table.opponent} />
      <section data-area="battlefields" aria-label="Battlefields" className={styles.battlefields}>
        {table.battlefields.map((battlefield) => (
          <Battlefield key={battlefield.id} battlefield={battlefield} />
        ))}
      </section>
      <PlayerArea player={table.you} />
    </div>
  );
}
