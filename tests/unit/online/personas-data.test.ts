import { describe, expect, it } from "vitest";
import { TOURNAMENT_DECKS } from "@/lib/sim/cards";
import { CARDBACK_IDS } from "@/lib/cosmetics";
import {
  PERSONAS,
  personasByDeck,
  DEFAULT_PERSONA_SETTINGS,
  isPersonaActiveAt,
  pickPersona,
  personaTurnDelayMs,
  shouldPersonaConcede,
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

describe("#1315 persona catalog", () => {
  it("has 24 personas, 3 for each of the 8 tournament decks", () => {
    expect(PERSONAS).toHaveLength(24);
    expect(TOURNAMENT_DECKS).toHaveLength(8);
    const ids = new Set(PERSONAS.map((persona) => persona.id));
    const nicks = new Set(PERSONAS.map((persona) => persona.nick));
    expect(ids.size).toBe(24);
    expect(nicks.size).toBe(24);
    for (const deck of TOURNAMENT_DECKS) {
      const group = personasByDeck(deck.id);
      expect(group, `deck ${deck.id}`).toHaveLength(3);
    }
  });

  it("keeps invented nicks that match no real player handle or deck id", () => {
    const forbidden = new Set([
      ...REAL_PLAYER_HANDLES.map((name) => name.toLowerCase()),
      ...TOURNAMENT_DECKS.map((deck) => deck.id.toLowerCase()),
    ]);
    for (const persona of PERSONAS) {
      const nick = persona.nick.toLowerCase();
      expect(nick.length).toBeGreaterThanOrEqual(3);
      expect(nick.length).toBeLessThanOrEqual(24);
      for (const real of forbidden) {
        expect(nick, `${persona.nick} vs ${real}`).not.toBe(real);
        expect(nick, `${persona.nick} contains ${real}`).not.toContain(real);
      }
    }
  });

  it("registers card back, style weights, skill and a valid turn time range", () => {
    for (const persona of PERSONAS) {
      expect(CARDBACK_IDS, `${persona.id} card back`).toContain(persona.cardBack);
      expect(Number.isInteger(persona.skill), `${persona.id} skill`).toBe(true);
      expect(persona.skill).toBeGreaterThanOrEqual(0);
      expect(persona.skill).toBeLessThanOrEqual(100);
      expect(persona.turnTimeMs.minMs).toBeGreaterThanOrEqual(250);
      expect(persona.turnTimeMs.maxMs).toBeGreaterThanOrEqual(persona.turnTimeMs.minMs);
      expect(persona.rematchRefuseRate).toBeGreaterThanOrEqual(0);
      expect(persona.rematchRefuseRate).toBeLessThanOrEqual(1);
      for (const [key, value] of Object.entries(persona.style)) {
        expect(Number.isFinite(value), `${persona.id}.${key}`).toBe(true);
        expect(value, `${persona.id}.${key}`).toBeGreaterThan(0);
      }
      expect(persona.activeHours.startHour).toBeGreaterThanOrEqual(0);
      expect(persona.activeHours.endHour).toBeLessThanOrEqual(24);
      expect(persona.activeHours.startHour).toBeLessThan(persona.activeHours.endHour);
    }
  });

  it("has an active persona at every UTC hour and never repeats the last one", () => {
    for (let hour = 0; hour < 24; hour += 1) {
      const now = Date.UTC(2026, 11, 22, hour, 0, 0);
      const active = PERSONAS.filter((persona) => isPersonaActiveAt(persona, now));
      expect(active.length, `hour ${hour}`).toBeGreaterThanOrEqual(8);
      const last = active[0]!.id;
      const picked = pickPersona({ personas: PERSONAS, now, lastPersonaId: last, random: () => 0 });
      expect(picked).not.toBeNull();
      expect(picked!.id, `hour ${hour} repeated last`).not.toBe(last);
    }
  });

  it("defaults to off with the 20-30 s wait range", () => {
    expect(DEFAULT_PERSONA_SETTINGS.enabled).toBe(false);
    expect(DEFAULT_PERSONA_SETTINGS.waitMinMs).toBe(20_000);
    expect(DEFAULT_PERSONA_SETTINGS.waitMaxMs).toBe(30_000);
    expect(DEFAULT_PERSONA_SETTINGS.maxConcurrentMatches).toBeGreaterThanOrEqual(3);
  });
});

describe("#1315 persona behavior", () => {
  const persona = findPersona("kuroz7")!;

  it("paces forced moves fast and multi-option decisions slower, clamped by the clock", () => {
    const forced = personaTurnDelayMs({
      persona,
      optionCount: 1,
      actionTimeoutMs: 120_000,
    });
    const few = personaTurnDelayMs({ persona, optionCount: 2, actionTimeoutMs: 120_000 });
    const many = personaTurnDelayMs({ persona, optionCount: 8, actionTimeoutMs: 120_000 });
    expect(forced).toBe(persona.turnTimeMs.minMs);
    expect(few).toBeGreaterThanOrEqual(forced);
    expect(many).toBeGreaterThan(few);
    expect(many).toBeLessThanOrEqual(persona.turnTimeMs.maxMs);
    const clamped = personaTurnDelayMs({
      persona,
      optionCount: 99,
      actionTimeoutMs: 500,
    });
    expect(clamped).toBeLessThanOrEqual(500);
    expect(clamped).toBeLessThan(500);
  });

  it("gives up only on a clearly lost projected game", () => {
    const base = {
      status: { kind: "playing" },
      victoryScore: 8,
      players: { p1: { points: 2 }, p2: { points: 7 } },
    } as unknown as Parameters<typeof shouldPersonaConcede>[0];
    expect(shouldPersonaConcede(base, "p1")).toBe(true);
    expect(shouldPersonaConcede(base, "p2")).toBe(false);
    const close = {
      ...base,
      players: { p1: { points: 5 }, p2: { points: 7 } },
    } as unknown as Parameters<typeof shouldPersonaConcede>[0];
    expect(shouldPersonaConcede(close, "p1")).toBe(false);
  });

  it("can accept or decline a rematch deterministically", () => {
    expect(personaAcceptsRematch(persona, "match-1", 0)).toBe(true);
    expect(personaAcceptsRematch(persona, "match-1", 1)).toBe(false);
    const first = personaAcceptsRematch(persona, "match-1");
    expect(personaAcceptsRematch(persona, "match-1")).toBe(first);
  });
});
