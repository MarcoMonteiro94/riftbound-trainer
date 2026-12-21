// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { offlineInterceptTarget } from "@/components/offline/OfflineProvider";

function anchor(html: string): HTMLAnchorElement {
  const host = document.createElement("div");
  host.innerHTML = html;
  document.body.append(host);
  const link = host.querySelector("a")!;
  return link;
}

function click(target: Element, init: MouseEventInit = {}): MouseEvent {
  const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...init });
  Object.defineProperty(event, "target", { value: target });
  return event;
}

describe("offline link intercept (#1182)", () => {
  it("intercepts genuine internal navigation links", () => {
    const link = anchor('<a href="/decks">Decks</a>');
    const url = offlineInterceptTarget(click(link));
    expect(url === null ? null : `${url.pathname}${url.search}`).toBe("/decks");
  });

  it("skips links marked data-no-offline-intercept and their children", () => {
    const link = anchor(
      '<a href="/cosmetics?picker=playmat" data-no-offline-intercept><span>Change</span></a>',
    );
    expect(offlineInterceptTarget(click(link))).toBeNull();
    expect(offlineInterceptTarget(click(link.querySelector("span")!))).toBeNull();
    const inside = anchor(
      '<div data-no-offline-intercept><a href="/cards?q=Flash"><span>Go</span></a></div>',
    );
    expect(offlineInterceptTarget(click(inside.querySelector("span")!))).toBeNull();
  });

  it("skips links whose click was already prevented, external links and modified clicks", () => {
    const prevented = click(anchor('<a href="/decks">Decks</a>'));
    prevented.preventDefault();
    expect(offlineInterceptTarget(prevented)).toBeNull();
    expect(
      offlineInterceptTarget(click(anchor('<a href="https://example.com/x">External</a>'))),
    ).toBeNull();
    expect(
      offlineInterceptTarget(click(anchor('<a href="/decks">Decks</a>'), { metaKey: true })),
    ).toBeNull();
    expect(
      offlineInterceptTarget(click(anchor('<a href="/decks">Decks</a>'), { button: 1 })),
    ).toBeNull();
  });

  it("skips same-page hash links and links inside guarded areas", () => {
    expect(offlineInterceptTarget(click(anchor('<a href="#top">Top</a>')))).toBeNull();
    const guarded = anchor('<div data-testid="match-table"><a href="/scores">Scores</a></div>');
    expect(offlineInterceptTarget(click(guarded))).toBeNull();
  });
});
