import { expect, type Locator, type Page } from "@playwright/test";
import { boxInsideViewport, type OverlayBox } from "./overlay-geometry";

export { boxInsideViewport, contains, intersects } from "./overlay-geometry";
export type { OverlayBox } from "./overlay-geometry";

/**
 * #1051: matriz determinística de overlays/modais/pile viewers/sheets do board.
 *
 * As asserções são todas medidas no DOM (boundingClientRect, elementFromPoint,
 * inert/aria-hidden, overflow/scroll, foco, ARIA, alvos), nunca por leitura de PNG.
 * O helper devolve também um `OverlayAudit` para anexar como evidência no relatório
 * do Playwright.
 */

export const OVERLAY_VIEWPORTS = [
  { width: 1440, height: 900, name: "1440x900" },
  { width: 390, height: 844, name: "390x844" },
  { width: 360, height: 740, name: "360x740" },
  { width: 844, height: 390, name: "844x390" },
] as const;

export type OverlayViewport = (typeof OVERLAY_VIEWPORTS)[number];

export const OVERLAY_THEMES = ["dark", "light"] as const;
export type OverlayTheme = (typeof OVERLAY_THEMES)[number];

export async function setOverlayTheme(page: Page, theme: OverlayTheme): Promise<void> {
  await page.evaluate((next) => {
    document.documentElement.setAttribute("data-theme", next);
    try {
      window.localStorage.setItem("riftbound.theme", next);
    } catch {
      // storage bloqueado: o atributo ainda fixa o tema
    }
  }, theme);
  await page.waitForTimeout(30);
}

/** Chrome do board que nunca pode ficar acima de um overlay modal/pile viewer. */
export const BOARD_CHROME_SELECTORS: readonly string[] = [
  '[data-testid="match-header"]',
  '[data-testid="board-icons"]',
  '[data-testid="board-rail"]',
  '[data-testid="match-toasts"]',
  '[data-testid^="score-track-"] [data-node]',
  '[data-testid^="score-track-"]',
];

export interface OverlayPoint {
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly hit: string;
  readonly insideRoot: boolean;
  readonly insidePanel: boolean;
  readonly chrome: string | null;
  readonly hitSelf: boolean;
}

export interface OverlayTarget {
  readonly label: string;
  readonly box: OverlayBox;
  readonly hit: boolean;
  readonly inRoot: boolean;
  readonly inPanel: boolean;
  readonly inViewport: boolean;
  readonly minWidth: boolean;
  readonly minHeight: boolean;
  readonly clipped: boolean;
}

export interface OverlayAudit {
  readonly name: string;
  readonly viewport: { readonly width: number; readonly height: number };
  readonly box: OverlayBox | null;
  readonly panelBox: OverlayBox | null;
  readonly dialogRole: string | null;
  readonly ariaModal: string | null;
  readonly accessibleName: string;
  readonly activeInside: boolean;
  readonly activeLabel: string;
  readonly rootLabel: string;
  readonly points: readonly OverlayPoint[];
  readonly actions: readonly OverlayTarget[];
  readonly chromeViolations: readonly string[];
  readonly backgroundInteractive: number;
  readonly backgroundInert: number;
  readonly backgroundCovered: number;
  readonly backgroundViolations: readonly string[];
  readonly documentScroll: {
    readonly width: number;
    readonly height: number;
    readonly innerWidth: number;
    readonly innerHeight: number;
    readonly scrollX: number;
    readonly scrollY: number;
  };
  readonly rootOverflowX: number;
  readonly panelOverflowX: number;
  readonly rootOverflowingChildren: readonly {
    readonly label: string;
    readonly box: OverlayBox;
  }[];
  readonly scrollables: readonly {
    readonly label: string;
    readonly scrollHeight: number;
    readonly clientHeight: number;
    readonly overflowY: string;
    readonly canScroll: boolean;
  }[];
  readonly pageScrolledOnInternalScroll: boolean;
  readonly actionsVisibleAfterScroll: boolean;
  readonly targets: readonly OverlayTargetDetails[];
}

export interface OverlayTargetDetails extends OverlayTarget {
  readonly scrollableAncestor: boolean;
  readonly fullyVisibleInScroll: boolean;
}

export interface OverlayOptions {
  readonly name: string;
  /** Elemento raiz do overlay (dialog, backdrop ou details). */
  readonly root: string;
  /** Painel/card interno; padrão: o próprio root. */
  readonly panel?: string;
  /** Elemento com role=dialog/aria-modal; padrão: root. */
  readonly dialog?: string;
  /** Ações primárias/fechar procuradas pelo nome acessível/texto. */
  readonly actions?: readonly string[];
  /** Overlay modal: exige role dialog, aria-modal, foco preso e fundo bloqueado. */
  readonly modal?: boolean;
  /** Exige inert/aria-hidden no fundo (além de coberto por backdrop/foco preso). */
  readonly requireInert?: boolean;
  /** Exige role=dialog + aria-modal (padrão: true quando modal). */
  readonly requireDialogRole?: boolean;
  /** Seletores que podem continuar vivos no fundo (ex.: campo no chooseObjects). */
  readonly allowBackground?: readonly string[];
  /** Seletores de chrome específicos; padrão: BOARD_CHROME_SELECTORS. */
  readonly chromeSelectors?: readonly string[];
  /** Não exige que o documento inteiro caiba no viewport (rotas normais rolam). */
  readonly allowPageScroll?: boolean;
  /** Não exige foco inicial dentro do overlay. */
  readonly allowFocusOutside?: boolean;
  /** Tamanho mínimo dos alvos (padrão 44). */
  readonly minTarget?: number;
  /** Ações que ficam no dialog/viewport mas fora do rect do painel (ex.: Close do preview). */
  readonly allowOutsidePanel?: readonly string[];
  /** Não testa alvos (padrão: testa ações + botões do painel). */
  readonly skipTargets?: boolean;
  /** Ignora alvos que casam com estes seletores (ex.: lista compacta). */
  readonly ignoreTargets?: string;
  /** Tolerância máxima de overflow horizontal (px); padrão: root 2, panel 1. */
  readonly maxOverflowX?: number;
  /** Exige que nenhum filho visível ultrapasse o rect do root na horizontal. */
  readonly requireChildrenInsideRoot?: boolean;
}

const DEFAULT_ALLOW_BACKGROUND = ['[data-testid="pick-interaction"]'];

/**
 * Mede o overlay aberto e devolve a auditoria completa (sem falhar).
 * `assertOverlay` usa o mesmo resultado para as asserções determinísticas.
 */
export async function auditOverlay(page: Page, options: OverlayOptions): Promise<OverlayAudit> {
  const minTarget = options.minTarget ?? 44;
  const chromeSelectors = options.chromeSelectors ?? BOARD_CHROME_SELECTORS;
  const allowBackground = [...DEFAULT_ALLOW_BACKGROUND, ...(options.allowBackground ?? [])];
  return page.evaluate(
    ({
      name,
      rootSelector,
      panelSelector,
      dialogSelector,
      actionNames,
      chromeSelectors: chrome,
      allowBackground: allowBg,
      minTarget,
      ignoreTargets,
      skipTargets,
    }) => {
      const norm = (value: string | null | undefined) => (value ?? "").replace(/\s+/g, " ").trim();
      const round = (value: number) => Math.round(value * 10) / 10;
      const boxOf = (el: Element) => {
        const r = el.getBoundingClientRect();
        return {
          x: round(r.x),
          y: round(r.y),
          width: round(r.width),
          height: round(r.height),
          right: round(r.right),
          bottom: round(r.bottom),
        };
      };
      const visible = (el: Element) => {
        const r = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return (
          r.width > 0 &&
          r.height > 0 &&
          style.visibility !== "hidden" &&
          style.display !== "none" &&
          style.opacity !== "0"
        );
      };
      const root = document.querySelector<HTMLElement>(rootSelector);
      if (root === null) {
        throw new Error(`overlay root not found: ${rootSelector}`);
      }
      const panel =
        panelSelector !== undefined
          ? (root.querySelector<HTMLElement>(panelSelector) ?? root)
          : root;
      const dialog =
        dialogSelector !== undefined
          ? (root.querySelector<HTMLElement>(dialogSelector) ?? root)
          : root;
      const labelOf = (el: Element) => {
        const aria = el.getAttribute("aria-label");
        const text = norm(el.textContent);
        const tag = el.tagName.toLowerCase();
        return `${tag}${aria ? `[${norm(aria)}]` : ""}${text ? `:${text.slice(0, 36)}` : ""}`;
      };
      const rootBox = boxOf(root);
      const panelBox = boxOf(panel);
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      const vpBox = {
        x: 0,
        y: 0,
        width: viewport.width,
        height: viewport.height,
        right: viewport.width,
        bottom: viewport.height,
      };
      const inside = (a: typeof rootBox, b: typeof rootBox, tolerance = 1) =>
        a.x >= b.x - tolerance &&
        a.y >= b.y - tolerance &&
        a.right <= b.right + tolerance &&
        a.bottom <= b.bottom + tolerance;
      const chromeMatch = (el: Element | null): string | null => {
        if (el === null) return null;
        for (const selector of chrome) {
          const hit = el.closest(selector);
          if (hit !== null && !root.contains(hit)) return labelOf(hit);
        }
        return null;
      };
      const findAction = (wanted: string): HTMLElement | null => {
        const candidates = [
          ...root.querySelectorAll<HTMLElement>(
            "button, a[href], summary, [role='button'], input[type='button'], input[type='submit']",
          ),
        ].filter(visible);
        return (
          candidates.find((el) => norm(el.getAttribute("aria-label")) === wanted) ??
          candidates.find((el) => norm(el.textContent) === wanted) ??
          candidates.find((el) => norm(el.getAttribute("aria-label")).startsWith(wanted)) ??
          candidates.find((el) => norm(el.textContent).startsWith(wanted)) ??
          null
        );
      };
      const describeHit = (element: Element | null) => {
        if (element === null) return "none";
        return element === root || root.contains(element)
          ? `overlay:${labelOf(element)}`
          : labelOf(element);
      };
      const samplePoint = (label: string, x: number, y: number, expected?: Element | null) => {
        const cx = Math.max(0, Math.min(viewport.width - 1, x));
        const cy = Math.max(0, Math.min(viewport.height - 1, y));
        const hit = document.elementFromPoint(cx, cy);
        return {
          label,
          x: round(cx),
          y: round(cy),
          hit: describeHit(hit),
          insideRoot: hit !== null && (hit === root || root.contains(hit)),
          insidePanel: hit !== null && (hit === panel || panel.contains(hit)),
          chrome: hit !== null && !(hit === root || root.contains(hit)) ? chromeMatch(hit) : null,
          hitSelf:
            expected !== undefined &&
            expected !== null &&
            hit !== null &&
            (hit === expected || expected.contains(hit)),
        };
      };

      const points: Array<{
        label: string;
        x: number;
        y: number;
        hit: string;
        insideRoot: boolean;
        insidePanel: boolean;
        chrome: string | null;
        hitSelf: boolean;
      }> = [];
      points.push(
        samplePoint(
          "panel-center",
          panelBox.x + panelBox.width / 2,
          panelBox.y + panelBox.height / 2,
        ),
      );
      const heading = panel.querySelector<HTMLElement>("h1, h2, h3, [role='heading']");
      if (heading !== null && visible(heading)) {
        const hb = boxOf(heading);
        points.push(samplePoint("heading", hb.x + hb.width / 2, hb.y + hb.height / 2));
      }

      const actions: Array<{
        label: string;
        box: typeof rootBox;
        hit: boolean;
        inRoot: boolean;
        inPanel: boolean;
        inViewport: boolean;
        minWidth: boolean;
        minHeight: boolean;
        clipped: boolean;
      }> = [];
      const actionEls = new Map<string, HTMLElement>();
      for (const wanted of actionNames) {
        const el = findAction(wanted);
        if (el === null) continue;
        actionEls.set(wanted, el);
        const box = boxOf(el);
        points.push(
          samplePoint(`action:${wanted}`, box.x + box.width / 2, box.y + box.height / 2, el),
        );
        actions.push({
          label: wanted,
          box,
          hit: (() => {
            const hit = document.elementFromPoint(
              Math.max(0, Math.min(viewport.width - 1, box.x + box.width / 2)),
              Math.max(0, Math.min(viewport.height - 1, box.y + box.height / 2)),
            );
            return hit !== null && (hit === el || el.contains(hit));
          })(),
          inRoot: inside(box, rootBox),
          inPanel: inside(box, panelBox),
          inViewport: inside(box, vpBox),
          minWidth: box.width >= minTarget - 0.5,
          minHeight: box.height >= minTarget - 0.5,
          clipped: el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1,
        });
      }

      // Chrome atrás do overlay nunca pode ser o elemento topmost onde cruza o painel
      // (ou em qualquer ponto do viewport quando o backdrop cobre a tela).
      const chromeViolations: string[] = [];
      const overlayCoversViewport = inside(vpBox, rootBox, 1) || inside(vpBox, boxOf(dialog), 1);
      const seenChrome = new Set<Element>();
      for (const selector of chrome) {
        for (const el of document.querySelectorAll<HTMLElement>(selector)) {
          if (seenChrome.has(el)) continue;
          seenChrome.add(el);
          if (root.contains(el) || !visible(el)) continue;
          const cb = boxOf(el);
          if (allowBg.some((sel) => el.closest(sel) !== null)) {
            continue;
          }
          const intersectsPanel = !(
            cb.right <= panelBox.x ||
            cb.x >= panelBox.right ||
            cb.bottom <= panelBox.y ||
            cb.y >= panelBox.bottom
          );
          if (!overlayCoversViewport && !intersectsPanel) continue;
          const testPoints: Array<[string, number, number]> = [
            ["center", cb.x + cb.width / 2, cb.y + cb.height / 2],
          ];
          if (intersectsPanel) {
            const left = Math.max(cb.x, panelBox.x);
            const right = Math.min(cb.right, panelBox.right);
            const top = Math.max(cb.y, panelBox.y);
            const bottom = Math.min(cb.bottom, panelBox.bottom);
            testPoints.push(
              ["overlap-center", (left + right) / 2, (top + bottom) / 2],
              ["overlap-left", left + 1, (top + bottom) / 2],
              ["overlap-right", right - 1, (top + bottom) / 2],
              ["overlap-top", (left + right) / 2, top + 1],
              ["overlap-bottom", (left + right) / 2, bottom - 1],
            );
          }
          for (const [pointName, x, y] of testPoints) {
            if (x < 0 || y < 0 || x >= viewport.width || y >= viewport.height) continue;
            const hit = document.elementFromPoint(x, y);
            if (hit === null) continue;
            const hitChrome =
              hit !== null && !(hit === root || root.contains(hit)) ? chromeMatch(hit) : null;
            if (hitChrome !== null) {
              chromeViolations.push(
                `${labelOf(el)} ${pointName} (${round(x)},${round(y)}) hit ${hitChrome}`,
              );
              break;
            }
          }
        }
      }

      // Fundo: interativos fora do overlay devem estar inert/aria-hidden ou
      // cobertos pelo overlay/backdrop (hit-test no centro não chega neles).
      const interactiveSelector =
        "button, a[href], input, select, textarea, summary, [tabindex]:not([tabindex='-1']), [role='button']";
      let backgroundInteractive = 0;
      let backgroundInert = 0;
      let backgroundCovered = 0;
      const backgroundViolations: string[] = [];
      const backdropCandidate = root.parentElement;
      for (const el of document.querySelectorAll<HTMLElement>(interactiveSelector)) {
        if (root.contains(el) || el === root) continue;
        if (allowBg.some((sel) => el.closest(sel) !== null)) continue;
        if (!visible(el) || !visible(panel)) continue;
        backgroundInteractive += 1;
        const inert = el.closest("[inert]") !== null || el.closest('[aria-hidden="true"]') !== null;
        if (inert) {
          backgroundInert += 1;
          continue;
        }
        const b = boxOf(el);
        const hx = Math.max(0, Math.min(viewport.width - 1, b.x + b.width / 2));
        const hy = Math.max(0, Math.min(viewport.height - 1, b.y + b.height / 2));
        const hit = document.elementFromPoint(hx, hy);
        const covered =
          hit !== null &&
          (hit === root ||
            root.contains(hit) ||
            (backdropCandidate !== null &&
              (hit === backdropCandidate || backdropCandidate.contains(hit))));
        if (covered) backgroundCovered += 1;
        else backgroundViolations.push(`${labelOf(el)} center (${round(hx)},${round(hy)})`);
      }

      const active = document.activeElement;
      const activeInside = active !== null && (active === dialog || dialog.contains(active));
      const doc = document.scrollingElement as HTMLElement;
      const documentScroll = {
        width: doc.scrollWidth,
        height: doc.scrollHeight,
        innerWidth: viewport.width,
        innerHeight: viewport.height,
        scrollX: window.scrollX,
        scrollY: window.scrollY,
      };

      const findScrollables = () => {
        const result: Array<{
          label: string;
          scrollHeight: number;
          clientHeight: number;
          overflowY: string;
          canScroll: boolean;
        }> = [];
        for (const el of [panel, ...panel.querySelectorAll<HTMLElement>("*")]) {
          const style = getComputedStyle(el);
          const scrollableStyle =
            style.overflowY === "auto" ||
            style.overflowY === "scroll" ||
            style.overflowY === "overlay";
          if (!scrollableStyle) continue;
          if (el.scrollHeight <= el.clientHeight + 1) continue;
          result.push({
            label: labelOf(el),
            scrollHeight: el.scrollHeight,
            clientHeight: el.clientHeight,
            overflowY: style.overflowY,
            canScroll: true,
          });
        }
        if (
          result.length === 0 &&
          (getComputedStyle(panel).overflowY === "auto" ||
            getComputedStyle(panel).overflowY === "scroll") &&
          panel.scrollHeight > panel.clientHeight + 1
        ) {
          result.push({
            label: labelOf(panel),
            scrollHeight: panel.scrollHeight,
            clientHeight: panel.clientHeight,
            overflowY: getComputedStyle(panel).overflowY,
            canScroll: true,
          });
        }
        return result;
      };
      const scrollables = findScrollables();
      let pageScrolledOnInternalScroll = false;
      let actionsVisibleAfterScroll = true;
      const beforeScrollY = window.scrollY;
      const scrollEl = [...panel.querySelectorAll<HTMLElement>("*")].find((el) => {
        const style = getComputedStyle(el);
        return (
          (style.overflowY === "auto" ||
            style.overflowY === "scroll" ||
            style.overflowY === "overlay") &&
          el.scrollHeight > el.clientHeight + 1
        );
      });
      if (scrollEl !== undefined) {
        const previous = scrollEl.scrollTop;
        scrollEl.scrollTop = scrollEl.scrollHeight;
        scrollEl.dispatchEvent(new Event("scroll", { bubbles: true }));
        if (window.scrollY !== beforeScrollY) pageScrolledOnInternalScroll = true;
        for (const [name] of actionEls) {
          const el = actionEls.get(name)!;
          const b = boxOf(el);
          const hit = document.elementFromPoint(
            Math.max(0, Math.min(viewport.width - 1, b.x + b.width / 2)),
            Math.max(0, Math.min(viewport.height - 1, b.y + b.height / 2)),
          );
          const inView =
            b.x >= -1 &&
            b.y >= -1 &&
            b.right <= viewport.width + 1 &&
            b.bottom <= viewport.height + 1;
          if (!inView || hit === null || !(hit === el || el.contains(hit))) {
            actionsVisibleAfterScroll = false;
          }
        }
        scrollEl.scrollTop = previous;
      }

      const targets: Array<{
        label: string;
        box: typeof rootBox;
        hit: boolean;
        inRoot: boolean;
        inPanel: boolean;
        inViewport: boolean;
        minWidth: boolean;
        minHeight: boolean;
        clipped: boolean;
        scrollableAncestor: boolean;
        fullyVisibleInScroll: boolean;
      }> = [];
      if (!skipTargets) {
        const ignore = ignoreTargets ? [...root.querySelectorAll(ignoreTargets)] : [];
        const scrollAncestorOf = (el: Element): HTMLElement | null => {
          let cur = el.parentElement;
          while (cur !== null && cur !== panel.parentElement) {
            if (cur === root && el !== root) break;
            const style = getComputedStyle(cur);
            if (
              (style.overflowY === "auto" ||
                style.overflowY === "scroll" ||
                style.overflowY === "overlay") &&
              cur.scrollHeight > cur.clientHeight + 1
            ) {
              return cur;
            }
            cur = cur.parentElement;
          }
          return null;
        };
        for (const el of root.querySelectorAll<HTMLElement>(
          "button, a[href], [role='button'], input[type='button'], input[type='submit']",
        )) {
          if (!visible(el)) continue;
          if (ignore.some((other) => other === el || other.contains(el))) continue;
          if ([...actionEls.values()].includes(el)) continue;
          const b = boxOf(el);
          const hit = document.elementFromPoint(
            Math.max(0, Math.min(viewport.width - 1, b.x + b.width / 2)),
            Math.max(0, Math.min(viewport.height - 1, b.y + b.height / 2)),
          );
          const scroller = scrollAncestorOf(el);
          const scrollerBox = scroller !== null ? boxOf(scroller) : null;
          targets.push({
            label: labelOf(el),
            box: b,
            hit: hit !== null && (hit === el || el.contains(hit)),
            inRoot: inside(b, rootBox),
            inPanel: inside(b, panelBox),
            inViewport: inside(b, vpBox),
            minWidth: b.width >= minTarget - 0.5,
            minHeight: b.height >= minTarget - 0.5,
            clipped: el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1,
            scrollableAncestor: scroller !== null,
            fullyVisibleInScroll:
              scrollerBox === null
                ? true
                : b.x >= scrollerBox.x - 1 &&
                  b.y >= scrollerBox.y - 1 &&
                  b.right <= scrollerBox.right + 1 &&
                  b.bottom <= scrollerBox.bottom + 1,
          });
        }
      }

      const rootOverflowingChildren: Array<{ label: string; box: typeof rootBox }> = [];
      for (const el of root.querySelectorAll<HTMLElement>("*")) {
        if (!visible(el)) continue;
        const b = boxOf(el);
        if (b.width <= 0 || b.height <= 0) continue;
        if (b.x >= rootBox.x - 1 && b.right <= rootBox.right + 1) continue;
        rootOverflowingChildren.push({ label: labelOf(el), box: b });
      }

      const labelledBy = dialog.getAttribute("aria-labelledby");
      const accessibleName =
        norm(dialog.getAttribute("aria-label")) ||
        (labelledBy
          ? norm(
              labelledBy
                .split(/\s+/)
                .map((id) => document.getElementById(id)?.textContent ?? "")
                .join(" "),
            )
          : "") ||
        norm(dialog.getAttribute("title"));

      return {
        name,
        viewport,
        box: rootBox,
        panelBox,
        dialogRole: dialog.getAttribute("role"),
        ariaModal: dialog.getAttribute("aria-modal"),
        accessibleName,
        activeInside,
        activeLabel: active !== null ? labelOf(active) : "none",
        rootLabel: labelOf(root),
        points,
        actions,
        chromeViolations,
        backgroundInteractive,
        backgroundInert,
        backgroundCovered,
        backgroundViolations,
        documentScroll,
        rootOverflowX: root.scrollWidth - root.clientWidth,
        panelOverflowX: panel.scrollWidth - panel.clientWidth,
        rootOverflowingChildren,
        scrollables,
        pageScrolledOnInternalScroll,
        actionsVisibleAfterScroll,
        targets,
      };
    },
    {
      name: options.name,
      rootSelector: options.root,
      panelSelector: options.panel,
      dialogSelector: options.dialog,
      actionNames: options.actions ?? [],
      chromeSelectors,
      allowBackground,
      minTarget,
      ignoreTargets: options.ignoreTargets ?? "",
      skipTargets: options.skipTargets ?? false,
    },
  );
}

/**
 * Assere os critérios da issue #1051 para um overlay:
 * (a) topmost sobre chrome/marcadores, (b) fechar/ações dentro do viewport e do
 * modal, hit-testáveis, (c) fundo inert/coberto + foco preso, (d) sem overflow
 * horizontal e scroll interno com ações visíveis, (e) alvos >=44px, foco inicial,
 * ARIA/role/aria-modal/label.
 */
export async function assertOverlay(page: Page, options: OverlayOptions): Promise<OverlayAudit> {
  const audit = await auditOverlay(page, options);
  const label = options.name;
  const modal = options.modal ?? true;
  const requireDialogRole = options.requireDialogRole ?? modal;
  const minTarget = options.minTarget ?? 44;

  expect(audit.box, `${label}: overlay is visible`).not.toBeNull();
  expect(audit.panelBox, `${label}: panel is visible`).not.toBeNull();
  const maxRootOverflowX = options.maxOverflowX ?? 2;
  const maxPanelOverflowX = options.maxOverflowX ?? 1;
  expect(audit.rootOverflowX, `${label}: overlay horizontal overflow`).toBeLessThanOrEqual(
    maxRootOverflowX,
  );
  expect(audit.panelOverflowX, `${label}: panel horizontal overflow`).toBeLessThanOrEqual(
    maxPanelOverflowX,
  );
  if (options.requireChildrenInsideRoot ?? false) {
    const outside = audit.rootOverflowingChildren.map(
      (child) => `${child.label} [${child.box.x}..${child.box.right}]`,
    );
    expect(
      outside,
      `${label}: children inside overlay rect (root [${audit.box!.x}..${audit.box!.right}])`,
    ).toEqual([]);
  }
  expect(boxInsideViewport(audit.box!, audit.viewport), `${label}: overlay inside viewport`).toBe(
    true,
  );
  expect(
    boxInsideViewport(audit.panelBox!, audit.viewport),
    `${label}: panel inside viewport`,
  ).toBe(true);
  expect(audit.chromeViolations, `${label}: board chrome above overlay`).toEqual([]);

  // Ações pedidas pelo nome: presentes, dentro do modal e do viewport, clicáveis, >=44px.
  for (const name of options.actions ?? []) {
    const action = audit.actions.find((entry) => entry.label === name);
    expect(action, `${label}: action "${name}" exists`).toBeDefined();
    if (action === undefined) continue;
    expect(action.inRoot, `${label}: "${name}" inside overlay`).toBe(true);
    if (!(options.allowOutsidePanel ?? []).includes(name)) {
      expect(action.inPanel, `${label}: "${name}" inside panel`).toBe(true);
    }
    expect(action.inViewport, `${label}: "${name}" inside viewport`).toBe(true);
    expect(action.hit, `${label}: "${name}" is hit-testable`).toBe(true);
    if (!options.skipTargets) {
      expect(action.box.width, `${label}: "${name}" width >= ${minTarget}`).toBeGreaterThanOrEqual(
        minTarget - 0.5,
      );
      expect(
        action.box.height,
        `${label}: "${name}" height >= ${minTarget}`,
      ).toBeGreaterThanOrEqual(minTarget - 0.5);
    }
  }
  for (const point of audit.points) {
    expect(point.insideRoot, `${label}: ${point.label} is topmost overlay (hit ${point.hit})`).toBe(
      true,
    );
    expect(point.chrome, `${label}: ${point.label} covered by chrome (${point.chrome})`).toBeNull();
    if (point.label.startsWith("action:")) {
      expect(point.hitSelf, `${label}: ${point.label} center hits itself (hit ${point.hit})`).toBe(
        true,
      );
    }
  }

  if (modal) {
    expect(
      audit.documentScroll.width,
      `${label}: document horizontal overflow`,
    ).toBeLessThanOrEqual(audit.viewport.width + 1);
    if (!options.allowPageScroll) {
      expect(audit.documentScroll.height, `${label}: page vertical scroll`).toBeLessThanOrEqual(
        audit.viewport.height + 1,
      );
      expect(audit.documentScroll.scrollX, `${label}: page scrollX`).toBe(0);
      expect(audit.documentScroll.scrollY, `${label}: page scrollY`).toBe(0);
    }
    if (requireDialogRole) {
      expect(["dialog", "alertdialog"], `${label}: role dialog`).toContain(audit.dialogRole);
      expect(audit.ariaModal, `${label}: aria-modal`).toBe("true");
      expect(audit.accessibleName.length, `${label}: accessible name`).toBeGreaterThan(0);
    }
    if (!options.allowFocusOutside) {
      expect(audit.activeInside, `${label}: initial focus inside (${audit.activeLabel})`).toBe(
        true,
      );
    }
    if (options.requireInert) {
      expect(
        audit.backgroundViolations,
        `${label}: background interactive elements not inert/covered`,
      ).toEqual([]);
      expect(
        audit.backgroundInteractive,
        `${label}: background elements inspected`,
      ).toBeGreaterThan(0);
      expect(audit.backgroundInert, `${label}: background inert elements`).toBeGreaterThan(0);
    } else {
      expect(audit.backgroundViolations, `${label}: background reachable by click`).toEqual([]);
    }
    // Foco preso: Tab permanece dentro do dialog/overlay.
    const dialogSelector = options.dialog ?? options.root;
    if (!options.allowFocusOutside) {
      for (let i = 0; i < 4; i += 1) {
        await page.keyboard.press("Tab");
        const inside = await page.evaluate((selector) => {
          const dialog = document.querySelector(selector);
          const active = document.activeElement;
          return (
            dialog !== null && active !== null && (active === dialog || dialog.contains(active))
          );
        }, options.root);
        expect(inside, `${label}: focus trap stays in overlay after Tab ${i + 1}`).toBe(true);
      }
    }
    void dialogSelector;
  } else {
    expect(
      audit.documentScroll.width,
      `${label}: document horizontal overflow`,
    ).toBeLessThanOrEqual(audit.viewport.width + 1);
    if (!options.allowPageScroll) {
      expect(audit.documentScroll.height, `${label}: page vertical scroll`).toBeLessThanOrEqual(
        audit.viewport.height + 1,
      );
    }
  }

  expect(audit.pageScrolledOnInternalScroll, `${label}: internal scroll moved page`).toBe(false);
  expect(
    audit.actionsVisibleAfterScroll,
    `${label}: actions stay visible after internal scroll`,
  ).toBe(true);

  if (!options.skipTargets) {
    for (const target of audit.targets) {
      if (!target.scrollableAncestor) {
        expect(target.inRoot, `${label}: target ${target.label} inside overlay`).toBe(true);
        expect(target.inPanel, `${label}: target ${target.label} inside panel`).toBe(true);
        expect(target.inViewport, `${label}: target ${target.label} inside viewport`).toBe(true);
        expect(target.hit, `${label}: target ${target.label} hit-testable`).toBe(true);
      } else if (target.inViewport && target.fullyVisibleInScroll) {
        expect(target.inPanel, `${label}: target ${target.label} inside panel`).toBe(true);
        expect(target.hit, `${label}: target ${target.label} hit-testable`).toBe(true);
      }
      expect(target.minWidth, `${label}: target ${target.label} width >= ${minTarget}`).toBe(true);
      expect(target.minHeight, `${label}: target ${target.label} height >= ${minTarget}`).toBe(
        true,
      );
    }
  }
  return audit;
}

/** Clica no centro de um locator (como um dedo/mouse real) e confirma o hit-test antes. */
export async function clickCentre(locator: Locator): Promise<void> {
  const box = await locator.boundingBox();
  expect(box, "control bounding box").not.toBeNull();
  const page = locator.page();
  const hit = await locator.evaluate(
    (node, point) => {
      const el = document.elementFromPoint(point.x, point.y);
      return el !== null && (el === node || node.contains(el));
    },
    { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 },
  );
  expect(hit, "center hit-test reaches the control").toBe(true);
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
}

export async function resizeAndTheme(
  page: Page,
  viewport: { width: number; height: number },
  theme: OverlayTheme,
): Promise<void> {
  await page.setViewportSize({ width: viewport.width, height: viewport.height });
  await setOverlayTheme(page, theme);
  await page.waitForTimeout(60);
}
