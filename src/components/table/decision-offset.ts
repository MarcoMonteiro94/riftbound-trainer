/**
 * #1451: onde o painel Decision do desktop abre quando o centro cobre um alvo na mesa (o
 * miolo dele: a borda de baixo do painel raspando uma runa não a impede de ser clicada):
 * o menor deslocamento que deixa todos os alvos descobertos, sem sair da área do board
 * nem cobrir o que precisa ficar à vista. Sem posição possível, fica no centro (valem a
 * lista e o Minimize). Geometria pura; quem mede o DOM é `use-decision-offset.ts`.
 */
export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface Offset {
  readonly x: number;
  readonly y: number;
}

export interface DecisionOffsetInput {
  /** O painel na posição central. */
  readonly panel: Box;
  /** A área de onde o painel deslocado não sai. */
  readonly bounds: Box;
  /** Os alvos legais na mesa. */
  readonly targets: readonly Box[];
  /** O que o painel deslocado nunca cobre (o aviso de alvo, que tem o Cancel). */
  readonly keepClear: readonly Box[];
  /**
   * O que ele só cobre se for o único jeito de descobrir os alvos (a faixa de ação, que o
   * painel no centro em geral já cobre).
   */
  readonly preferClear?: readonly Box[];
}

const GAP = 4;
const CENTRE: Offset = { x: 0, y: 0 };

const overlaps = (a: Box, b: Box): boolean =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/** O miolo do alvo (metade central em cada eixo), onde a pessoa clica. */
const core = ({ left, top, right, bottom }: Box): Box => {
  const x = (right - left) / 4;
  const y = (bottom - top) / 4;
  return { left: left + x, top: top + y, right: right - x, bottom: bottom - y };
};

export function decisionOffset({
  panel,
  bounds,
  targets,
  keepClear,
  preferClear = [],
}: DecisionOffsetInput): Offset {
  if (!targets.some((target) => overlaps(panel, core(target)))) return CENTRE;
  const required = [...targets, ...keepClear];
  return (
    nearestFree(panel, bounds, [...required, ...preferClear]) ??
    nearestFree(panel, bounds, required) ??
    CENTRE
  );
}

/** O menor deslocamento, dentro dos limites, que não cobre nenhum obstáculo. */
function nearestFree(panel: Box, bounds: Box, obstacles: readonly Box[]): Offset | null {
  // O menor deslocamento sempre encosta o painel na borda de um obstáculo (ou não anda no eixo).
  const xs = [
    0,
    ...obstacles.flatMap((o) => [o.right + GAP - panel.left, o.left - GAP - panel.right]),
  ];
  const ys = [
    0,
    ...obstacles.flatMap((o) => [o.bottom + GAP - panel.top, o.top - GAP - panel.bottom]),
  ];
  let best: Offset | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const x of xs) {
    for (const y of ys) {
      const distance = x * x + y * y;
      if (distance >= bestDistance) continue;
      const moved = {
        left: panel.left + x,
        top: panel.top + y,
        right: panel.right + x,
        bottom: panel.bottom + y,
      };
      if (moved.left < bounds.left || moved.right > bounds.right) continue;
      if (moved.top < bounds.top || moved.bottom > bounds.bottom) continue;
      if (obstacles.some((o) => overlaps(moved, o))) continue;
      best = { x, y };
      bestDistance = distance;
    }
  }
  return best;
}
