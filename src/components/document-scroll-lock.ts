/**
 * #1068: locks document scrolling while a modal overlay is open. Fixing the
 * body at the current offset keeps the visual position and stops wheel, touch,
 * keyboard and programmatic scroll, including on iOS; the scrollbar width is
 * compensated so the page behind does not shift. Wheel/touch on the backdrop
 * are blocked without freezing scrolling inside the overlay's own scrollable
 * panel, and everything (styles and offset) is restored on close/unmount/Esc.
 */

/** Whether `target` sits inside a vertically scrollable part of the overlay. */
function isScrollableWithin(target: EventTarget | null, boundary: HTMLElement): boolean {
  let node = target instanceof Element ? target : null;
  while (node !== null && node !== boundary) {
    if (node instanceof HTMLElement) {
      const style = window.getComputedStyle(node);
      if (
        (style.overflowY === "auto" || style.overflowY === "scroll") &&
        node.scrollHeight > node.clientHeight + 1
      ) {
        return true;
      }
    }
    node = node.parentElement;
  }
  return false;
}

export function lockDocumentScroll(backdrop: HTMLElement): () => void {
  const html = document.documentElement;
  const body = document.body;
  const scrollX = window.scrollX;
  const scrollY = window.scrollY;
  const scrollbarWidth =
    html.clientWidth > 0 ? Math.max(0, window.innerWidth - html.clientWidth) : 0;
  const previous = {
    htmlOverflow: html.style.overflow,
    bodyOverflow: body.style.overflow,
    bodyPosition: body.style.position,
    bodyTop: body.style.top,
    bodyLeft: body.style.left,
    bodyRight: body.style.right,
    bodyWidth: body.style.width,
    bodyPaddingRight: body.style.paddingRight,
  };
  if (scrollbarWidth > 0) {
    const padding = Number.parseFloat(window.getComputedStyle(body).paddingRight) || 0;
    body.style.paddingRight = `${padding + scrollbarWidth}px`;
  }
  html.style.overflow = "hidden";
  body.style.overflow = "hidden";
  body.style.position = "fixed";
  body.style.top = `-${scrollY}px`;
  body.style.left = "0";
  body.style.right = "0";
  body.style.width = "auto";
  const onWheel = (event: WheelEvent) => {
    if (event.ctrlKey || isScrollableWithin(event.target, backdrop)) return;
    event.preventDefault();
  };
  const onTouchMove = (event: TouchEvent) => {
    if (isScrollableWithin(event.target, backdrop)) return;
    if (event.cancelable) event.preventDefault();
  };
  backdrop.addEventListener("wheel", onWheel, { passive: false });
  backdrop.addEventListener("touchmove", onTouchMove, { passive: false });
  return () => {
    backdrop.removeEventListener("wheel", onWheel);
    backdrop.removeEventListener("touchmove", onTouchMove);
    html.style.overflow = previous.htmlOverflow;
    body.style.overflow = previous.bodyOverflow;
    body.style.position = previous.bodyPosition;
    body.style.top = previous.bodyTop;
    body.style.left = previous.bodyLeft;
    body.style.right = previous.bodyRight;
    body.style.width = previous.bodyWidth;
    body.style.paddingRight = previous.bodyPaddingRight;
    if (scrollX !== 0 || scrollY !== 0) window.scrollTo(scrollX, scrollY);
  };
}
