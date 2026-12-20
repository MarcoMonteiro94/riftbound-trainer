/**
 * E2E #1042: o servidor WebSocket online rejeita conexões guest — criar sala,
 * entrar, fila, espectador e token adulterado recebem `unauthorized` e a
 * conexão é fechada (4003). Nenhum frame de sala/estado é enviado.
 */
import { expect, test } from "@playwright/test";
import { startOnlineFixture, type OnlineFixture } from "./fixture";

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture();
});

test.afterAll(async () => {
  await fixture.stop();
});

test("guest hello, queue and spectate are rejected and the socket closes", async ({ page }) => {
  await page.goto("/");
  const outcomes = await page.evaluate(
    async ({ wsUrl }) => {
      const attempt = (message: unknown) =>
        new Promise<{ code: string | null; closeCode: number | null; messages: string[] }>(
          (resolve) => {
            const ws = new WebSocket(wsUrl);
            const messages: string[] = [];
            let closeCode: number | null = null;
            ws.onopen = () => ws.send(JSON.stringify(message));
            ws.onmessage = (event) => messages.push(String(event.data));
            ws.onclose = (event) => {
              closeCode = event.code;
              resolve({ code: null, closeCode, messages });
            };
            ws.onerror = () => {
              // The close handler reports the rejection.
            };
            setTimeout(() => {
              try {
                ws.close();
              } catch {
                // already closed
              }
            }, 3_000);
          },
        );
      return {
        create: await attempt({ type: "hello", v: 1, action: "create", name: "Guest" }),
        join: await attempt({ type: "hello", v: 1, action: "join", roomCode: "ABCD" }),
        spectate: await attempt({ type: "hello", v: 1, action: "spectate", roomCode: "ABCD" }),
        queue: await attempt({ type: "queue", v: 1, action: "join", name: "Guest" }),
        forged: await attempt({
          type: "hello",
          v: 1,
          action: "create",
          name: "Forged",
          authToken: "not-a-valid-token",
        }),
      };
    },
    { wsUrl: fixture.wsUrl },
  );

  for (const [name, outcome] of Object.entries(outcomes)) {
    expect(outcome.closeCode, `${name} closed`).toBe(4003);
    expect(outcome.messages.length, `${name} messages`).toBeGreaterThan(0);
    const first = JSON.parse(outcome.messages[0]!) as {
      type: string;
      code?: string;
      message?: string;
    };
    expect(first, `${name} error`).toMatchObject({ type: "error", code: "unauthorized" });
    expect(outcome.messages.join("\n")).not.toContain("welcome");
    if (name === "forged") {
      expect(outcome.messages.join("\n")).not.toContain("not-a-valid-token");
    }
  }
});
