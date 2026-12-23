// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ChainPanel } from "@/components/table/ChainPanel";
import { MAIN_BUTTON_DESKTOP_MEDIA } from "@/components/table/main-button-position";
import { MatchProvider } from "@/lib/sim/client/react";
import {
  createMatchController,
  createRemoteMatchController,
  type MatchController,
} from "@/lib/sim/client";
import type {
  CardDefinition,
  CardDefinitionMap,
  CardInstanceId,
  GameConfigInput,
  IntentInput,
  Seat,
} from "@/lib/sim/engine";
import {
  MatchSession,
  PROTOCOL_VERSION,
  type ClientMessage,
  type MatchSnapshot,
  type ServerMessage,
} from "@/lib/sim/online";
import type { OnlineConnection } from "@/lib/sim/online/connection";

/**
 * #1445: no online, o passe do Auto resolve leva um tempo até o servidor responder. A sua
 * carta não pode aparecer grande nesse intervalo, nem depois com a Priority do oponente.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function card(
  id: string,
  type: CardDefinition["type"],
  domains: CardDefinition["domains"],
  extra: Partial<CardDefinition> = {},
): CardDefinition {
  return {
    id,
    name: id,
    type,
    domains,
    energyCost: 0,
    powerCost: [],
    tags: [],
    ...extra,
  };
}

const draw = (id: string, domain: "fury" | "mind", timing: "action" | "reaction") =>
  card(id, "spell", [domain], { timing, effect: { kind: "draw", amount: 1 } });

const DEFS: CardDefinitionMap = Object.fromEntries(
  [
    card("a-legend", "legend", ["fury"]),
    card("a-champion", "unit", ["fury"], { might: 1 }),
    card("b-legend", "legend", ["mind"]),
    card("b-champion", "unit", ["mind"], { might: 1 }),
    card("rune-fury", "rune", ["fury"]),
    card("rune-mind", "rune", ["mind"]),
    card("bf-1", "battlefield", []),
    card("bf-2", "battlefield", []),
    card("bf-3", "battlefield", []),
    draw("p1-spell", "fury", "action"),
    draw("p1-reaction", "fury", "reaction"),
    draw("p2-spell", "mind", "action"),
    card("p1-unit", "unit", ["fury"], { might: 1 }),
  ].map((def) => [def.id, def]),
);

const half = (a: string, b: string) => [...Array(3).fill(a), ...Array(3).fill(b)] as string[];

const CONFIG: GameConfigInput = {
  seed: 3,
  mode: "duel",
  firstPlayer: "p1",
  setup: "auto",
  players: {
    p1: {
      legend: "a-legend",
      champion: "a-champion",
      mainDeck: half("p1-spell", "p1-reaction"),
      runeDeck: Array.from({ length: 12 }, () => "rune-fury"),
      battlefields: ["bf-1", "bf-2", "bf-3"],
    },
    p2: {
      legend: "b-legend",
      champion: "b-champion",
      mainDeck: half("p2-spell", "p2-spell"),
      runeDeck: Array.from({ length: 12 }, () => "rune-mind"),
      battlefields: ["bf-1", "bf-2", "bf-3"],
    },
  },
};

function playOf(controller: MatchController, seat: Seat, defId: string): IntentInput {
  const state = controller.getState();
  const intent = controller
    .legalIntents(seat)
    .find((i) => i.type === "playCard" && state.cards[i.cardId as CardInstanceId]?.defId === defId);
  if (!intent) throw new Error(`no ${defId} to play`);
  return intent;
}

/** The intents that reach `seat`'s Main Phase. */
function prefix(seat: Seat, config: GameConfigInput): IntentInput[] {
  const local = createMatchController({ config, defs: DEFS, viewer: "p1" });
  const intents: IntentInput[] = [];
  for (let guard = 0; guard < 100; guard += 1) {
    const state = local.getState();
    if (state.turn.phase === "main" && state.turn.turnPlayer === seat) return intents;
    const legal = (["p1", "p2"] as const).flatMap((s) =>
      local.legalIntents(s).filter((i) => i.type !== "concede"),
    );
    const next =
      legal.find((i) => i.type === "mulligan") ??
      legal.find((i) => i.type === "startGame") ??
      legal.find((i) => i.type === "endTurn") ??
      legal.find((i) => i.type === "passPriority") ??
      legal[0]!;
    expect(local.dispatch(next).ok).toBe(true);
    intents.push(next);
  }
  throw new Error(`never reached ${seat} main`);
}

class FakeConnection implements OnlineConnection {
  status: ConnectionStatus = "connected";
  readonly sent: ClientMessage[] = [];
  send(message: ClientMessage): boolean {
    if (this.status !== "connected") return false;
    this.sent.push(message);
    return true;
  }
  close(): void {
    this.status = "closed";
  }
  dispose(): void {
    this.status = "closed";
  }
}

function stateMessage(snapshot: MatchSnapshot): ServerMessage {
  return {
    type: "state",
    v: PROTOCOL_VERSION,
    matchId: snapshot.matchId,
    seq: snapshot.seq,
    view: snapshot.view,
    legal: snapshot.legal,
    defsAdded: {},
    entry: snapshot.log.at(-1)!,
    clocks: snapshot.clocks,
    presence: snapshot.presence,
    rematch: snapshot.rematch,
    history: snapshot.history,
  };
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  window.localStorage.clear();
  // A desktop width: without it the card is never large and the test proves nothing.
  Object.defineProperty(document.documentElement, "clientWidth", {
    configurable: true,
    value: 1440,
  });
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === MAIN_BUTTON_DESKTOP_MEDIA,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  delete (document.documentElement as unknown as { clientWidth?: number }).clientWidth;
});

function setup(mode: "off" | "on") {
  const session = MatchSession.fromConfig(CONFIG, DEFS, undefined, {
    initialIntents: prefix("p1", CONFIG),
  });
  const sent: ClientMessage[] = [];
  const connection: OnlineConnection = {
    status: "connected",
    send: (message: ClientMessage) => (sent.push(message), true),
    close: () => {},
    dispose: () => {},
  } as unknown as OnlineConnection;
  const controller = createRemoteMatchController({
    connection,
    roomCode: "ROOM2345",
    seat: "p1",
    initial: session.snapshotFor("p1"),
  });
  let elapse: (() => void) | null = null;
  controller.setAutoResolvePacer({
    schedule(run) {
      elapse = run;
      return () => {
        elapse = null;
      };
    },
  });
  controller.setAutoResolveMode(mode);

  let sequence = 0;
  const serve = (seat: Seat, intent: IntentInput) => {
    const result = session.apply(seat, {
      intentId: `i${(sequence += 1)}`,
      expectedSeq: session.snapshotFor("p1").seq,
      intent,
    });
    expect(result.ok).toBe(true);
    act(() => controller.applyServerMessage(stateMessage(session.snapshotFor("p1"))));
  };

  act(() =>
    root.render(
      <MatchProvider controller={controller}>
        <ChainPanel seat="p1" defs={DEFS} />
      </MatchProvider>,
    ),
  );
  const panel = () => container.querySelector('section[aria-label="Chain"]')!;
  return { controller, serve, panel, sent, elapse: () => act(() => elapse!()) };
}

it("never shows your own item large while the pass is on its way to the server", () => {
  const { controller, serve, panel, sent, elapse } = setup("on");

  const cast = playOf(controller, "p1", "p1-spell");
  act(() => void controller.dispatch(cast));
  serve("p1", cast);
  expect(controller.getAutoPass()?.kind).toBe("resolving");
  expect(panel().getAttribute("data-large")).toBeNull();

  elapse();
  const pass = sent.at(-1)!;
  expect(pass).toMatchObject({ type: "intent", intent: { type: "passPriority" } });
  expect(controller.getAutoPass()).toBeNull();
  expect(panel().getAttribute("data-large")).toBeNull();

  serve("p1", { type: "passPriority", seat: "p1" });
  expect(controller.getState().chain.priority).toBe("p2");
  expect(panel().getAttribute("data-large")).toBeNull();
});

it("shows the same item large with Auto resolve Off", () => {
  const { controller, serve, panel } = setup("off");
  const cast = playOf(controller, "p1", "p1-spell");
  act(() => void controller.dispatch(cast));
  serve("p1", cast);
  expect(panel().getAttribute("data-large")).toBe("true");
});
