// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import OnlineLoading from "@/app/online/loading";
import OnlineRoomLoading from "@/app/online/room/[code]/loading";
import OnlineWatchLoading from "@/app/online/watch/[code]/loading";
import PlayLoading from "@/app/play/loading";
import {
  OnlineHubSkeleton,
  OnlineRoomSkeleton,
  OnlineWatchSkeleton,
} from "@/components/states/Skeletons";
import { PlaySkeleton } from "@/app/play/play-skeleton";

const root = process.cwd();

describe("loading stability (#1035)", () => {
  it("reserves the shell content height so the footer never moves after paint", () => {
    const css = readFileSync(path.join(root, "src/components/shell/SiteShell.module.css"), "utf8");
    expect(css).toMatch(
      /\.content\s*\{[^}]*min-height:\s*calc\(100dvh - var\(--topbar-height\)\);/s,
    );
    expect(css).toMatch(
      /\.shell:has\(\[data-testid="match-table"\]\)\s+\.content\s*\{[^}]*min-height:\s*0;/s,
    );
  });

  it("keeps the online message screen on the watch's centered column", () => {
    const css = readFileSync(path.join(root, "src/app/online/online.module.css"), "utf8");
    expect(css).toMatch(/\.message\s*\{[^}]*max-width:\s*860px;/s);
  });

  it.each([
    ["play", <PlaySkeleton key="play" />, "play-loading", "Loading your decks"],
    ["online hub", <OnlineHubSkeleton key="hub" />, "online-hub-loading", "Loading online…"],
    ["online room", <OnlineRoomSkeleton key="room" />, "online-room-loading", "Loading room…"],
    [
      "online watch",
      <OnlineWatchSkeleton key="watch" />,
      "online-watch-loading",
      "Loading watch room…",
    ],
  ])(
    "the %s skeleton is busy, announces itself and reserves boxes",
    (_name, ui, testId, status) => {
      const markup = renderToStaticMarkup(ui);
      expect(markup).toContain(`data-testid="${testId}"`);
      expect(markup).toContain('aria-busy="true"');
      expect(markup).toContain(`>${status}<`);
      expect((markup.match(/class="/g) ?? []).length).toBeGreaterThan(2);
    },
  );

  it("the room and watch connection skeletons announce the room code and connection state", () => {
    const room = renderToStaticMarkup(
      <OnlineRoomSkeleton code="ABCD2345" connectionLabel="Connecting…" />,
    );
    expect(room).toContain("Joining room ABCD2345… Connecting…");
    const watch = renderToStaticMarkup(
      <OnlineWatchSkeleton code="ABCD2345" connectionLabel="Reconnecting…" />,
    );
    expect(watch).toContain("Joining room ABCD2345… Reconnecting…");
  });

  it("the play, online hub, room and watch routes wire their own loading skeletons", () => {
    expect(renderToStaticMarkup(<PlayLoading />)).toContain('data-testid="play-loading"');
    expect(renderToStaticMarkup(<OnlineLoading />)).toContain('data-testid="online-hub-loading"');
    expect(renderToStaticMarkup(<OnlineRoomLoading />)).toContain(
      'data-testid="online-room-loading"',
    );
    expect(renderToStaticMarkup(<OnlineWatchLoading />)).toContain(
      'data-testid="online-watch-loading"',
    );
  });
});
