// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MatchHistory } from "@/app/play/match-history";
import { rematchHref } from "@/app/practice/practice-params";
import {
  readMatchResults,
  recordMatchResult,
  writeActiveMatch,
  type MatchResult,
} from "@/lib/sim/client/match-store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  window.localStorage.clear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function result(id: string, winner: "p1" | "p2" = "p1"): MatchResult {
  return {
    id,
    endedAt: "2026-12-17T10:00:00.000Z",
    label: "Annie · Seed 3",
    opponent: "Garen",
    vs: "bot",
    level: "dificil",
    seed: 3,
    winner,
    reason: "victory",
    turns: 9,
    href: `/practice?seed=3&level=dificil&r=${id}`,
  };
}

describe("MatchHistory (hub)", () => {
  it("renders nothing without a saved match or result", () => {
    act(() => root.render(<MatchHistory />));
    expect(container.querySelector("[data-testid=match-history]")).toBeNull();
  });

  it("offers Continue match for the match in progress", () => {
    writeActiveMatch({
      v: 1,
      key: "k",
      href: "/practice?seed=3",
      label: "Annie · Seed 3",
      vs: "bot",
      level: "normal",
      turn: 4,
      intents: [],
      applied: 0,
      hash: "h",
    });
    act(() => root.render(<MatchHistory />));
    const cta = container.querySelector<HTMLAnchorElement>("[data-testid=continue-cta]")!;
    expect(cta.textContent).toContain("Continue match");
    expect(cta.getAttribute("href")).toBe("/practice?seed=3");
    expect(container.textContent).toContain("Bot · Normal");
    expect(container.textContent).toContain("Turn 4");
  });

  it("#677: Rematch drops the seed, and `new=1` stands in when nothing else is left", () => {
    expect(rematchHref("/practice?seed=3&p2=garen&level=dificil")).toBe(
      "/practice?p2=garen&level=dificil",
    );
    expect(rematchHref("/practice?seed=3")).toBe("/practice?new=1");
    expect(rematchHref("/practice?scenario=x")).toBe("/practice?scenario=x");
  });

  it("lists the last 5 results with Rematch, deletes one and clears all", () => {
    for (let i = 1; i <= 7; i++) recordMatchResult(result(`r${i}`, i % 2 ? "p1" : "p2"));
    act(() => root.render(<MatchHistory />));
    const rows = () => [...container.querySelectorAll("[data-testid=recent-match]")];
    expect(rows()).toHaveLength(5);
    expect(rows()[0]!.textContent).toContain("Won"); // r7, the newest
    expect(rows()[0]!.textContent).toContain("Bot · Hard");
    expect(rows()[0]!.textContent).toContain("9 turns");
    expect(rows()[1]!.textContent).toContain("Lost"); // r6
    const rematch = rows()[0]!.querySelector<HTMLAnchorElement>("a")!;
    expect(rematch.textContent).toContain("Rematch");
    expect(rematch.getAttribute("href")).toBe("/practice?level=dificil&r=r7");

    act(() => rows()[0]!.querySelector<HTMLButtonElement>("button")!.click());
    expect(readMatchResults().map((r) => r.id)).not.toContain("r7");
    expect(rows()[0]!.textContent).toContain("Lost");

    const clear = [...container.querySelectorAll("button")].find(
      (b) => b.textContent === "Clear history",
    )!;
    act(() => clear.click());
    expect(readMatchResults()).toEqual([]);
    expect(container.querySelector("[data-testid=match-history]")).toBeNull();
  });
});
