// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import PracticeError from "@/app/practice/error";
import { ACTIVE_MATCH_KEY } from "@/lib/sim/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("practice error boundary (#682)", () => {
  it("drops the saved match so Try again does not replay into the same crash", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    localStorage.setItem(ACTIVE_MATCH_KEY, "{}");
    const reset = vi.fn();
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    act(() => root.render(<PracticeError error={new Error("boom")} reset={reset} />));
    expect(localStorage.getItem(ACTIVE_MATCH_KEY)).toBeNull();
    const button = [...host.querySelectorAll("button")].find((b) => b.textContent === "Try again");
    act(() => button!.click());
    expect(reset).toHaveBeenCalled();
    act(() => root.unmount());
  });
});
