// @vitest-environment jsdom
/** #1302: a busca acontece na mesa do Play, da conexão à partida encontrada. */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlayScreen } from "@/app/play/play-screen";
import { playStarterDecks } from "@/app/play/play-decks";
import { FIRST_MATCH_DONE_KEY } from "@/app/play/tutorial";
import {
  readMatchOrigin,
  takePendingMatch,
  writeRequeueRequest,
} from "@/app/online/online-session";
import { PROTOCOL_VERSION } from "@/lib/sim/online";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const connectQuickMatchMock = vi.fn();
const connectOnlineMock = vi.fn();
const push = vi.fn();
const replace = vi.fn();
const router = { push, replace, refresh: vi.fn() };
let browserOnline = true;

vi.mock("@/lib/sim/client/online/extensions/queue", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/sim/client/online/extensions/queue")>();
  return { ...actual, connectQuickMatch: (options: unknown) => connectQuickMatchMock(options) };
});
vi.mock("@/lib/sim/online/connection", () => ({
  connectOnline: (options: unknown) => connectOnlineMock(options),
}));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/components/offline/OfflineProvider", () => ({
  useIsOnline: () => browserOnline,
  isOfflineNow: () => !browserOnline,
}));

interface QueueOptions {
  onStatus: (status: "connecting" | "connected" | "closed") => void;
  onQueue: (message: unknown) => void;
  onError: (message: { code: string; message: string }) => void;
}
interface FakeQueue {
  readonly options: QueueOptions;
  readonly send: ReturnType<typeof vi.fn>;
  readonly cancel: ReturnType<typeof vi.fn>;
  readonly dispose: ReturnType<typeof vi.fn>;
}
interface FakeRoom {
  readonly options: {
    hello: () => Record<string, unknown>;
    handlers: { onMessage: (message: unknown) => void };
  };
  readonly send: ReturnType<typeof vi.fn>;
  readonly dispose: ReturnType<typeof vi.fn>;
}

let queues: FakeQueue[] = [];
let rooms: FakeRoom[] = [];
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

const decks = playStarterDecks();
const legends = { "Garen - Might of Demacia": { art: "/garen.png", domain: "body" as const } };

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/play");
  window.localStorage.setItem(FIRST_MATCH_DONE_KEY, "1");
  browserOnline = true;
  queues = [];
  rooms = [];
  push.mockReset();
  replace.mockReset();
  connectQuickMatchMock.mockReset();
  connectQuickMatchMock.mockImplementation((options: QueueOptions) => {
    const queue: FakeQueue = {
      options,
      send: vi.fn().mockReturnValue(true),
      cancel: vi.fn().mockReturnValue(true),
      dispose: vi.fn(),
    };
    queues.push(queue);
    return queue;
  });
  connectOnlineMock.mockReset();
  connectOnlineMock.mockImplementation((options: FakeRoom["options"]) => {
    const room: FakeRoom = { options, send: vi.fn().mockReturnValue(true), dispose: vi.fn() };
    rooms.push(room);
    return room;
  });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

type Props = Parameters<typeof PlayScreen>[0];

function render(props: Partial<Props> = {}) {
  act(() =>
    root.render(
      <PlayScreen
        decks={decks}
        betaAccess
        account={{ name: "Player One", authToken: "token-1" }}
        legends={legends}
        {...props}
      />,
    ),
  );
  act(() => void vi.advanceTimersByTime(1));
}

const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const text = (id: string) => byTestId(id)?.textContent ?? null;
const click = (id: string) => act(() => byTestId(id)!.click());
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const queue = () => queues.at(-1)!;
const room = () => rooms.at(-1)!;
const tabs = () => [
  ...document.querySelectorAll<HTMLButtonElement>('[aria-label="Play against"] button'),
];
const spoken = () => (byTestId("queue-status") ?? byTestId("play-announcement"))!.textContent;
const goldButtons = () => document.querySelectorAll(".btn-primary").length;

const status = (value: "connected" | "closed") => act(() => queue().options.onStatus(value));
const queueMessage = (message: object) =>
  act(() => queue().options.onQueue({ type: "queue", v: PROTOCOL_VERSION, ...message }));

function search(mode: "casual" | "ranked" = "casual") {
  render();
  if (mode === "ranked") click("play-type-ranked");
  click("play-go");
  status("connected");
  queueMessage({ state: "waiting", mode, position: 1 });
}

function matched() {
  queueMessage({
    state: "matched",
    roomCode: "ROOM2345",
    seat: "p1",
    token: "seat-token",
    ratings: { p1: 1500, p2: 1702 },
  });
}

const view = (connected = true, roomStatus = "playing") => ({
  status: roomStatus,
  seats: {
    p1: { name: "Player One", connected: true },
    p2: { name: "Kai", connected, deck: { legend: "Garen - Might of Demacia" } },
  },
});
const welcome = (connected = true, roomStatus?: string) =>
  act(() =>
    room().options.handlers.onMessage({ type: "welcome", room: view(connected, roomStatus) }),
  );
const roomUpdate = (connected: boolean) =>
  act(() => room().options.handlers.onMessage({ type: "room", room: view(connected) }));

function found() {
  search();
  matched();
  welcome();
}

describe("connecting and searching", () => {
  it("stays on the table, locks modes and deck and joins with deck and token", () => {
    render();
    click("play-go");
    expect(push).not.toHaveBeenCalled();
    expect(text("search-name")).toBe("Connecting");
    expect(byTestId("queue-connecting")!.getAttribute("aria-disabled")).toBe("true");
    expect(tabs().every((tab) => tab.disabled)).toBe(true);
    status("connected");
    expect(queue().send).toHaveBeenCalledWith({
      type: "queue",
      v: PROTOCOL_VERSION,
      action: "join",
      name: "Player One",
      deck: { kind: "starter", id: "annie" },
      bestOf: 3,
      authToken: "token-1",
    });
  });

  it("shows the elapsed time, one cancel button and no gold one", () => {
    search();
    wait(14_000);
    expect(text("queue-timer")).toBe("0:14");
    expect(byTestId("queue-timer")!.getAttribute("role")).toBe("timer");
    expect(byTestId("queue-timer")!.getAttribute("aria-label")).toBe("Elapsed 0:14");
    expect(text("search-name")).toBe("Looking for\u00a0someone");
    expect(text("search-note")).toBe("Usually under a minute.");
    expect(text("queue-cancel")).toBe("Cancel search");
    expect(goldButtons()).toBe(0);
    // O relógio fica fora do anúncio: não é lido a cada segundo.
    expect(spoken()).toBe("Searching for a Casual opponent…");
  });

  it("tells the Ranked points it searches around", () => {
    search("ranked");
    queueMessage({
      state: "waiting",
      mode: "ranked",
      position: 1,
      rating: { season: "s", rating: 1688, peakRating: 1688, games: 3, wins: 2, losses: 1 },
    });
    expect(text("search-note")).toBe("Near 1,688 points. Usually under 2 min.");
    expect(spoken()).toBe("Searching for a Ranked opponent…");
  });

  it("cancels through the server and gives the table back", () => {
    search();
    click("queue-cancel");
    expect(queue().cancel).toHaveBeenCalledOnce();
    expect(text("queue-cancel")).toBe("Cancelling…");
    queueMessage({ state: "cancelled" });
    expect(text("play-go")).toBe("Find Casual match");
    expect(tabs().some((tab) => tab.disabled)).toBe(false);
    expect(spoken()).toBe("Search cancelled.");
  });

  it("cancels before the socket opens", () => {
    render();
    click("play-go");
    // Antes de o socket abrir, o cliente só fecha e devolve `false`.
    queue().cancel.mockReturnValue(false);
    click("queue-cancel");
    expect(queue().dispose).toHaveBeenCalled();
    expect(byTestId("play-go")).not.toBeNull();
  });

  function cancelling() {
    search();
    click("queue-cancel");
    expect(text("queue-cancel")).toBe("Cancelling…");
  }

  function expectCancelled() {
    wait(10_000);
    expect(queues).toHaveLength(1);
    expect(text("play-go")).toBe("Find Casual match");
    expect(spoken()).toBe("Search cancelled.");
  }

  it("stays cancelled when the socket closes before the answer", () => {
    cancelling();
    status("closed");
    expectCancelled();
  });

  it("stays cancelled when the browser goes offline while cancelling", () => {
    cancelling();
    browserOnline = false;
    render();
    browserOnline = true;
    render();
    expectCancelled();
  });

  it("gives up waiting for the answer after 3s", () => {
    cancelling();
    wait(2_900);
    expect(text("queue-cancel")).toBe("Cancelling…");
    wait(100);
    expect(queue().dispose).toHaveBeenCalled();
    expectCancelled();
  });

  it("still shows a match that arrives while cancelling", () => {
    cancelling();
    matched();
    welcome();
    wait(3_100);
    expect(byTestId("match-found-enter")).not.toBeNull();
    expect(room().dispose).not.toHaveBeenCalled();
  });

  it("never says whether the opponent is a person", () => {
    search();
    expect(container.textContent).not.toMatch(/persona|simulated|human|real player/i);
  });
});

describe("quiet queue", () => {
  it("after 60s offers the bot, which cancels the search and switches mode", () => {
    search();
    wait(59_000);
    expect(byTestId("play-bot-instead")).toBeNull();
    wait(1_000);
    expect(text("search-name")).toBe("Quiet right now");
    expect(text("search-note")).toBe("You keep your place while you wait.");
    click("play-bot-instead");
    expect(queue().cancel).toHaveBeenCalledOnce();
    queueMessage({ state: "cancelled" });
    expect(text("play-go")).toContain("Play vs Bot");
  });
});

describe("connection lost during the search", () => {
  it("pauses the clock, retries with backoff and resumes alone", () => {
    search();
    wait(10_000);
    status("closed");
    expect(text("search-name")).toBe("Connection lost");
    expect(text("search-note")).toBe("Reconnecting. Your search is paused.");
    expect(byTestId("queue-timer")!.getAttribute("aria-label")).toBe("Elapsed 0:10, paused");
    expect(text("queue-cancel")).toBe("Cancel search");
    expect(queues).toHaveLength(1);
    wait(1_000);
    expect(queues).toHaveLength(2);
    status("closed");
    wait(1_000);
    expect(queues).toHaveLength(2);
    wait(1_000);
    expect(queues).toHaveLength(3);
    status("connected");
    queueMessage({ state: "waiting", mode: "casual", position: 1 });
    wait(2_000);
    expect(text("queue-timer")).toBe("0:12");
  });

  it("gives up after 30s and offers Try again", () => {
    search();
    status("closed");
    wait(30_000);
    const notice = byTestId("play-notice")!;
    expect(notice.textContent).toContain(
      "Couldn’t reach the game server. Your deck and mode are kept.",
    );
    expect(text("retry-match")).toBe("Try again");
    click("retry-match");
    expect(text("search-name")).toBe("Connecting");
  });

  it("pauses as soon as the browser goes offline and rejoins when it is back", () => {
    search();
    browserOnline = false;
    render();
    expect(text("search-name")).toBe("Connection lost");
    browserOnline = true;
    render();
    status("connected");
    expect(queue().send).toHaveBeenCalledWith(expect.objectContaining({ action: "join" }));
  });
});

describe("server down and refusals", () => {
  it("says it couldn't reach the server when the socket never opens", () => {
    render();
    click("play-go");
    status("closed");
    expect(byTestId("play-notice")!.getAttribute("data-kind")).toBe("noserver");
    expect(byTestId("play-notice")!.getAttribute("role")).toBe("alert");
    expect(text("retry-match")).toBe("Try again");
  });

  it("gives up on a silent server", () => {
    render();
    click("play-go");
    wait(15_000);
    expect(byTestId("play-notice")!.getAttribute("data-kind")).toBe("noserver");
  });

  it.each([
    ["rate_limited", "Too many tries. Wait a few seconds.", "retry-match", "Try again"],
    ["unsupported_version", "There’s a new version of the game.", "play-reload", "Reload"],
    ["invalid_deck", "The Main Deck has 1 card.", "play-go", "Find Casual match"],
  ])("explains %s", (code, message, button, label) => {
    render();
    click("play-go");
    act(() => queue().options.onError({ code, message: "The Main Deck has 1 card." }));
    expect(text("play-notice")).toContain(message);
    expect(text(button)).toBe(label);
  });
});

describe("match found", () => {
  it("shows the opponent on the table, counts down and enters once", () => {
    found();
    expect(room().options.hello()).toMatchObject({
      action: "resume",
      roomCode: "ROOM2345",
      token: "seat-token",
    });
    expect(readMatchOrigin("ROOM2345")).toMatchObject({ kind: "queue", mode: "casual" });
    expect(text("search-name")).toBe("Kai");
    expect(text("match-found-legend-opponent")).toBe("Garen, 1,702");
    expect(byTestId("match-found-legend-art")).not.toBeNull();
    expect(text("match-found-countdown")).toBe("5");
    expect(spoken()).toBe("Match found. Casual match against Kai. Entering in 5 seconds.");
    expect(document.activeElement).toBe(byTestId("match-found-enter"));
    wait(5_000);
    expect(push).toHaveBeenCalledOnce();
    expect(push).toHaveBeenCalledWith("/online/room/ROOM2345");
    expect(takePendingMatch()).toBeNull();
  });

  it("enters now and keeps the room connected until the table leaves", () => {
    found();
    click("match-found-enter");
    expect(push).toHaveBeenCalledWith("/online/room/ROOM2345");
    expect(room().dispose).not.toHaveBeenCalled();
  });

  it("goes straight to the room when it does not answer", () => {
    search();
    matched();
    wait(5_000);
    expect(push).toHaveBeenCalledWith("/online/room/ROOM2345");
  });
});

describe("opponent lost the connection", () => {
  it("stops the countdown and waits, then resumes when they are back", () => {
    found();
    wait(2_000);
    roomUpdate(false);
    wait(1_000);
    expect(text("match-found-legend-opponent")).toBe("Lost connection");
    expect(text("match-found-enter")).toBe("Waiting for them");
    expect((byTestId("match-found-enter") as HTMLButtonElement).disabled).toBe(true);
    const left = text("match-found-countdown");
    wait(2_000);
    expect(text("match-found-countdown")).toBe(left);
    expect(push).not.toHaveBeenCalled();
    roomUpdate(true);
    expect(text("match-found-enter")).toContain("Enter now");
  });
});

describe("opponent left before the start", () => {
  it("says who left and searches again alone", () => {
    found();
    const first = room();
    roomUpdate(false);
    wait(3_500);
    expect(first.send).toHaveBeenCalledWith({ type: "leave", v: PROTOCOL_VERSION });
    expect(text("play-notice")).toContain("Kai left before the start. Searching again.");
    expect(byTestId("play-notice")!.getAttribute("role")).toBe("status");
    expect(queues).toHaveLength(2);
    status("connected");
    expect(queue().send).toHaveBeenCalledWith(expect.objectContaining({ action: "join" }));
    expect(push).not.toHaveBeenCalled();
  });

  it("does the same when the room closes", () => {
    search();
    matched();
    welcome(true, "closed");
    expect(queues).toHaveLength(2);
    expect(text("play-notice")).toContain("left before the start. Searching again.");
  });
});

describe("arriving from another route", () => {
  it("opens /online in the asked mode without remembering it", () => {
    render({ route: "online", initialMode: "ranked" });
    expect(byTestId("online-hub")).not.toBeNull();
    expect(text("play-go")).toBe("Find Ranked match");
    expect(window.localStorage.getItem("riftbound.play.mode")).toBeNull();
  });

  it("searches again with the queue and deck of the abandoned match", () => {
    writeRequeueRequest({ mode: "ranked", deckKey: "starter:garen", opponentName: "Kai" });
    render({ route: "online", notice: "opponent-left" });
    expect(text("play-notice")).toContain("Kai left before the start. Searching again.");
    status("connected");
    expect(queue().send).toHaveBeenCalledWith(
      expect.objectContaining({ mode: "ranked", deck: { kind: "starter", id: "garen" } }),
    );
  });

  it("starts the search of an old find-match link and cleans the URL", () => {
    window.history.replaceState(null, "", "/online?notice=find-match");
    writeRequeueRequest({ mode: "casual", deckKey: "starter:garen" });
    render({ route: "online", notice: "find-match" });
    expect(queues).toHaveLength(1);
    expect(byTestId("play-notice")).toBeNull();
    expect(window.location.search).toBe("");
  });

  it.each([
    ["find-match", null],
    ["opponent-left", "Your opponent left before the match started."],
    ["room-closed", "The host closed the room."],
  ])("keeps ?notice=%s working with nothing to search", (notice, message) => {
    render({ route: "online", notice });
    expect(connectQuickMatchMock).not.toHaveBeenCalled();
    if (message === null) expect(byTestId("play-notice")).toBeNull();
    else expect(text("play-notice")).toContain(message);
  });

  it("opens a found match that was never entered, once", () => {
    found();
    act(() => root.unmount());
    root = createRoot(container);
    render();
    expect(replace).toHaveBeenCalledWith("/online/room/ROOM2345");
    replace.mockReset();
    act(() => root.unmount());
    root = createRoot(container);
    render();
    expect(replace).not.toHaveBeenCalled();
  });
});

describe("match format on the queue (#1488)", () => {
  const joined = () => queue().send.mock.calls.at(-1)![0] as Record<string, unknown>;
  const press = (id: string) => act(() => document.querySelector<HTMLElement>(id)!.click());
  const formatButton = (name: string) =>
    [...document.querySelectorAll<HTMLButtonElement>('[aria-label="Format"] button')].find(
      (button) => button.textContent === name,
    )!;
  const caption = () => byTestId("format-caption")?.textContent ?? null;

  it("starts at best of 3 and says how long it takes", () => {
    render();
    expect(formatButton("Best of 3").getAttribute("aria-pressed")).toBe("true");
    expect(caption()).toBe("Best of 3, about 45 min.");
  });

  it("queues one game when asked, and remembers it", () => {
    render();
    act(() => formatButton("One game").click());
    expect(caption()).toBe("One game, about 18 min.");
    expect(window.localStorage.getItem("riftbound.play.format")).toBe("bo1");
    click("play-go");
    status("connected");
    expect(joined()).not.toHaveProperty("bestOf");
    queueMessage({ state: "waiting", mode: "casual", position: 1 });
    expect(document.body.textContent).toContain("Casual, one game");
  });

  it("keeps Ranked at best of 3 whatever Casual was set to", () => {
    window.localStorage.setItem("riftbound.play.format", "bo1");
    render();
    press('[data-testid="play-type-ranked"]');
    expect(document.body.textContent).toContain("Always in Ranked");
    expect(caption()).toBe("Best of 3, about 45 min.");
    click("play-go");
    status("connected");
    expect(joined()).toMatchObject({ mode: "ranked", bestOf: 3 });
  });

  it("says the format while searching and when the match is found", () => {
    search();
    expect(document.body.textContent).toContain("Casual, best of 3");
    matched();
    welcome();
    expect(byTestId("match-format")!.textContent).toBe("Casual, best of 3");
    expect(readMatchOrigin("ROOM2345")).toMatchObject({ mode: "casual", bestOf: 3 });
  });

  it("asks for the same format when it searches again", () => {
    window.localStorage.setItem("riftbound.play.format", "bo1");
    writeRequeueRequest({ mode: "casual", deckKey: "starter:garen", bestOf: 3 });
    render({ route: "online", notice: "opponent-left" });
    status("connected");
    expect(joined()).toMatchObject({ bestOf: 3 });
  });
});
