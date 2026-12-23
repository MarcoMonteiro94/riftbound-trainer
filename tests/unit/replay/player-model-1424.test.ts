/** #1424: o modelo da tela do replay (jogadas, turnos, momentos e navegação). */
import { beforeAll, describe, expect, it } from "vitest";
import { loadReplayTimeline, type ReplayTimeline } from "@/lib/sim/replay";
import {
  buildReplayModel,
  headline,
  momentFrom,
  playAtStep,
  stepPercent,
  turnOfPlay,
  type ReplayModel,
} from "@/lib/sim/replay/player-model";
import { recordedMatch } from "./support/matches";

let timeline: ReplayTimeline;
let model: ReplayModel;
let total: number;

beforeAll(async () => {
  const { replay, defs } = await recordedMatch(1, "heuristic");
  total = replay.intents.length + 1;
  timeline = loadReplayTimeline(replay, { viewer: "p1", defs });
  model = buildReplayModel(timeline, total);
}, 30_000);

describe("replay player model (#1424)", () => {
  it("keeps only the steps that change the table and never loses a log line", () => {
    const changing = timeline.steps.filter((step, i) => i === 0 || step.changesTable);
    expect(model.plays.map((play) => play.step)).toEqual(changing.map((step) => step.index));
    expect(model.plays.flatMap((play) => play.lines)).toEqual(
      timeline.steps.flatMap((step) =>
        step.lines.filter((line) => !line.minor && !/^Turn \d+ · /.test(line.text)),
      ),
    );
  });

  it("splits the bar into turns with their owner and own turn number", () => {
    expect(model.turns[0]).toMatchObject({ seat: null, number: 0, from: 0 });
    const played = model.turns.slice(1);
    expect(played.length).toBeGreaterThan(3);
    for (const seat of ["p1", "p2"] as const) {
      const numbers = played.filter((turn) => turn.seat === seat).map((turn) => turn.number);
      expect(numbers).toEqual(numbers.map((_, i) => i + 1));
    }
    expect(model.turns.at(-1)!.to).toBe(model.plays.length - 1);
  });

  it("lists the moments in order, ending with the end of the match", () => {
    const plays = model.moments.map((moment) => moment.play);
    expect([...plays].sort((a, b) => a - b)).toEqual(plays);
    expect(model.moments.map((moment) => moment.kind)).not.toContain("point");
    expect(model.moments.at(-1)!.kind).toBe("end");
  });

  it("navigates by step, percent and moment", () => {
    const last = model.plays.length - 1;
    expect(playAtStep(model, 0)).toBe(0);
    expect(playAtStep(model, total)).toBe(last);
    expect(playAtStep(model, model.plays[3]!.step)).toBe(3);
    expect(stepPercent(model, 0)).toBe(0);
    expect(stepPercent(model, total - 1)).toBe(100);
    const first = model.moments[0]!.play;
    expect(momentFrom(model, 0, 1)).toBe(model.moments.find((m) => m.play > 0)!.play);
    expect(momentFrom(model, first, -1)).toBe(0);
    expect(momentFrom(model, last, 1)).toBe(last);
    expect(turnOfPlay(model, last)).toBe(model.turns.at(-1));
  });

  it("summarizes a play with its first line, leaving out minor ones", () => {
    const play = model.plays.find((item) => item.lines.length > 0)!;
    const deed = model.plays.find((item) => item.lines.some((line) => / played /.test(line.text)))!;
    expect(headline(deed)!.text).toMatch(/\b(played|scored|moved|used|hid)\b/);
    expect(play.lines).toContain(headline(play));
    expect(model.plays.flatMap((item) => item.lines).some((line) => line.minor)).toBe(false);
    expect(headline({ ...play, lines: [] })).toBeNull();
  });

  it("ends the bar where an outdated replay stops", () => {
    const short: ReplayTimeline = {
      ...timeline,
      status: "outdated",
      steps: timeline.steps.slice(0, 26),
      marks: timeline.marks.filter((mark) => mark.step < 26),
    };
    const stopped = buildReplayModel(short, total);
    expect(stopped.plays.at(-1)!.step).toBeLessThan(26);
    expect(stopped.totalSteps).toBe(total);
    expect(stepPercent(stopped, 25)).toBeLessThan(100);
  });
});
