/**
 * O que a tela atual segura na atualização (#1459):
 * - `live`: partida, fila ou sala. Sem aviso e sem recarga.
 * - `table`: mesa já no resultado. Sem aviso flutuante (ele vai no cartão).
 * - `unsaved`: trabalho não salvo. Aviso, mas sem carga automática.
 */
export type UpdateHold = "live" | "table" | "unsaved";

export interface UpdateHolds {
  readonly live: boolean;
  readonly table: boolean;
  readonly unsaved: boolean;
}

export const NO_HOLDS: UpdateHolds = { live: false, table: false, unsaved: false };

const counts: Record<UpdateHold, number> = { live: 0, table: 0, unsaved: 0 };
const listeners = new Set<() => void>();
let snapshot = NO_HOLDS;

function publish(): void {
  snapshot = {
    live: counts.live > 0,
    table: counts.table > 0,
    unsaved: counts.unsaved > 0,
  };
  for (const listener of listeners) listener();
}

/** Segura até a função devolvida ser chamada. */
export function holdUpdate(hold: UpdateHold): () => void {
  counts[hold] += 1;
  publish();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    counts[hold] -= 1;
    publish();
  };
}

export function updateHolds(): UpdateHolds {
  return snapshot;
}

export function subscribeUpdateHolds(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
