// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MetaMessageState,
  MetaOfflineBanner,
  MetaStatsSkeleton,
  StatsInvalidFilters,
  emptyStateTitle,
} from "@/app/stats/stats-view";
import { makeDefaultMetaFixture } from "@tests/support/meta-fixtures";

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
  vi.restoreAllMocks();
});

describe("meta stats shared view states (#1290)", () => {
  it("renders the loading skeleton with nine rows and a slow notice", () => {
    const html = renderToStaticMarkup(<MetaStatsSkeleton slow />);
    expect(html).toContain('data-testid="stats-loading"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("Still loading. This is taking longer than usual.");
    expect(html).toContain("Loading stats");
    expect(html.match(/data-testid="stats-skeleton-row"/g)).toHaveLength(9);
  });

  it("renders the invalid-filter state in English with a reset link", () => {
    const html = renderToStaticMarkup(
      <StatsInvalidFilters message="Period must be one of: 7d, 30d, season, all." />,
    );
    expect(html).toContain('data-testid="stats-invalid-filters"');
    expect(html).toContain('role="alert"');
    expect(html).toContain("Check your filters");
    expect(html).toContain("Period must be one of");
    expect(html).toContain('href="/stats"');
  });

  it("renders the offline banner with the last updated clock", () => {
    const fixture = makeDefaultMetaFixture();
    const html = renderToStaticMarkup(<MetaOfflineBanner overview={fixture.overview} />);
    expect(html).toContain('data-testid="stats-offline"');
    expect(html).toContain('role="status"');
    expect(html).toContain("You&#x27;re offline");
    expect(html).toContain("These are the last numbers");
    expect(html).toContain("UTC");
  });

  it("renders message states with title, body and actions", () => {
    const html = renderToStaticMarkup(
      <MetaMessageState testId="stats-empty" title="No matches yet" body="Play online.">
        <a href="/online">Play online</a>
      </MetaMessageState>,
    );
    expect(html).toContain('data-testid="stats-empty"');
    expect(html).toContain("No matches yet");
    expect(html).toContain("Play online.");
    expect(html).toContain('href="/online"');
  });

  it("builds the empty-state title for mode and period combinations", () => {
    expect(emptyStateTitle("ranked", "season")).toBe("No Ranked matches in this period");
    expect(emptyStateTitle("casual", "all")).toBe("No Casual matches yet");
    expect(emptyStateTitle("all", "30d")).toBe("No matches in this period");
    expect(emptyStateTitle("all", "all")).toBe("No matches yet");
  });
});
