/**
 * Geometria pura do leque de unidades do battlefield (#1341), no mesmo espírito
 * de `rune-row.ts`: cada unidade pronta ocupa a largura do card em pé; exausta é
 * o mesmo card virado 90°, então ocupa a altura do card. Uma pilha de cópias
 * idênticas (#683) é um item só: a carta de cima ocupa a largura visual e as
 * bordas aparecem atrás com `PILE_EDGE_STEP` px cada. A faixa à mostra de cada
 * item (a distância até o próximo, o último inteiro) precisa caber em
 * `minVisible`; para uma pilha vale a faixa da carta de cima.
 *
 * Quando não cabe numa fileira, a saída é, nesta ordem: os cards encolhem até
 * caberem com a faixa mínima; se nem no menor tamanho aceitável couberem, a
 * linha quebra em duas fileiras. Com `lowerRow` (#1396) a segunda usa a largura maior.
 * Nada aqui depende do DOM.
 */

export const PILE_EDGE_STEP = 4;

export interface UnitFanItem {
  /** `true` quando a unidade está exausta (virada 90°). */
  readonly exhausted: boolean;
  /** Quantas bordas de 4px aparecem atrás da carta de cima (0 = unidade solta). */
  readonly pileEdges?: number;
}

export interface UnitFanInput {
  /** Largura disponível para uma fileira normal. */
  readonly availableWidth: number;
  /** Largura disponível quando a linha precisa de duas fileiras (padrão: a normal). */
  readonly rowsWidth?: number;
  /** Altura disponível para todas as fileiras desta linha (padrão: infinita). */
  readonly availableHeight?: number;
  /** Largura do card em pé (pronto). */
  readonly cardWidth: number;
  /** Altura do card em pé; é também a largura do card exausto virado 90°. */
  readonly cardHeight: number;
  /** Espaço entre cards quando não há sobreposição. */
  readonly gap?: number;
  /** Faixa mínima que precisa ficar à mostra em cada item, em px. */
  readonly minVisible?: number;
  /** Espaço vertical entre duas fileiras. */
  readonly rowGap?: number;
  /** Recuo à esquerda (ex.: o Facedown no celular deitado), em px. */
  readonly insetLeft?: number;
  /**
   * #1396: espaço mais largo abaixo do Facedown, para quando o leque não cabe ao lado
   * dele (quem chama decide). São sempre duas fileiras: a segunda começa `extend` px à esquerda do contêiner (a largura
   * cresce o mesmo tanto) e nunca acima de `minTop`.
   */
  readonly lowerRow?: { readonly extend: number; readonly minTop: number };
  readonly items: readonly UnitFanItem[];
}

export interface UnitFanPlacement {
  readonly index: number;
  readonly row: number;
  /** Borda esquerda do item (início da pilha) dentro do contêiner, centralizado na fileira. */
  readonly left: number;
  /** Largura total do item: o card visual mais as bordas da pilha. */
  readonly width: number;
  /** Largura visual do card (sem as bordas da pilha), já na escala final. */
  readonly visualWidth: number;
  /** Faixa à mostra do item (a última mostra a largura inteira). */
  readonly visible: number;
  /** Faixa à mostra da carta de cima (vale para o requisito de 24px). */
  readonly topVisible: number;
  readonly top: number;
}

export interface UnitFanRowLayout {
  readonly indices: readonly number[];
  readonly offsets: readonly number[];
  readonly widths: readonly number[];
  readonly visible: readonly number[];
  readonly step: number | null;
  readonly width: number;
}

export interface UnitFanLayout {
  readonly scale: number;
  /** Largura e altura visuais do card (já escaladas), em px. */
  readonly cardWidth: number;
  readonly cardHeight: number;
  readonly rows: readonly UnitFanRowLayout[];
  readonly placements: readonly UnitFanPlacement[];
  readonly width: number;
  readonly height: number;
  readonly rowGap: number;
  /** `false` quando nem duas fileiras no menor tamanho aceitável couberam (fallback). */
  readonly feasible: boolean;
  /** Usa a largura larga (rowsWidth), que avança sobre a arte do battlefield. */
  readonly wide: boolean;
}

const EPS = 1e-6;

/** Distribui larguras em uma fileira: lado a lado com `gap`, ou um passo comum de sobreposição. */
export function fanRow(
  widths: readonly number[],
  available: number,
  gap: number,
): Omit<UnitFanRowLayout, "indices"> {
  if (widths.length === 0) {
    return { offsets: [], widths: [], visible: [], step: null, width: 0 };
  }
  const natural = widths.slice(0, -1).map((width) => width + gap);
  const totalNatural = natural.reduce((sum, step) => sum + step, 0) + widths[widths.length - 1]!;
  const place = (step: number | null) => {
    const steps = natural.map((length) => (step === null ? length : Math.min(length, step)));
    const offsets: number[] = [];
    let at = 0;
    let width = 0;
    widths.forEach((box, index) => {
      offsets.push(at);
      width = Math.max(width, at + box);
      if (index < steps.length) at += steps[index]!;
    });
    const visible = widths.map((box, index) =>
      index < steps.length ? Math.min(box, steps[index]!) : box,
    );
    return { offsets, visible, width };
  };
  if (totalNatural <= available + EPS) {
    return { ...place(null), widths: [...widths], step: null };
  }
  let low = 0;
  let high = Math.max(...natural);
  for (let round = 0; round < 40; round++) {
    const middle = (low + high) / 2;
    if (place(middle).width <= available + EPS) low = middle;
    else high = middle;
  }
  return { ...place(low), widths: [...widths], step: low };
}

interface FitOptions {
  readonly cardWidth: number;
  readonly cardHeight: number;
  readonly availableHeight: number;
  readonly minVisible: number;
  readonly rowGap: number;
  readonly gap: number;
  readonly insetLeft: number;
  readonly items: readonly UnitFanItem[];
  readonly lowerRow?: UnitFanInput["lowerRow"];
}

/** Topo da segunda fileira (ou de cada uma) na altura de card dada. */
function rowTop(row: number, cardHeight: number, rowGap: number, minTop = 0): number {
  return row === 0 ? 0 : Math.max(row * (cardHeight + rowGap), minTop);
}

function visualBases(input: Pick<UnitFanInput, "cardWidth" | "cardHeight" | "items">) {
  return input.items.map((item) => (item.exhausted ? input.cardHeight : input.cardWidth));
}

function leadingOf(item: UnitFanItem): number {
  return (item.pileEdges ?? 0) * PILE_EDGE_STEP;
}

function minScaleFor(bases: readonly number[], minVisible: number): number {
  const narrowest = Math.min(...bases);
  if (narrowest <= 0) return 1;
  return minVisible / narrowest;
}

/** Disposição de uma fileira na escala pedida, ou null se algum item fica com faixa < minVisible. */
function rowAt(
  bases: readonly number[],
  indices: readonly number[],
  options: FitOptions,
  scale: number,
  rowWidth: number,
): { layout: ReturnType<typeof fanRow>; visuals: number[]; leadings: number[] } | null {
  const budget = rowWidth - options.insetLeft;
  if (!(budget > 0)) return null;
  const visuals = indices.map((index) => bases[index]! * scale);
  const leadings = indices.map((index) => leadingOf(options.items[index]!));
  if (visuals.some((visual) => visual < options.minVisible - 0.001)) return null;
  const widths = visuals.map((visual, position) => visual + leadings[position]!);
  const layout = fanRow(widths, budget, options.gap);
  if (layout.width > budget + 0.01) return null;
  for (let position = 0; position < indices.length; position++) {
    const visible = layout.visible[position]!;
    const topVisible = Math.min(visuals[position]!, Math.max(0, visible - leadings[position]!));
    const overlapped =
      position < indices.length - 1 &&
      layout.offsets[position + 1]! - layout.offsets[position]! < widths[position]! - 0.001;
    const required = options.minVisible + (overlapped ? 1 : 0);
    if (topVisible < required - 0.001) return null;
  }
  return { layout, visuals, leadings };
}

function feasibleAt(
  bases: readonly number[],
  splits: readonly (readonly number[])[],
  rowWidth: number,
  options: FitOptions,
  scale: number,
): boolean {
  if (!(scale > 0)) return false;
  const cardHeight = options.cardHeight * scale;
  const height =
    rowTop(splits.length - 1, cardHeight, options.rowGap, options.lowerRow?.minTop) + cardHeight;
  if (Number.isFinite(options.availableHeight) && height > options.availableHeight + 0.01) {
    return false;
  }
  for (const [row, indices] of splits.entries()) {
    const width = rowWidth + (row === 0 ? 0 : (options.lowerRow?.extend ?? 0));
    if (rowAt(bases, indices, options, scale, width) === null) return false;
  }
  return true;
}

function bestScale(
  bases: readonly number[],
  splits: readonly (readonly number[])[],
  rowWidth: number,
  options: FitOptions,
): number | null {
  const minimum = minScaleFor(bases, options.minVisible);
  if (minimum > 1 + EPS) return null;
  if (feasibleAt(bases, splits, rowWidth, options, 1)) return 1;
  if (!feasibleAt(bases, splits, rowWidth, options, minimum)) return null;
  let low = minimum;
  let high = 1;
  for (let round = 0; round < 36; round++) {
    const middle = (low + high) / 2;
    if (feasibleAt(bases, splits, rowWidth, options, middle)) low = middle;
    else high = middle;
  }
  return low;
}

export function unitFanLayout(input: UnitFanInput): UnitFanLayout {
  const gap = input.gap ?? 4;
  const minVisible = input.minVisible ?? 24;
  const rowGap = input.rowGap ?? 1;
  const insetLeft = Math.max(0, input.insetLeft ?? 0);
  const cardWidth = input.cardWidth;
  const cardHeight = input.cardHeight;
  const n = input.items.length;
  const bases = visualBases(input);
  const availableHeight = input.availableHeight ?? Number.POSITIVE_INFINITY;
  const empty: UnitFanLayout = {
    scale: 1,
    cardWidth,
    cardHeight,
    rows: [],
    placements: [],
    width: 0,
    height: 0,
    rowGap,
    feasible: true,
    wide: false,
  };
  if (n === 0) return empty;
  const all = bases.map((_, index) => index);
  const options: FitOptions = {
    cardWidth,
    cardHeight,
    availableHeight,
    minVisible,
    rowGap,
    gap,
    insetLeft,
    items: input.items,
    lowerRow: input.lowerRow,
  };
  // Ordem: (a) uma fileira em availableWidth na escala 1, como hoje;
  // (b) uma fileira em rowsWidth; (c) duas fileiras em rowsWidth. Entre as que
  // couberem, vence a carta maior; no empate, menos fileiras e depois a que não
  // passa por cima da arte (a ordem a, b, c já resolve os dois desempates).
  const candidates: { scale: number; splits: number[][]; rowWidths: number[]; wide: boolean }[] =
    [];
  if (!input.lowerRow && feasibleAt(bases, [all], input.availableWidth, options, 1)) {
    candidates.push({ scale: 1, splits: [all], rowWidths: [input.availableWidth], wide: false });
  }
  const rowsWidth = input.rowsWidth ?? input.availableWidth;
  const wideSingle = input.lowerRow ? null : bestScale(bases, [all], rowsWidth, options);
  if (wideSingle !== null) {
    candidates.push({ scale: wideSingle, splits: [all], rowWidths: [rowsWidth], wide: true });
  }
  if (n > 1) {
    let best: { scale: number; splits: number[][] } | null = null;
    for (let cut = 1; cut < n; cut += 1) {
      const splits = [all.slice(0, cut), all.slice(cut)];
      const scale = bestScale(bases, splits, rowsWidth, options);
      if (scale === null) continue;
      const balance = Math.abs(cut - n / 2);
      const bestBalance = best ? Math.abs(best.splits[0]!.length - n / 2) : Infinity;
      if (
        best === null ||
        scale > best.scale + 0.001 ||
        (Math.abs(scale - best.scale) <= 0.001 && balance < bestBalance)
      ) {
        best = { scale, splits };
      }
    }
    if (best !== null) {
      candidates.push({
        scale: best.scale,
        splits: best.splits,
        rowWidths: best.splits.map(() => rowsWidth),
        wide: true,
      });
    }
  }
  if (candidates.length > 0) {
    let chosen = candidates[0]!;
    for (const candidate of candidates.slice(1)) {
      if (candidate.scale > chosen.scale + 0.001) chosen = candidate;
      // Empate: a ordem a < b < c já está na ordem de preferência (menos
      // fileiras e sem passar por cima da arte primeiro).
    }
    return buildLayout(
      input,
      bases,
      chosen.splits,
      chosen.rowWidths,
      chosen.scale,
      gap,
      rowGap,
      insetLeft,
      true,
      chosen.wide,
    );
  }
  const fallbackScale = Math.min(1, Math.max(minScaleFor(bases, minVisible), EPS));
  return buildLayout(
    input,
    bases,
    [all],
    [input.availableWidth],
    fallbackScale,
    gap,
    rowGap,
    insetLeft,
    false,
    false,
  );
}

function buildLayout(
  input: UnitFanInput,
  bases: readonly number[],
  splits: readonly (readonly number[])[],
  rowWidths: readonly number[],
  scale: number,
  gap: number,
  rowGap: number,
  insetLeft: number,
  feasible: boolean,
  wide: boolean,
): UnitFanLayout {
  const cardWidth = input.cardWidth * scale;
  const cardHeight = input.cardHeight * scale;
  const rows: UnitFanRowLayout[] = [];
  const placements: UnitFanPlacement[] = new Array(input.items.length);
  let maxWidth = 0;
  splits.forEach((indices, row) => {
    const budgets = indices.map((index) => bases[index]! * scale);
    const leadings = indices.map((index) => leadingOf(input.items[index]!));
    const widths = budgets.map((visual, position) => visual + leadings[position]!);
    const extend = row === 0 ? 0 : (input.lowerRow?.extend ?? 0);
    const budgetWidth = (rowWidths[row] ?? input.availableWidth) + extend - insetLeft;
    const layout = fanRow(widths, budgetWidth, gap);
    const start = insetLeft - extend + (budgetWidth - layout.width) / 2;
    rows.push({ indices: [...indices], ...layout });
    const top = rowTop(row, cardHeight, rowGap, input.lowerRow?.minTop);
    maxWidth = Math.max(maxWidth, layout.width);
    indices.forEach((index, position) => {
      const width = layout.widths[position]!;
      const visible = layout.visible[position]!;
      const leading = leadings[position]!;
      placements[index] = {
        index,
        row,
        left: start + layout.offsets[position]!,
        width,
        visualWidth: budgets[position]!,
        visible,
        topVisible: Math.min(budgets[position]!, Math.max(0, visible - leading)),
        top,
      };
    });
  });
  return {
    scale,
    cardWidth,
    cardHeight,
    rows,
    placements,
    width: maxWidth,
    height: rowTop(splits.length - 1, cardHeight, rowGap, input.lowerRow?.minTop) + cardHeight,
    rowGap,
    feasible,
    wide,
  };
}
