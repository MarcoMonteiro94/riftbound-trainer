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
    expect(container.querySelector("#history-title")!.textContent).toBe("Annie");
    expect(container.textContent).not.toContain("Seed 3");
    expect(container.textContent).toContain("Local practice");
    const full = container.querySelector<HTMLAnchorElement>(
      "[data-testid=match-history-full-link]",
    )!;
    expect(full.textContent).toBe("Full match history");
    expect(full.getAttribute("href")).toBe("/you");
  });

  it("hides the full history link for non-beta accounts (#1209)", () => {
    recordMatchResult({ ...result("new"), deck: "Annie", label: "Annie · Seed 3" });
    act(() => root.render(<MatchHistory showFullHistory={false} />));
    expect(container.querySelector("[data-testid=match-history-full-link]")).toBeNull();
    expect(container.querySelector("[data-testid=recent-match]")).not.toBeNull();
  });

  it("#677: Rematch drops the seed, and `new=1` stands in when nothing else is left", () => {
    expect(rematchHref("/practice?seed=3&p2=garen&level=dificil")).toBe(
      "/practice?p2=garen&level=dificil",
    );
    expect(rematchHref("/practice?seed=3")).toBe("/practice?new=1");
    expect(rematchHref("/practice?scenario=x")).toBe("/practice?scenario=x");
  });

  it("#666: a row reads deck vs deck, the result and the date; the seed stays in a detail", () => {
    recordMatchResult({ ...result("legacy"), label: "Annie · Seed 991624157", seed: 991624157 });
    recordMatchResult({ ...result("new"), deck: "Annie", label: "Annie · Seed 3" });
    act(() => root.render(<MatchHistory />));
    const rows = [...container.querySelectorAll<HTMLElement>("[data-testid=recent-match]")];
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      const title = row.querySelector("[data-testid=recent-match-title]")!;
      expect(title.textContent).toBe("Annie vs Garen");
      expect(row.textContent).toContain("Won");
      expect(row.textContent).toContain("Dec 17");
    }
    const legacy = rows[1]!;
    const seed = legacy.querySelector("[data-testid=recent-match-seed]")!;
    expect(seed.textContent).toBe("Seed 991624157");
    expect(seed.closest("[data-testid=recent-match-title]")).toBeNull();
    const replay = legacy.querySelector<HTMLAnchorElement>("a")!;
    expect(replay.getAttribute("aria-label")).toBe("Rematch: Annie vs Garen");
  });

  it("#666: the turn count reads like the result card, never 0 turns", () => {
    recordMatchResult({ ...result("five"), turns: 5 });
    recordMatchResult({ ...result("one"), turns: 1 });
    recordMatchResult({ ...result("mulligan"), turns: 0 });
    act(() => root.render(<MatchHistory />));
    const meta = [...container.querySelectorAll("[data-testid=recent-match]")].map(
      (row) => row.textContent ?? "",
    );
    expect(meta[0]).toContain("Before turn 1");
    expect(meta[0]).not.toContain("0 turns");
    expect(meta[1]).toContain("1 turn ·");
    expect(meta[2]).toContain("5 turns");
  });

  it("lists the last 5 results with Rematch, deletes one and clears all", () => {
    for (let i = 1; i <= 7; i++) recordMatchResult(result(`r${i}`, i % 2 ? "p1" : "p2"));
    act(() => root.render(<MatchHistory />));
    const rows = () => [...container.querySelectorAll("[data-testid=recent-match]")];
    expect(rows()).toHaveLength(5);
    expect(rows()[0]!.textContent).toContain("Won"); // r7, the newest
    expect(rows()[0]!.textContent).toContain("Bot · Hard");
    expect(container.textContent).toContain("Local practice history");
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
