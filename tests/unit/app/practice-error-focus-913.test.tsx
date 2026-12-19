// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const { InvalidSetup, PracticeUnavailable } = await import("@/app/practice/practice-match");

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("practice error screens focus (#913)", () => {
  it("InvalidSetup moves focus to the heading on mount and announces the reason", () => {
    const reason = 'Seed "abc" is not a whole number from 0 to 4294967295.';
    act(() => root.render(<InvalidSetup reason={reason} />));
    const heading = host.querySelector("h1")!;
    expect(heading.textContent).toBe("Can't start this match");
    expect(heading.getAttribute("tabindex")).toBe("-1");
    expect(document.activeElement).toBe(heading);
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(reason);
  });

  it("PracticeUnavailable moves focus to the heading on mount", () => {
    act(() => root.render(<PracticeUnavailable />));
    const heading = host.querySelector("h1")!;
    expect(heading.textContent).toBe("Can't load this saved deck");
    expect(heading.getAttribute("tabindex")).toBe("-1");
    expect(document.activeElement).toBe(heading);
  });
});
