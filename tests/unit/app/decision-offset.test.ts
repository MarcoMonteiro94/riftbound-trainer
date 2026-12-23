import { describe, expect, it } from "vitest";
import { decisionOffset, type Box } from "@/components/table/decision-offset";

// #1451: o painel Decision do desktop sai do centro só para descobrir um alvo, e só o mínimo.
const box = (left: number, top: number, right: number, bottom: number): Box => ({
  left,
  top,
  right,
  bottom,
});

const bounds = box(0, 0, 1000, 800);
const centred = box(300, 300, 700, 500);
const solve = (targets: Box[], keepClear: Box[] = []) =>
  decisionOffset({ panel: centred, bounds, targets, keepClear });

describe("decisionOffset (#1451)", () => {
  it("stays in the centre when it covers no target", () => {
    expect(solve([])).toEqual({ x: 0, y: 0 });
    expect(solve([box(100, 100, 200, 200), box(720, 300, 800, 400)])).toEqual({ x: 0, y: 0 });
  });

  it("stays in the centre when it only covers something to keep clear", () => {
    expect(solve([], [box(0, 480, 1000, 540)])).toEqual({ x: 0, y: 0 });
  });

  it("stays in the centre when it only grazes a target that is still easy to click", () => {
    // Menos de um quarto do alvo debaixo do painel: o miolo continua à mostra.
    expect(solve([box(240, 340, 320, 460)])).toEqual({ x: 0, y: 0 });
    expect(solve([box(400, 485, 500, 551)])).toEqual({ x: 0, y: 0 });
  });

  it("moves the least that uncovers the whole target, with a 4px gap", () => {
    // O alvo entra 50px pela esquerda do painel: 54px para a direita o descobrem.
    expect(solve([box(270, 340, 350, 460)])).toEqual({ x: 54, y: 0 });
    // O alvo entra 50px por baixo: sobe 54px.
    expect(solve([box(450, 450, 550, 540)])).toEqual({ x: 0, y: -54 });
  });

  it("uncovers every target at once", () => {
    const offset = solve([box(270, 340, 350, 460), box(450, 450, 550, 540)]);
    expect(offset).toEqual({ x: 54, y: -54 });
  });

  it("never covers what must be kept clear while displaced", () => {
    // Descer 54px tira o alvo do topo, mas entraria na faixa: a saída é para o lado.
    const offset = solve([box(260, 260, 340, 350)], [box(0, 510, 1000, 560)]);
    expect(offset).toEqual({ x: 44, y: 0 });
  });

  it("stays inside the bounds", () => {
    // Ir para a esquerda sairia da janela; sobra a direita.
    const panel = box(10, 300, 410, 500);
    const offset = decisionOffset({
      panel,
      bounds,
      targets: [box(380, 0, 440, 800)],
      keepClear: [],
    });
    expect(offset).toEqual({ x: 434, y: 0 });
  });

  it("keeps the centre when no position frees the targets", () => {
    expect(solve([box(0, 0, 1000, 800)])).toEqual({ x: 0, y: 0 });
    // Alvos dos dois lados, sem espaço acima nem abaixo.
    expect(
      decisionOffset({
        panel: centred,
        bounds: box(0, 290, 1000, 510),
        targets: [box(0, 380, 320, 420), box(680, 380, 1000, 420)],
        keepClear: [],
      }),
    ).toEqual({ x: 0, y: 0 });
  });

  // Medidas reais (1280x720, garen-weaponmaster, seed 8005): o centro já cobre a faixa.
  it("covers the action band when that is the only way to free the targets, never the toast", () => {
    const panel = box(234, 202, 794, 518);
    const row = [116, 173, 231, 289, 346, 404, 461];
    const rights = [169, 226, 284, 341, 399, 457, 514];
    const targets = [
      box(308, 307, 353, 370),
      ...row.map((left, index) => box(left, 433, rights[index]!, 506)),
    ];
    const toast = box(460, 8, 820, 70);
    const offset = decisionOffset({
      panel,
      bounds: box(4, 4, 1024, 716),
      targets,
      preferClear: [box(110, 382, 918, 427), box(434, 385, 594, 424)],
      keepClear: [toast],
    });
    expect(offset).toEqual({ x: 123, y: -89 });
  });
});
