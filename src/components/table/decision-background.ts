export interface DecisionInertChange {
  readonly element: HTMLElement;
  readonly hadInert: boolean;
  readonly previousAriaHidden: string | null;
}

export interface DecisionBackgroundOptions {
  readonly dialog: HTMLElement;
  readonly main: HTMLElement;
  /** Desktop side panel (header + panel) stays live; phones keep the board rail live. */
  readonly desktop: boolean;
  /** Board targets stay clickable (chooseObjects on the table). */
  readonly passthrough: boolean;
}

/**
 * #1284: while a decision is open the side panel (desktop) or board rail (phones)
 * stays live, so Undo/Redo/history, Help, Setup, Leave, log and Chain actions keep
 * working without minimizing. Only the board field is inert, and only when the
 * choice is not made on the table. Returns the changes to restore.
 */
export function isolateDecisionBackground({
  dialog,
  main,
  desktop,
  passthrough,
}: DecisionBackgroundOptions): DecisionInertChange[] {
  const changed: DecisionInertChange[] = [];
  const hide = (element: HTMLElement) => {
    changed.push({
      element,
      hadInert: element.hasAttribute("inert"),
      previousAriaHidden: element.getAttribute("aria-hidden"),
    });
    element.setAttribute("inert", "");
    element.setAttribute("aria-hidden", "true");
  };
  const layer = dialog.closest<HTMLElement>('[data-testid="decision-layer"]') ?? dialog;
  const field = main.querySelector<HTMLElement>('[data-area="field"]');
  const panel = main.querySelector<HTMLElement>('[data-area="panel"]');
  const header = main.querySelector<HTMLElement>('[data-testid="match-header"]');
  const rail = main.querySelector<HTMLElement>('[data-testid="board-rail"]');
  const body = field?.parentElement ?? null;
  const liveRoots = [layer];
  if (desktop) {
    if (header !== null) liveRoots.push(header);
    if (panel !== null) liveRoots.push(panel);
  } else if (rail !== null) {
    liveRoots.push(rail);
  }
  if (passthrough && field !== null) liveRoots.push(field);

  const live = new Set<HTMLElement>(liveRoots);
  for (const root of liveRoots) {
    let node: HTMLElement | null = root;
    while (node !== null && node !== main) {
      live.add(node);
      node = node.parentElement;
    }
  }
  const fullLive = new Set<HTMLElement>(liveRoots);
  const prune = (parent: HTMLElement) => {
    for (const child of Array.from(parent.children)) {
      if (!(child instanceof HTMLElement)) continue;
      if (fullLive.has(child)) continue;
      if (live.has(child)) {
        prune(child);
        continue;
      }
      if (body !== null && child === body) {
        prune(child);
        continue;
      }
      if (!desktop && panel !== null && (child === panel || child.contains(panel))) {
        if (child === panel) prune(child);
        else prune(child);
        continue;
      }
      if (child.contains(dialog)) {
        prune(child);
        continue;
      }
      hide(child);
    }
  };
  prune(main);
  return changed;
}

export function restoreDecisionBackground(changes: readonly DecisionInertChange[]): void {
  for (const change of changes) {
    if (!change.hadInert) change.element.removeAttribute("inert");
    if (change.previousAriaHidden === null) change.element.removeAttribute("aria-hidden");
    else change.element.setAttribute("aria-hidden", change.previousAriaHidden);
  }
}
