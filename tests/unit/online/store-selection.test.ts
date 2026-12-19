import { describe, expect, it } from "vitest";
import { MemoryOnlineStore, type OnlineStore } from "@/lib/sim/online";
import { selectOnlineStore } from "@/server/online/postgres-store";

function harness() {
  const urls: string[] = [];
  const memory = new MemoryOnlineStore();
  const postgres = new MemoryOnlineStore();
  const options = {
    createMemory: (): OnlineStore => memory,
    createPostgres: (url: string): OnlineStore => {
      urls.push(url);
      return postgres;
    },
  };
  return { urls, memory, postgres, options };
}

describe("selectOnlineStore", () => {
  it("picks Postgres when DATABASE_URL is set", () => {
    const { urls, postgres, options } = harness();
    const chosen = selectOnlineStore({ DATABASE_URL: "postgresql://local/db" }, options);
    expect(chosen.kind).toBe("postgres");
    expect(chosen.store).toBe(postgres);
    expect(urls).toEqual(["postgresql://local/db"]);
    expect(chosen.reason).toContain("DATABASE_URL");
  });

  it("uses the in-memory store without DATABASE_URL and logs the fallback", () => {
    const { urls, memory, options } = harness();
    const chosen = selectOnlineStore({}, options);
    expect(chosen.kind).toBe("memory");
    expect(chosen.store).toBe(memory);
    expect(urls).toEqual([]);
    expect(chosen.reason).toContain("DATABASE_URL");
  });

  it("honors ONLINE_STORE=memory even when DATABASE_URL exists", () => {
    const { urls, memory, options } = harness();
    const chosen = selectOnlineStore(
      { DATABASE_URL: "postgresql://local/db", ONLINE_STORE: "memory" },
      options,
    );
    expect(chosen.kind).toBe("memory");
    expect(chosen.store).toBe(memory);
    expect(urls).toEqual([]);
    expect(chosen.reason).toContain("ONLINE_STORE=memory");
  });

  it("falls back to memory with an explicit reason when postgres is requested without URL", () => {
    const { memory, options } = harness();
    const chosen = selectOnlineStore({ ONLINE_STORE: "postgres" }, options);
    expect(chosen.kind).toBe("memory");
    expect(chosen.store).toBe(memory);
    expect(chosen.reason).toContain("DATABASE_URL");
  });

  it("falls back to memory for an unknown store kind", () => {
    const { memory, options } = harness();
    const chosen = selectOnlineStore(
      { DATABASE_URL: "postgresql://local/db", ONLINE_STORE: "bogus" },
      options,
    );
    expect(chosen.kind).toBe("memory");
    expect(chosen.store).toBe(memory);
    expect(chosen.reason).toContain("bogus");
  });
});
