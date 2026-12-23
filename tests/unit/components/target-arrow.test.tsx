// @vitest-environment jsdom
/** #1407: o mesmo alvo nas duas execuções de um [Repeat] desenha uma seta só. */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TargetArrow } from "@/components/table/TargetArrow";

const view = {
  chain: { items: [{ id: "i1", frame: { targets: { first: ["c1"], "first#2": ["c1"] } } }] },
};
vi.mock("@/lib/sim/client/react", () => ({ useView: () => view }));

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe("TargetArrow", () => {
  it("draws one arrow for a target chosen by both executions", async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
      new DOMRect(10, 10, 40, 60),
    );
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    act(() =>
      root.render(
        <>
          <div data-chain-source="i1" />
          <div data-card-id="c1" />
          <TargetArrow seat="p1" show />
        </>,
      ),
    );
    // The arrow is measured on the next animation frame.
    await act(() => new Promise((resolve) => setTimeout(resolve, 80)));
    expect(document.querySelectorAll('[data-target-id="c1"]')).toHaveLength(1);
    act(() => root.unmount());
  });
});
