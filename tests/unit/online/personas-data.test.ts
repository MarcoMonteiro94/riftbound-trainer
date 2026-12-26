import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { TOURNAMENT_DECKS } from "@/lib/sim/cards";
import { CARDBACK_IDS } from "@/lib/cosmetics";
import {
  PERSONA_RANKED_IDS,
  PERSONAS,
  personasByDeck,
  DEFAULT_PERSONA_SETTINGS,
  isPersonaActiveAt,
  pickPersona,
  personaTurnDelayMs,
  shouldPersonaConcede,
  personaSurrenders,
  personaAcceptsRematch,
  findPersona,
} from "@/server/online/personas";

/** Published event player handles used as sources in docs/tournament-decks.md. */
const REAL_PLAYER_HANDLES = [
  "asc-a-turtle",
  "argan",
  "dss-ddragon999",
  "pieisgood15",
  "asc-weiseguy",
  "asiptofu",
  "lets-see-lol",
] as const;

const skillTier = (skill: number): "strong" | "medium" | "weak" =>
  skill >= 70 ? "strong" : skill >= 55 ? "medium" : "weak";

function activeHoursDuration(hours: { readonly startHour: number; readonly endHour: number }) {
  return (hours.endHour - hours.startHour + 24) % 24;
}

describe("#1315 persona catalog", () => {
  it("maps every persona to the fixed ranked_id seeded by migration 0016", () => {
    const sql = readFileSync(
      path.resolve(__dirname, "../../../supabase/migrations/0016_personas_1316.sql"),
      "utf8",
    );
    const rows = new Map(
      [...sql.matchAll(/\('([^']+)', '[^']+', '([0-9a-f-]{36})'\)/g)].map((match) => [
        match[1]!,
        match[2]!,
      ]),
    );
    expect(rows.size).toBe(PERSONAS.length);
    for (const persona of PERSONAS) {
      expect(PERSONA_RANKED_IDS[persona.id], persona.id).toBe(rows.get(persona.id));
    }
    expect(new Set(Object.values(PERSONA_RANKED_IDS)).size).toBe(24);
  });

  // #1524: o 9º deck (Vex) não ganha persona nova (exigiria gravar no banco de
  // produção); uma do deck mais fraco (Diana) passa a jogar com ele.
  it("has 24 personas, 3 per deck except Diana (2) and Vex (1)", () => {
    expect(PERSONAS).toHaveLength(24);
    expect(TOURNAMENT_DECKS).toHaveLength(9);
    const ids = new Set(PERSONAS.map((persona) => persona.id));
    expect(ids.size).toBe(24);
    for (const deck of TOURNAMENT_DECKS) {
      const group = personasByDeck(deck.id);
      const size = { "diana-scorn-of-the-moon": 2, "vex-gloomist": 1 }[deck.id] ?? 3;
      expect(group, `deck ${deck.id}`).toHaveLength(size);
    }
  });

  it("keeps invented ids that match no real player handle or deck id", () => {
    const forbidden = new Set([
      ...REAL_PLAYER_HANDLES.map((name) => name.toLowerCase()),
      ...TOURNAMENT_DECKS.map((deck) => deck.id.toLowerCase()),
    ]);
    for (const persona of PERSONAS) {
      const id = persona.id.toLowerCase();
      expect(id.length).toBeGreaterThanOrEqual(3);
      expect(id.length).toBeLessThanOrEqual(24);
      for (const real of forbidden) {
        expect(id, `${persona.id} vs ${real}`).not.toBe(real);
        expect(id, `${persona.id} contains ${real}`).not.toContain(real);
      }
    }
  });

  it("registers card back, style weights, skill, surrender chance and a valid turn time range", () => {
    for (const persona of PERSONAS) {
      expect(CARDBACK_IDS, `${persona.id} card back`).toContain(persona.cardBack);
      expect(Number.isInteger(persona.skill), `${persona.id} skill`).toBe(true);
      expect(persona.skill).toBeGreaterThanOrEqual(0);
      expect(persona.skill).toBeLessThanOrEqual(100);
      expect(persona.turnTimeMs.minMs).toBeGreaterThanOrEqual(250);
      expect(persona.turnTimeMs.maxMs).toBeGreaterThanOrEqual(persona.turnTimeMs.minMs);
      expect(persona.rematchRefuseRate).toBeGreaterThanOrEqual(0);
      expect(persona.rematchRefuseRate).toBeLessThanOrEqual(1);
      expect(persona.surrenderChance).toBeGreaterThanOrEqual(0);
      expect(persona.surrenderChance).toBeLessThanOrEqual(1);
      for (const [key, value] of Object.entries(persona.style)) {
        expect(Number.isFinite(value), `${persona.id}.${key}`).toBe(true);
        expect(value, `${persona.id}.${key}`).toBeGreaterThan(0);
      }
      expect(persona.activeHours.startHour).toBeGreaterThanOrEqual(0);
      expect(persona.activeHours.startHour).toBeLessThan(24);
      expect(persona.activeHours.endHour).toBeGreaterThanOrEqual(0);
      expect(persona.activeHours.endHour).toBeLessThan(24);
      const duration = activeHoursDuration(persona.activeHours);
      expect(duration, `${persona.id} active hours duration`).toBeGreaterThanOrEqual(10);
      expect(duration, `${persona.id} active hours duration`).toBeLessThanOrEqual(14);
    }
  });

  it("spreads skills evenly across every hour with overlapping 10-14 h windows", () => {
    expect(new Set(PERSONAS.map((persona) => persona.activeHours.startHour)).size).toBe(24);
    for (const tier of ["strong", "medium", "weak"] as const) {
      expect(PERSONAS.filter((persona) => skillTier(persona.skill) === tier)).toHaveLength(8);
    }
    for (let hour = 0; hour < 24; hour += 1) {
      const now = Date.UTC(2026, 11, 22, hour, 0, 0);
      const active = PERSONAS.filter((persona) => isPersonaActiveAt(persona, now));
      expect(active.length, `hour ${hour} active`).toBeGreaterThanOrEqual(10);
      for (const tier of ["strong", "medium", "weak"] as const) {
        expect(
          active.filter((persona) => skillTier(persona.skill) === tier).length,
          `hour ${hour} ${tier}`,
        ).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it("picks active personas without repeating the last one or a busy one", () => {
    const now = Date.UTC(2026, 11, 22, 0, 0, 0);
    const active = PERSONAS.filter((persona) => isPersonaActiveAt(persona, now));
    const [first, second, third] = active;
    expect(first && second && third).toBeTruthy();

    const picked = pickPersona({
      personas: PERSONAS,
      now,
      lastPersonaId: first!.id,
      random: () => 0,
    });
    expect(picked).not.toBeNull();
    expect(picked!.id).not.toBe(first!.id);

    const pool = [first!, second!, third!];
    const avoidLast = pickPersona({
      personas: pool,
      now,
      lastPersonaId: first!.id,
      random: () => 0,
    });
    expect(avoidLast?.id).toBe(second!.id);

    const busySecond = pickPersona({
      personas: pool,
      now,
      lastPersonaId: first!.id,
      busyPersonaIds: new Set([first!.id, second!.id]),
      random: () => 0,
    });
    expect(busySecond?.id).toBe(third!.id);

    // Fallback: last only comes back when it is the only free persona.
    const onlyLastFree = pickPersona({
      personas: pool,
      now,
      lastPersonaId: first!.id,
      busyPersonaIds: new Set([second!.id, third!.id]),
      random: () => 0,
    });
    expect(onlyLastFree?.id).toBe(first!.id);

    const noneFree = pickPersona({
      personas: pool,
      now,
      busyPersonaIds: new Set(pool.map((persona) => persona.id)),
      random: () => 0,
    });
    expect(noneFree).toBeNull();
  });

  it("defaults to off with the 20-30 s wait range", () => {
    expect(DEFAULT_PERSONA_SETTINGS.enabled).toBe(false);
    expect(DEFAULT_PERSONA_SETTINGS.tables).toBe(2);
    expect(DEFAULT_PERSONA_SETTINGS.rankedMatches).toBe(false);
    expect(DEFAULT_PERSONA_SETTINGS.waitMinMs).toBe(20_000);
    expect(DEFAULT_PERSONA_SETTINGS.waitMaxMs).toBe(30_000);
    expect(DEFAULT_PERSONA_SETTINGS.maxConcurrentMatches).toBeGreaterThanOrEqual(3);
  });
});

describe("#1315 persona behavior", () => {
  const persona = findPersona("kuroz7")!;

  it("paces forced moves fast and clamps long decisions under the clock", () => {
    const forced = personaTurnDelayMs({
      persona,
      optionCount: 1,
      actionTimeoutMs: 120_000,
      matchId: "forced",
      seq: 1,
    });
    expect(forced).toBe(persona.turnTimeMs.minMs);

    let longFound = false;
    for (let seq = 0; seq < 200 && !longFound; seq += 1) {
      const delay = personaTurnDelayMs({
        persona,
        optionCount: 8,
        actionTimeoutMs: 120_000,
        matchId: "long-clamp",
        seq,
      });
      if (delay > persona.turnTimeMs.maxMs) {
        longFound = true;
        expect(delay).toBeGreaterThanOrEqual(persona.turnTimeMs.maxMs * 2);
        expect(delay).toBeLessThanOrEqual(persona.turnTimeMs.maxMs * 3);
      }
    }
    expect(longFound).toBe(true);

    const capped = personaTurnDelayMs({
      persona,
      optionCount: 8,
      actionTimeoutMs: 1_500,
      matchId: "long-clamp",
      seq: 0,
    });
    expect(capped).toBeLessThan(1_500);
  });

  it("spreads common decisions across the range with a middle-weighted shape", () => {
    const samples = Array.from({ length: 500 }, (_, seq) =>
      personaTurnDelayMs({
        persona,
        optionCount: 4,
        actionTimeoutMs: 120_000,
        matchId: "distribution",
        seq,
      }),
    ).sort((a, b) => a - b);
    const min = samples[0]!;
    const max = samples.at(-1)!;
    const median = (samples[249]! + samples[250]!) / 2;
    const rangeMin = persona.turnTimeMs.minMs;
    const rangeMax = persona.turnTimeMs.maxMs;
    const span = rangeMax - rangeMin;
    expect(min).toBeGreaterThanOrEqual(rangeMin);
    expect(min).toBeLessThanOrEqual(rangeMin + span * 0.15);
    expect(max).toBeLessThanOrEqual(rangeMax);
    expect(max).toBeGreaterThanOrEqual(rangeMax - span * 0.15);
    expect(median).toBeGreaterThanOrEqual(rangeMin + span * 0.42);
    expect(median).toBeLessThanOrEqual(rangeMin + span * 0.58);
  });

  it("gives ~8% long 2x-3x thinks on difficult decisions instead of a metronome", () => {
    const rangeMax = persona.turnTimeMs.maxMs;
    const samples = Array.from({ length: 500 }, (_, seq) =>
      personaTurnDelayMs({
        persona,
        optionCount: 7,
        actionTimeoutMs: 120_000,
        matchId: "difficult",
        seq,
      }),
    );
    const long = samples.filter((delay) => delay >= rangeMax * 2 && delay <= rangeMax * 3);
    const ratio = long.length / samples.length;
    expect(ratio).toBeGreaterThanOrEqual(0.05);
    expect(ratio).toBeLessThanOrEqual(0.12);
    const short = samples.filter((delay) => delay <= rangeMax);
    expect(short.length).toBeGreaterThan(400);
    const belowNinety = samples.filter((delay) => delay < rangeMax * 0.9).length;
    expect(belowNinety).toBeGreaterThan(300);
  });

  it("takes 40%-60% of the maximum when continuing the previous action in the same turn", () => {
    const rangeMax = persona.turnTimeMs.maxMs;
    const samples = Array.from({ length: 500 }, (_, seq) =>
      personaTurnDelayMs({
        persona,
        optionCount: 5,
        actionTimeoutMs: 120_000,
        matchId: "same-turn",
        seq,
        continuesTurn: true,
      }),
    ).sort((a, b) => a - b);
    for (const delay of samples) {
      expect(delay).toBeGreaterThanOrEqual(Math.floor(rangeMax * 0.4));
      expect(delay).toBeLessThanOrEqual(Math.ceil(rangeMax * 0.6));
    }
    const median = (samples[249]! + samples[250]!) / 2;
    expect(median).toBeGreaterThanOrEqual(rangeMax * 0.45);
    expect(median).toBeLessThanOrEqual(rangeMax * 0.55);
  });

  it("gives up only on its own turn at 7 x 3+, only when the draw says so", () => {
    let surrenderMatch: string | null = null;
    let keepMatch: string | null = null;
    for (
      let index = 0;
      index < 100 && (surrenderMatch === null || keepMatch === null);
      index += 1
    ) {
      const matchId = `surrender-${index}`;
      if (personaSurrenders(persona, matchId)) surrenderMatch = matchId;
      else keepMatch = matchId;
    }
    expect(surrenderMatch).toBeTruthy();
    expect(keepMatch).toBeTruthy();

    const view = (points: { p1: number; p2: number }, turnPlayer: "p1" | "p2" = "p1") =>
      ({
        status: { kind: "playing" },
        victoryScore: 8,
        turn: { turnPlayer },
        players: {
          p1: { points: points.p1 },
          p2: { points: points.p2 },
        },
      }) as unknown as Parameters<typeof shouldPersonaConcede>[0];

    // 7 x 3: own turn, opponent one point away, 4+ ahead; only the draw decides.
    expect(shouldPersonaConcede(view({ p1: 3, p2: 7 }), "p1", persona, surrenderMatch!)).toBe(true);
    expect(shouldPersonaConcede(view({ p1: 3, p2: 7 }), "p1", persona, keepMatch!)).toBe(false);
    // 6 x 3 keeps playing even when the draw would say surrender.
    expect(shouldPersonaConcede(view({ p1: 3, p2: 6 }), "p1", persona, surrenderMatch!)).toBe(
      false,
    );
    // 7 x 4 has only 3 points of lead: keeps playing.
    expect(shouldPersonaConcede(view({ p1: 4, p2: 7 }), "p1", persona, surrenderMatch!)).toBe(
      false,
    );
    // Not on the opponent's turn.
    expect(shouldPersonaConcede(view({ p1: 3, p2: 7 }, "p2"), "p1", persona, surrenderMatch!)).toBe(
      false,
    );
  });

  it("can accept or decline a rematch deterministically", () => {
    expect(personaAcceptsRematch(persona, "match-1", 0)).toBe(true);
    expect(personaAcceptsRematch(persona, "match-1", 1)).toBe(false);
    const first = personaAcceptsRematch(persona, "match-1");
    expect(personaAcceptsRematch(persona, "match-1")).toBe(first);
  });
});
