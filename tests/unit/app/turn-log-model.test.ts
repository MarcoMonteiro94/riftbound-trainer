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
  const labelOf = (seat: "p1" | "p2") => (seat === "p1" ? "You" : "Bot");
  it("writes turn headers and seat labels as readable English", () => {
    const sections: TurnSection[] = [
      {
        turn: 1,
        title: "Turn 1 · You",
        chunks: [
          {
            action: action(0, [line(1, "cardPlayed", "You played X")], "p1"),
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
