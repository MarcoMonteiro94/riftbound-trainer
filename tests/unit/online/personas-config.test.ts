import { describe, expect, it } from "vitest";
import {
  DEFAULT_ONLINE_CONFIG,
  loadOnlineConfig,
  serverPersonaPlayer,
} from "@/server/online/config";
import { heuristicPersonaPlayer, plannerPersonaPlayer } from "@/server/online/personas";

describe("#1315 persona config", () => {
  it("is off by default and keeps production unchanged", () => {
    expect(DEFAULT_ONLINE_CONFIG.personasEnabled).toBe(false);
    const config = loadOnlineConfig({});
    expect(config.personasEnabled).toBe(false);
    expect(config.personaMaxMatches).toBe(3);
    expect(config.personaTables).toBe(2);
    expect(config.personaRanked).toBe(false);
    expect(config.personaWaitMinMs).toBe(20_000);
    expect(config.personaWaitMaxMs).toBe(30_000);
    expect(config.personaTurnTimeScale).toBe(1);
    expect(config.personaTableTimeScale).toBe(1);
    expect(config.personaRematchRefuseRate).toBeNull();
  });

  it("reads the documented env knobs and falls back on malformed values", () => {
    const config = loadOnlineConfig({
      ONLINE_PERSONAS: "1",
      ONLINE_PERSONA_MAX_MATCHES: "5",
      ONLINE_PERSONA_TABLES: "4",
      ONLINE_PERSONA_RANKED: "1",
      ONLINE_PERSONA_WAIT_MIN_MS: "500",
      ONLINE_PERSONA_WAIT_MAX_MS: "1500",
      ONLINE_PERSONA_TURN_TIME_SCALE: "0.05",
      ONLINE_PERSONA_TABLE_TIME_SCALE: "3",
      ONLINE_PERSONA_REMATCH_REFUSE_RATE: "0",
    });
    expect(config.personasEnabled).toBe(true);
    expect(config.personaMaxMatches).toBe(5);
    expect(config.personaTables).toBe(4);
    expect(config.personaRanked).toBe(true);
    expect(config.personaWaitMinMs).toBe(500);
    expect(config.personaWaitMaxMs).toBe(1_500);
    expect(config.personaTurnTimeScale).toBe(0.05);
    expect(config.personaTableTimeScale).toBe(3);
    expect(config.personaRematchRefuseRate).toBe(0);

    const bad = loadOnlineConfig({
      ONLINE_PERSONAS: "0",
      ONLINE_PERSONA_TABLES: "-1",
      ONLINE_PERSONA_WAIT_MIN_MS: "5000",
      ONLINE_PERSONA_WAIT_MAX_MS: "1000",
      ONLINE_PERSONA_TURN_TIME_SCALE: "-2",
      ONLINE_PERSONA_REMATCH_REFUSE_RATE: "2",
    });
    expect(bad.personasEnabled).toBe(false);
    expect(bad.personaTables).toBe(2);
    expect(bad.personaRanked).toBe(false);
    expect(bad.personaWaitMinMs).toBe(20_000);
    expect(bad.personaWaitMaxMs).toBe(30_000);
    expect(bad.personaTurnTimeScale).toBe(1);
    expect(bad.personaRematchRefuseRate).toBeNull();
  });
});

describe("#1356 planner switch", () => {
  it("plays the heuristic unless ONLINE_PERSONA_PLANNER asks for the planner", () => {
    for (const env of [{}, { ONLINE_PERSONA_PLANNER: "0" }]) {
      expect(serverPersonaPlayer(loadOnlineConfig(env))).toBe(heuristicPersonaPlayer);
    }
    const on = loadOnlineConfig({ ONLINE_PERSONA_PLANNER: "1" });
    expect(serverPersonaPlayer(on).name).toBe(`planner-vs-people:${plannerPersonaPlayer.name}`);
  });
});

describe("#1356 pausa das mesas", () => {
  it("is on unless ONLINE_PERSONA_PAUSE_TABLES=0", () => {
    expect(loadOnlineConfig({}).personaPauseTables).toBe(true);
    for (const value of ["", "1"]) {
      expect(loadOnlineConfig({ ONLINE_PERSONA_PAUSE_TABLES: value }).personaPauseTables).toBe(
        true,
      );
    }
    expect(loadOnlineConfig({ ONLINE_PERSONA_PAUSE_TABLES: "0" }).personaPauseTables).toBe(false);
  });
});
