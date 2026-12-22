/**
 * Ciclo de vida da atualização do service worker (#1181).
 *
 * Uma página com atualização pendente precisa recarregar quando o worker novo
 * assume o controle, inclusive quando outra aba pediu `SKIP_WAITING`: antes, a
 * aba secundária ficava com o banner preso e o botão Reload apontando para um
 * worker já ativo. O estado aqui é puro; o provider injeta `reload` e o
 * controlador do service worker.
 */

export interface ServiceWorkerLike {
  readonly state: ServiceWorkerState;
  postMessage(message: unknown): void;
}

export interface SwUpdateOptions {
  readonly hasController: () => boolean;
  readonly reload: () => void;
  readonly onChange: (updateAvailable: boolean) => void;
}

export type ApplyUpdateAction = "reload" | "dismiss" | "skip-waiting";

export function controllerChangeAction(state: {
  readonly reloading: boolean;
  readonly waiting: boolean;
}): "reload" | "ignore" {
  return state.reloading || state.waiting ? "reload" : "ignore";
}

export function applyUpdateAction(workerState: ServiceWorkerState | null): ApplyUpdateAction {
  if (workerState === null) return "dismiss";
  if (workerState === "activated") return "reload";
  if (workerState === "redundant") return "dismiss";
  return "skip-waiting";
}

export interface SwUpdate {
  markWaiting(worker: ServiceWorkerLike | null): void;
  handleControllerChange(): void;
  applyUpdate(): void;
}

export function createSwUpdate(options: SwUpdateOptions): SwUpdate {
  let waiting: ServiceWorkerLike | null = null;
  let reloading = false;

  const clear = () => {
    waiting = null;
    reloading = false;
    options.onChange(false);
  };

  const reloadAndClear = () => {
    clear();
    options.reload();
  };

  return {
    markWaiting(candidate) {
      if (candidate === null || !options.hasController()) return;
      waiting = candidate;
      options.onChange(true);
    },
    handleControllerChange() {
      if (controllerChangeAction({ reloading, waiting: waiting !== null }) === "ignore") return;
      reloadAndClear();
    },
    applyUpdate() {
      const action = applyUpdateAction(waiting?.state ?? null);
      if (action === "reload") {
        reloadAndClear();
        return;
      }
      if (action === "dismiss") {
        clear();
        return;
      }
      const worker = waiting;
      if (worker === null) return;
      reloading = true;
      try {
        worker.postMessage({ type: "SKIP_WAITING" });
      } catch {
        reloadAndClear();
      }
    },
  };
}
