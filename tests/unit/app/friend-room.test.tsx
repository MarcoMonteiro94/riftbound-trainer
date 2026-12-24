// @vitest-environment jsdom
/** #1303: criar e entrar por código na mesa, e a sala com amigo até a partida. */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PROTOCOL_VERSION,
  type ClientMessage,
  type RoomView,
  type SeatView,
} from "@/lib/sim/online";
import { playStarterDecks, savedPlayDeck } from "@/app/play/play-decks";
import { STARTER_DECKS } from "@/lib/sim/cards";
import {
  onlineSessionKey,
  readOnlineSession,
  writeOnlineSession,
} from "@/app/online/online-session";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Captured {
  readonly hello: () => Extract<ClientMessage, { type: "hello" }>;
  readonly handlers: {
    readonly onMessage: (message: unknown) => void;
    readonly onStatus: (status: string, info?: { code?: number; reason?: string }) => void;
  };
  readonly send: ReturnType<typeof vi.fn>;
  readonly dispose: ReturnType<typeof vi.fn>;
}

const connections: Captured[] = [];
const push = vi.fn();
const replace = vi.fn();
let online = true;
let delivers = true;

vi.mock("@/lib/sim/online/connection", () => ({
  connectOnline: (options: Pick<Captured, "hello" | "handlers">) => {
    const send = vi.fn(() => delivers);
    const dispose = vi.fn();
    connections.push({ ...options, send, dispose });
    return { status: "connected", send, close: dispose, dispose };
  },
}));
// O router do Next é estável entre renders; um objeto novo refaria a conexão.
const router = { push, replace, refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/components/offline/OfflineProvider", () => ({
  useIsOnline: () => online,
  isOfflineNow: () => !online,
}));

const { OnlineRoom } = await import("@/app/online/room/online-room");
const { PlayScreen } = await import("@/app/play/play-screen");

const starters = playStarterDecks();
const saved = savedPlayDeck({
  id: "saved-1",
  name: "My Garen",
  legend: STARTER_DECKS[1]!.legend,
  champion: STARTER_DECKS[1]!.champion,
  list: { legend: "", champion: "", mainDeck: [], runes: [], battlefields: [] },
  unscriptedCount: 0,
});
const DECKS = [...starters, saved];
const CODE = "ROOM2345";

let container: HTMLDivElement;
let root: Root;

/** jsdom não tem `matchMedia`; a sala usa a largura para escolher onde ficam os controles. */
function viewport(wide: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: query === "(min-width: 980px)" ? wide : !wide,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/online");
  connections.length = 0;
  push.mockReset();
  replace.mockReset();
  online = true;
  delivers = true;
  viewport(true);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.useRealTimers();
});

const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const click = (id: string) => act(() => byTestId(id)!.click());
const text = (id: string) => byTestId(id)?.textContent ?? "";
const sent = (connection: Captured, type: string) =>
  connection.send.mock.calls
    .map(([message]) => message as ClientMessage)
    .filter((message) => message.type === type);
const receive = (connection: Captured, message: unknown) =>
  act(() => connection.handlers.onMessage(message));

function type(input: HTMLElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    set.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function table(props: Partial<Parameters<typeof PlayScreen>[0]> = {}) {
  act(() =>
    root.render(
      <PlayScreen
        decks={DECKS}
        route="online"
        initialMode="friend"
        account={{ name: "Ana", authToken: "auth" }}
        {...props}
      />,
    ),
  );
  act(() => vi.advanceTimersByTime(1));
}

const seatView = (seat: "p1" | "p2", over: Partial<SeatView> = {}): SeatView => ({
  seat,
  name: seat === "p1" ? "Ana" : "okafor",
  connected: true,
  ready: false,
  deck:
    seat === "p1"
      ? { name: starters[0]!.name, legend: starters[0]!.legendName, champion: "x" }
      : { name: starters[1]!.name, legend: starters[1]!.legendName, champion: "y" },
  ...over,
});

const roomView = (seats: RoomView["seats"], over: Partial<RoomView> = {}): RoomView => ({
  code: CODE,
  hostSeat: "p1",
  status: "lobby",
  seed: 7,
  seats,
  matchId: null,
  rematch: { status: "idle", votes: [] },
  spectatorCount: 0,
  canSpectate: false,
  practice: true,
  mode: "casual",
  ...over,
});

function room(mySeat: "p1" | "p2" = "p1") {
  writeOnlineSession(CODE, "seat-token", mySeat);
  act(() =>
    root.render(<OnlineRoom code={CODE} decks={DECKS} authToken="auth" accountName="Ana" />),
  );
  const connection = connections.at(-1)!;
  act(() => connection.handlers.onStatus("connected"));
  return connection;
}

function welcome(connection: Captured, seats: RoomView["seats"], seat: "p1" | "p2" = "p1") {
  receive(connection, {
    type: "welcome",
    v: PROTOCOL_VERSION,
    role: "player",
    seat,
    roomCode: CODE,
    token: "seat-token",
    room: roomView(seats),
  });
}

const update = (connection: Captured, seats: RoomView["seats"]) =>
  receive(connection, { type: "room", v: PROTOCOL_VERSION, room: roomView(seats) });

describe("creating and joining from the table", () => {
  const oneGame = () => window.localStorage.setItem("riftbound.play.format", "bo1");

  it("creates a best of 3 by default, which has no undo", () => {
    table();
    const box = byTestId("online-practice") as HTMLInputElement;
    expect(box.disabled).toBe(true);
    expect(box.checked).toBe(false);
    expect(box.closest("label")!.textContent).toBe("Undo needs One game");
    click("play-go");
    expect(connections[0]!.hello()).toMatchObject({ action: "create", bestOf: 3 });
    expect(connections[0]!.hello()).not.toHaveProperty("practice");
  });

  it("creates the room with the account name, deck, undo and seed, then goes to it", () => {
    oneGame();
    table({ seed: 7 });
    click("play-go");
    const [connection] = connections;
    expect(connection!.hello()).toMatchObject({
      type: "hello",
      action: "create",
      name: "Ana",
      seed: 7,
      practice: true,
      authToken: "auth",
      deck: { kind: "starter", id: "annie" },
    });
    expect(text("room-creating")).toBe("Creating room");
    receive(connection!, { type: "welcome", roomCode: CODE, seat: "p1", token: "t" });
    expect(readOnlineSession(CODE)).toEqual({ token: "t", seat: "p1" });
    expect(push).toHaveBeenCalledWith(`/online/room/${CODE}`);
  });

  it("leaves undo off when unchecked", () => {
    oneGame();
    table();
    click("online-practice");
    click("play-go");
    expect(connections[0]!.hello()).not.toHaveProperty("practice");
    expect(connections[0]!.hello()).not.toHaveProperty("bestOf");
  });

  it("joins by code and keeps a wrong code on the field", () => {
    table();
    type(byTestId("room-code-input")!, "k7qx2m9p");
    click("room-join");
    expect(connections[0]!.hello()).toMatchObject({ action: "join", roomCode: "K7QX2M9P" });
    receive(connections[0]!, { type: "error", code: "room_not_found", message: "x" });
    expect(text("join-error")).toBe("No room with this code. Check it with your friend.");
    expect(byTestId("room-code-input")!.getAttribute("aria-invalid")).toBe("true");
    expect((byTestId("room-watch") as HTMLButtonElement).disabled).toBe(true);
    // Corrigir o código tira o erro.
    type(byTestId("room-code-input")!, "K7QX2M9Q");
    expect(byTestId("join-error")).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  it("offers to watch a full room", () => {
    table();
    type(byTestId("room-code-input")!, "K7QX2M9R");
    click("room-join");
    receive(connections[0]!, { type: "error", code: "room_full", message: "Room is full" });
    expect(text("join-error")).toBe("This room is full. You can watch instead.");
    click("room-watch");
    expect(push).toHaveBeenCalledWith("/online/watch/K7QX2M9R");
  });

  it("shows the server-down notice when nothing answers", () => {
    table();
    click("play-go");
    act(() => vi.advanceTimersByTime(15_000));
    expect(byTestId("play-notice")!.dataset.kind).toBe("noserver");
    expect(text("retry-match")).toBe("Try again");
  });

  it("gives the room back when it is created after Cancel", () => {
    table();
    click("play-go");
    click("room-cancel");
    expect(text("play-go")).toBe("Create a room");
    receive(connections[0]!, { type: "welcome", roomCode: CODE, seat: "p1", token: "t" });
    expect(sent(connections[0]!, "leave")).toHaveLength(1);
    expect(push).not.toHaveBeenCalled();
    expect(readOnlineSession(CODE)).toBeNull();
  });

  it("closes the socket 3 s after Cancel when the server stays mute", () => {
    table();
    click("play-go");
    click("room-cancel");
    expect(connections[0]!.dispose).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(3_000));
    expect(connections[0]!.dispose).toHaveBeenCalled();
  });

  it("keeps the socket after welcome until the room page takes the seat", () => {
    table();
    click("play-go");
    receive(connections[0]!, { type: "welcome", roomCode: CODE, seat: "p1", token: "t" });
    expect(push).toHaveBeenCalledWith(`/online/room/${CODE}`);
    expect(connections[0]!.dispose).not.toHaveBeenCalled();
    // Já entrou: o "Cancel" fica no lugar, escondido.
    expect((byTestId("room-cancel") as HTMLButtonElement).disabled).toBe(true);
    // Se o socket cair agora, não reconecta (criaria outra sala).
    act(() => connections[0]!.handlers.onStatus("reconnecting"));
    expect(connections[0]!.dispose).toHaveBeenCalled();
    expect(byTestId("play-notice")).toBeNull();
  });

  it("closes the entry socket after 10 s if the room page never opens", () => {
    table();
    click("play-go");
    receive(connections[0]!, { type: "welcome", roomCode: CODE, seat: "p1", token: "t" });
    act(() => vi.advanceTimersByTime(9_999));
    expect(connections[0]!.dispose).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(connections[0]!.dispose).toHaveBeenCalled();
  });

  it.each([
    ["no-room", "No room with this code. Check it with your friend."],
    ["room-full", "This room is full. You can watch instead."],
  ])("shows %s from a room link on the code field", (notice, message) => {
    table({ notice, roomCode: CODE });
    expect((byTestId("room-code-input") as HTMLInputElement).value).toBe(CODE);
    expect(text("join-error")).toBe(message);
  });

  it("says the host closed the room", () => {
    table({ notice: "room-closed" });
    expect(text("play-notice")).toBe("The host closed the room.");
  });
});

describe("the room on the table", () => {
  it("shows the code to share while the friend is missing", () => {
    welcome(room(), { p1: seatView("p1") });
    expect(text("online-room-code")).toBe(CODE);
    expect(text("online-seat-p2")).toContain("Empty seat");
    expect((byTestId("room-waiting") as HTMLButtonElement).disabled).toBe(true);
    expect(text("room-waiting")).toBe("Waiting for friend");
    expect(text("online-leave")).toBe("Close room");
  });

  it("follows the friend: choosing, ready, and you ready", () => {
    const connection = room();
    welcome(connection, { p1: seatView("p1"), p2: seatView("p2", { deck: undefined }) });
    expect(text("online-seat-p2")).toContain("Choosing a deck.");
    expect(document.body.textContent).toContain("Your friend is here");
    update(connection, { p1: seatView("p1"), p2: seatView("p2", { ready: true }) });
    expect(text("online-seat-p2")).toContain("Garen. Ready.");
    expect(document.body.textContent).toContain("Your friend is ready");
    click("online-ready");
    expect(sent(connection, "ready")).toEqual([
      { type: "ready", v: PROTOCOL_VERSION, ready: true },
    ]);
    update(connection, { p1: seatView("p1", { ready: true }), p2: seatView("p2") });
    expect(text("online-unready")).toBe("Cancel ready");
    expect(text("online-seat-p1")).toContain("You, ready");
    expect((byTestId("deck-change") as HTMLButtonElement).disabled).toBe(true);
  });

  it("tells the guest about undo and offers to leave", () => {
    welcome(room("p2"), { p1: seatView("p1", { ready: true }), p2: seatView("p2") }, "p2");
    expect(text("online-seat-p1")).toContain("Annie. Ready. Undo allowed.");
    expect(document.body.textContent).toContain("You’re in the room");
    expect(text("online-leave")).toBe("Leave room");
  });

  it("brings the equipped deck into a seat that has none", () => {
    window.localStorage.setItem("riftbound.play.equippedDeck", "saved-1");
    const connection = room("p2");
    welcome(connection, { p1: seatView("p1"), p2: seatView("p2", { deck: undefined }) }, "p2");
    expect(sent(connection, "deck")).toEqual([
      { type: "deck", v: PROTOCOL_VERSION, deck: { kind: "saved", id: "saved-1" } },
    ]);
  });

  it("does not replace the deck the seat already has", () => {
    const connection = room();
    welcome(connection, { p1: seatView("p1") });
    expect(sent(connection, "deck")).toEqual([]);
  });

  it("changes deck through the Play deck window", () => {
    const connection = room();
    welcome(connection, { p1: seatView("p1") });
    click("deck-change");
    expect(byTestId("deck-window")!.textContent).not.toContain("Tournament");
    click("deck-tile-garen");
    expect(sent(connection, "deck").at(-1)).toMatchObject({ deck: { id: "garen" } });
  });

  it("waits for a friend who lost the connection", () => {
    welcome(room(), { p1: seatView("p1"), p2: seatView("p2", { connected: false }) });
    expect(text("presence-notice")).toBe("okafor lost connection.");
    expect(text("room-waiting")).toBe("Waiting for them");
    expect(text("online-leave")).toBe("Close room");
  });

  it("says the server can't be reached while the room is still loading", () => {
    const connection = room();
    act(() => connection.handlers.onStatus("reconnecting"));
    expect(text("online-connection-banner")).toBe("Couldn’t reach the game server. Reconnecting.");
  });

  it("offers to use the room here after another tab takes it", () => {
    const connection = room();
    welcome(connection, { p1: seatView("p1") });
    act(() => connection.handlers.onStatus("closed", { code: 4001, reason: "replaced" }));
    expect(text("play-notice")).toBe("This room is open in another tab.");
    click("room-use-here");
    expect(connections).toHaveLength(2);
    expect(connections[1]!.hello()).toMatchObject({ action: "resume", token: "seat-token" });
    expect(byTestId("play-notice")).toBeNull();
  });

  it.each([
    ["room_not_found", "no-room"],
    ["room_full", "room-full"],
  ])("sends %s from a link back to the code field", (code, notice) => {
    act(() => root.render(<OnlineRoom code={CODE} decks={DECKS} />));
    receive(connections[0]!, { type: "error", code, message: "x" });
    expect(replace).toHaveBeenCalledWith(`/online?notice=${notice}&code=${CODE}`);
  });

  function takenOver() {
    const connection = room();
    welcome(connection, { p1: seatView("p1") });
    act(() => connection.handlers.onStatus("closed", { code: 4001, reason: "replaced" }));
    return connection;
  }

  it("goes back to Play from a replaced tab without touching the seat", () => {
    const connection = takenOver();
    expect(text("online-leave")).toBe("Back to Play");
    click("online-leave");
    expect(push).toHaveBeenCalledWith("/online?view=room");
    expect(sent(connection, "leave")).toHaveLength(0);
    expect(connections).toHaveLength(1);
    expect(readOnlineSession(CODE)).not.toBeNull();
  });

  it("does not take the seat back by itself when the network returns", () => {
    takenOver();
    const render = () =>
      act(() =>
        root.render(<OnlineRoom code={CODE} decks={DECKS} authToken="auth" accountName="Ana" />),
      );
    online = false;
    render();
    online = true;
    render();
    expect(connections).toHaveLength(1);
    expect(text("play-notice")).toBe("This room is open in another tab.");
    click("room-use-here");
    expect(connections).toHaveLength(2);
  });

  it("keeps the layout for the phone: code on the friend side, leave below", () => {
    viewport(false);
    welcome(room(), { p1: seatView("p1") });
    expect(text("online-seat-p2")).toContain("Send this code");
    expect(byTestId("online-seat-p2")!.contains(byTestId("online-room-code"))).toBe(true);
    expect(document.querySelectorAll('[data-testid="online-leave"]')).toHaveLength(1);
  });
});

describe("leaving and cancelling with a bad connection", () => {
  it("leaves at once and tells the server when the socket is back", () => {
    const connection = room();
    welcome(connection, { p1: seatView("p1") });
    delivers = false;
    click("online-leave");
    expect(push).toHaveBeenCalledWith("/online?view=room");
    expect(window.localStorage.getItem(onlineSessionKey(CODE))).toBeNull();
    const farewell = connections[1]!;
    expect(farewell.hello()).toMatchObject({ action: "resume", token: "seat-token" });
    delivers = true;
    receive(farewell, { type: "welcome", roomCode: CODE, seat: "p1" });
    expect(sent(farewell, "leave")).toHaveLength(1);
    expect(farewell.dispose).toHaveBeenCalled();
  });

  it("does not open a second connection when leave was delivered", () => {
    const connection = room();
    welcome(connection, { p1: seatView("p1") });
    click("online-leave");
    expect(connections).toHaveLength(1);
  });

  it("never marks ready again after Cancel ready with the socket down", () => {
    const connection = room();
    welcome(connection, { p1: seatView("p1", { ready: true }), p2: seatView("p2") });
    delivers = false;
    click("online-unready");
    expect(byTestId("online-unready")).toBeNull();
    delivers = true;
    // Volta a conexão: o servidor ainda diz "ready", a tela não.
    welcome(connection, { p1: seatView("p1", { ready: true }), p2: seatView("p2") });
    expect(byTestId("online-unready")).toBeNull();
    expect(byTestId("online-ready")).not.toBeNull();
    expect(sent(connection, "ready").at(-1)).toMatchObject({ ready: false });
    update(connection, { p1: seatView("p1"), p2: seatView("p2") });
    update(connection, { p1: seatView("p1", { ready: true }), p2: seatView("p2") });
    expect(byTestId("online-unready")).not.toBeNull();
  });
});

describe("the format in the room (#1488)", () => {
  const bestOf3 = (seats: RoomView["seats"]) => roomView(seats, { bestOf: 3, practice: false });
  const seat = (connection: Captured, view: RoomView, mySeat: "p1" | "p2" = "p1") =>
    receive(connection, {
      type: "welcome",
      v: PROTOCOL_VERSION,
      role: "player",
      seat: mySeat,
      roomCode: CODE,
      token: "seat-token",
      room: view,
    });

  it("says it over the code, on the computer and on the phone", () => {
    seat(room(), bestOf3({ p1: seatView("p1") }));
    expect(document.body.textContent).toContain("Best of 3. Send this code to your friend.");
    act(() => root.unmount());
    root = createRoot(container);
    viewport(false);
    seat(room(), bestOf3({ p1: seatView("p1") }));
    expect(text("online-seat-p2")).toContain("Best of 3");
  });

  it("says one game the same way", () => {
    welcome(room(), { p1: seatView("p1") });
    expect(document.body.textContent).toContain("One game. Send this code to your friend.");
  });

  it("tells who joins, before they get ready", () => {
    seat(room("p2"), bestOf3({ p1: seatView("p1"), p2: seatView("p2") }), "p2");
    expect(text("online-seat-p1")).toContain("Friend, best of 3");
  });
});
