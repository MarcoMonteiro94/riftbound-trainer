import { describe, expect, it } from "vitest";
import {
  box,
  boxInsideViewport,
  contains,
  intersects,
} from "../../../tests/e2e/support/overlay-geometry";

describe("overlay matrix geometry (#1051)", () => {
  it("a modal/action inside the panel and viewport passes, a leaked one fails", () => {
    const modal = box(8, 200, 374, 500);
    expect(boxInsideViewport(modal, { width: 390, height: 844 })).toBe(true);
    expect(contains(modal, box(20, 220, 200, 44))).toBe(true);
    // topo fora do viewport (orderItems que estoura para cima)
    expect(boxInsideViewport(box(8, -40, 374, 500), { width: 390, height: 844 })).toBe(false);
    // botão vazando pela borda direita do modal
    expect(contains(modal, box(360, 400, 120, 44))).toBe(false);
    // tolerância de 1px para arredondamento do browser
    expect(contains(modal, box(8.4, 200.4, 374, 500))).toBe(true);
  });

  it("detects chrome/score markers overlapping the pile viewer only where they intersect", () => {
    const trash = box(175, 505, 210, 180);
    const markerBelow = box(300, 620, 29, 29);
    const markerOver = box(300, 520, 29, 29);
    const farAway = box(10, 10, 29, 29);
    expect(intersects(trash, markerBelow)).toBe(true);
    expect(intersects(trash, markerOver)).toBe(true);
    expect(intersects(trash, farAway)).toBe(false);
    // encostar não é sobrepor
    expect(intersects(trash, box(385, 600, 20, 20))).toBe(false);
  });
});
