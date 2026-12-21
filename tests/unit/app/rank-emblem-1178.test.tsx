// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RankEmblem } from "@/components/ranks/RankEmblem";
import { RankProgress } from "@/components/ranks/RankProgress";
import { RANK_TIER_IDS } from "@/lib/sim/online";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const render = (element: React.ReactElement) => act(() => root.render(element));

describe("RankEmblem (#1178)", () => {
  it("renders one decorative SVG crest per tier with the tier color token", () => {
    render(
      <div>
        {RANK_TIER_IDS.map((tier) => (
          <RankEmblem key={tier} tier={tier} size={24} />
        ))}
      </div>,
    );
    const emblems = [...container.querySelectorAll<SVGSVGElement>("svg")];
    expect(emblems).toHaveLength(RANK_TIER_IDS.length);
    expect(emblems.map((svg) => svg.getAttribute("data-tier"))).toEqual([...RANK_TIER_IDS]);
    for (const svg of emblems) {
      expect(svg.getAttribute("aria-hidden")).toBe("true");
      expect(svg.getAttribute("width")).toBe("24");
      expect(svg.querySelectorAll("path").length).toBeGreaterThanOrEqual(1);
    }
  });
});

describe("RankProgress (#1178)", () => {
  it("shows the fraction and points left to the next band", () => {
    render(<RankProgress rating={1499} testId="progress" />);
    const root = container.querySelector<HTMLElement>('[data-testid="progress"]')!;
    expect(root.getAttribute("data-tier")).toBe("bronze");
    expect(root.textContent).toContain("1 to Silver");
    const bar = root.querySelector('[role="progressbar"]')!;
    expect(bar.getAttribute("aria-valuenow")).toBe("99");
    expect(bar.getAttribute("aria-valuetext")).toBe("1 to Silver");
    expect(bar.getAttribute("aria-label")).toBe("Progress toward Silver");
  });

  it("reaches 100% at Master with no next rank", () => {
    render(<RankProgress rating={2000} testId="progress" />);
    const root = container.querySelector<HTMLElement>('[data-testid="progress"]')!;
    expect(root.getAttribute("data-tier")).toBe("master");
    expect(root.getAttribute("data-next-tier")).toBeNull();
    expect(root.textContent).toContain("Top rank");
    const bar = root.querySelector('[role="progressbar"]')!;
    expect(bar.getAttribute("aria-valuenow")).toBe("100");
  });

  it("can hide the caption while keeping accessible progress", () => {
    render(<RankProgress rating={1550} showLabel={false} testId="progress" />);
    const root = container.querySelector<HTMLElement>('[data-testid="progress"]')!;
    expect(root.querySelector("p")).toBeNull();
    expect(root.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("50");
  });
});
