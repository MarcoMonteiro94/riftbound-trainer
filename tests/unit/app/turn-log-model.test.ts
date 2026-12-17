import type { CardInstanceId } from "@/lib/sim/engine";
import { describe, expect, it } from "vitest";
import {
  copyLogText,
  groupActionsByTurn,
  splitLine,
  type LoggedAction,
  type TurnSection,
} from "@/app/practice/turn-log-model";
import type { LogEntry } from "@/lib/sim/client/log";

const cid = (value: string) => value as CardInstanceId;
const line = (turn: number, kind: LogEntry["kind"], text: string, extra?: Partial<LogEntry>) =>
  ({
    turn,
    seat: "p1",
    kind,
    text,
    cardRefs: [],
    cardNames: [],
    minor: false,
    ...extra,
  }) as LogEntry;
const action = (index: number, lines: LogEntry[], seat: "p1" | "p2" = "p1"): LoggedAction => ({
  seat,
  lines,
  index,
});

describe("groupActionsByTurn", () => {
  it("makes the turn header the section title and keeps the rest as lines", () => {
    const sections = groupActionsByTurn([
      action(0, [line(1, "turnStarted", "Turn 1 · You"), line(1, "cardPlayed", "You played X")]),
    ]);
    expect(sections).toHaveLength(1);
    expect(sections[0]!.title).toBe("Turn 1 · You");
    expect(sections[0]!.chunks.flatMap((c) => c.lines.map((l) => l.text))).toEqual([
      "You played X",
    ]);
  });

  it("splits an action that crosses the turn change and opens the next turn", () => {
    const end = action(1, [
      line(1, "cardsDrawn", "You ended the turn"),
      line(2, "turnStarted", "Turn 2 · Opponent", { seat: "p2" }),
    ]);
    const sections = groupActionsByTurn([action(0, [line(1, "turnStarted", "Turn 1 · You")]), end]);
    expect(sections.map((s) => s.title)).toEqual(["Turn 1 · You", "Turn 2 · Opponent"]);
    expect(sections[0]!.chunks).toHaveLength(1);
    expect(sections[1]!.chunks).toHaveLength(0);
  });

  it("hides minor lines when asked and names setup and a turn begun before the log", () => {
    const actions = [
      action(0, [line(0, "mulligan", "You kept your hand")]),
      action(1, [
        line(3, "cardPlayed", "You played X"),
        line(3, "phaseStarted", "Main", { minor: true }),
      ]),
    ];
    const key = groupActionsByTurn(actions, { hideMinor: true });
    expect(key.map((s) => s.title)).toEqual(["Setup", "Turn 3"]);
    expect(key[1]!.chunks[0]!.lines).toHaveLength(1);
    const all = groupActionsByTurn(actions);
    expect(all[1]!.chunks[0]!.lines.map((line) => line.text)).toEqual(["You played X", "Main"]);
  });
});

describe("chunk label is the real actor of each line (#615)", () => {
  const seatsOf = (actions: LoggedAction[]) =>
    groupActionsByTurn(actions).flatMap((s) =>
      s.chunks.map((c) => [c.seat, c.lines.map((l) => l.text)] as const),
    );

  it("a turn-start draw of the other seat is not labelled with the intent's actor", () => {
    // p1 ends the turn (the intent's actor); the next turn opens for p2, who draws.
    const end = action(
      0,
      [
        line(1, "phaseStarted", "You ended the turn"),
        line(2, "turnStarted", "Turn 2 · Opponent", { seat: "p2" }),
        line(2, "cardsDrawn", "Opponent drew 1 card", { seat: "p2" }),
      ],
      "p1",
    );
    expect(seatsOf([end])).toEqual([
      ["p1", ["You ended the turn"]],
      ["p2", ["Opponent drew 1 card"]],
    ]);
  });

  it("opponent turn, combat and a trigger each keep their own seat", () => {
    const attack = action(
      1,
      [
        line(2, "cardPlayed", "Opponent played X", { seat: "p2" }),
        line(2, "combatStarted", "Combat at A", { seat: "p2" }),
        line(2, "targeted", "You triggered Y", { seat: "p1" }),
        line(2, "cardPlayed", "Y dealt 2 damage", { seat: "p1" }),
      ],
      "p2",
    );
    expect(seatsOf([attack])).toEqual([
      ["p2", ["Opponent played X", "Combat at A"]],
      ["p1", ["You triggered Y", "Y dealt 2 damage"]],
    ]);
  });

  it("a line with no actor gets the Game label", () => {
    const ready = action(1, [line(2, "runeActivated", "Cards readied", { seat: null })], "p2");
    const [chunk] = groupActionsByTurn([ready])[0]!.chunks;
    expect(chunk!.seat).toBeNull();
    expect(
      copyLogText(groupActionsByTurn([ready]), (seat) =>
        seat === null ? "Game" : seat === "p1" ? "You" : "Bot",
      ),
    ).toContain("Game: Cards readied");
  });
});

describe("splitLine", () => {
  it("cuts the card names out of the text", () => {
    const parts = splitLine(
      line(1, "cardPlayed", "You played Annie and Teemo", {
        cardRefs: [cid("c1"), cid("c2")],
        cardNames: ["Annie", "Teemo"],
      }),
    );
    expect(parts).toEqual([
      { kind: "text", text: "You played " },
      { kind: "card", text: "Annie", ref: cid("c1") },
      { kind: "text", text: " and " },
      { kind: "card", text: "Teemo", ref: cid("c2") },
    ]);
  });

  it("keeps a line whose name is not in the text as plain text", () => {
    const parts = splitLine(
      line(1, "cardPlayed", "A card", { cardRefs: [cid("c1")], cardNames: ["X"] }),
    );
    expect(parts).toEqual([{ kind: "text", text: "A card" }]);
  });
});

describe("copyLogText", () => {
  const labelOf = (seat: "p1" | "p2" | null) =>
    seat === null ? "Game" : seat === "p1" ? "You" : "Bot";
  it("writes turn headers and seat labels as readable English", () => {
    const sections: TurnSection[] = [
      {
        turn: 1,
        title: "Turn 1 · You",
        chunks: [
          {
            action: action(0, [line(1, "cardPlayed", "You played X")], "p1"),
            seat: "p1",
            lines: [line(1, "cardPlayed", "You played X")],
          },
        ],
      },
      {
        turn: 2,
        title: "Turn 2 · Bot",
        chunks: [
          {
            action: action(1, [line(2, "cardsDrawn", "Opponent drew 1 card")], "p2"),
            seat: "p2",
            lines: [line(2, "cardsDrawn", "Opponent drew 1 card", { seat: "p2" })],
          },
        ],
      },
    ];
    const text = copyLogText(sections, labelOf);
    expect(text).toContain("Turn 1 · You");
    expect(text).toContain("You: You played X");
    expect(text).toContain("Turn 2 · Bot");
    expect(text).toContain("Bot: Opponent drew 1 card");
    expect(text.indexOf("Turn 1")).toBeLessThan(text.indexOf("Turn 2"));
  });
});

describe("rune payment lines (#732)", () => {
  const rune = (
    text: string,
    payment: NonNullable<LogEntry["payment"]>,
    seat: "p1" | "p2" = "p1",
  ) => line(2, "runeActivated", text, { payment, seat });
  const you = (energy: number, power: [import("@/lib/sim/engine").Domain, number][] = []) => ({
    actor: "You",
    energy,
    power,
  });

  it("folds consecutive Rune lines of a seat into one paid line", () => {
    const lines = [
      rune("You exhausted Fury Rune and added 1 Energy", you(1)),
      rune("You exhausted Fury Rune and added 1 Energy", you(1)),
      rune("You recycled Fury Rune and added 1 Fury Power", you(0, [["fury", 1]])),
      rune("You recycled Mind Rune and added 1 Mind Power", you(0, [["mind", 1]])),
      line(2, "cardPlayed", "You played Bilgewater Tracker"),
    ];
    const [section] = groupActionsByTurn([action(0, lines)]);
    const texts = section!.chunks.flatMap((c) => c.lines.map((l) => l.text));
    expect(texts).toEqual([
      "You paid 4: 2 Energy + 1 Fury Power + 1 Mind Power",
      "You played Bilgewater Tracker",
    ]);
  });

  it("keeps a single Rune line and never folds across seats or other events", () => {
    const solo = rune("You exhausted Fury Rune and added 1 Energy", you(1));
    const other = rune(
      "Opponent exhausted Calm Rune and added 1 Energy",
      { ...you(1), actor: "Opponent" },
      "p2",
    );
    const sections = groupActionsByTurn([
      action(0, [solo, line(2, "cardPlayed", "You played X"), solo]),
      action(1, [other], "p2"),
    ]);
    const texts = sections[0]!.chunks.flatMap((c) => c.lines.map((l) => l.text));
    expect(texts).toEqual([
      "You exhausted Fury Rune and added 1 Energy",
      "You played X",
      "You exhausted Fury Rune and added 1 Energy",
      "Opponent exhausted Calm Rune and added 1 Energy",
    ]);
  });

  it("shows the folded line in Key events too", () => {
    const lines = [rune("a", you(1)), rune("b", you(2))];
    const [section] = groupActionsByTurn([action(0, lines)], { hideMinor: true });
    expect(section!.chunks[0]!.lines.map((l) => l.text)).toEqual(["You paid 3: 3 Energy"]);
  });
});
