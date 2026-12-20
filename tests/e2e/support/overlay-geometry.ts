/** Geometria pura da matriz de overlays (#1051), sem dependência do Playwright. */
export interface OverlayBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly right: number;
  readonly bottom: number;
}

export function contains(outer: OverlayBox, inner: OverlayBox, tolerance = 1): boolean {
  return (
    inner.x >= outer.x - tolerance &&
    inner.y >= outer.y - tolerance &&
    inner.right <= outer.right + tolerance &&
    inner.bottom <= outer.bottom + tolerance
  );
}

export function intersects(a: OverlayBox, b: OverlayBox, tolerance = 0.5): boolean {
  return (
    Math.min(a.right, b.right) - Math.max(a.x, b.x) > tolerance &&
    Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y) > tolerance
  );
}

export function boxInsideViewport(
  box: OverlayBox,
  viewport: { width: number; height: number },
): boolean {
  return contains(
    {
      x: 0,
      y: 0,
      width: viewport.width,
      height: viewport.height,
      right: viewport.width,
      bottom: viewport.height,
    },
    box,
  );
}

export function box(x: number, y: number, width: number, height: number): OverlayBox {
  return { x, y, width, height, right: x + width, bottom: y + height };
}
