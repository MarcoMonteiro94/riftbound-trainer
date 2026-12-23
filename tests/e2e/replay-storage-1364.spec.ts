import { expect, test, type Page } from "@playwright/test";
import { clickHeaderButton } from "./helpers";

// #1364: a finished match against the bot is kept in IndexedDB as a replay, in
// the real build. No screen shows it yet (#1366), so the test reads the store.

interface StoredReplay {
  readonly players: { readonly p1: string; readonly p2: string };
  readonly intents: readonly { readonly type: string }[];
  readonly finalHash: string;
  readonly checkpoints: readonly unknown[];
}

function storedReplays(page: Page): Promise<StoredReplay[]> {
  return page.evaluate(
    () =>
      new Promise<StoredReplay[]>((resolve, reject) => {
        const open = indexedDB.open("riftbound-offline");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const store = open.result.transaction("history").objectStore("history");
          const all = store.getAll(IDBKeyRange.bound("trainingReplay.", "trainingReplay.\uffff"));
          all.onsuccess = () => resolve(all.result as StoredReplay[]);
          all.onerror = () => reject(all.error);
        };
      }),
  );
}

test("a finished bot match keeps its replay in the browser", async ({ page }) => {
  await page.goto("/practice?seed=3&vs=bot&setup=auto");
  await page.getByRole("button", { name: "Keep hand" }).click();
  const start = page.getByRole("button", { name: "Start game" });
  const turn = page.locator("header").getByText(/^Turn \d/);
  await expect(start.or(turn)).toBeVisible();
  if (await start.isVisible()) await start.click();
  await expect(turn).toBeVisible();
  await clickHeaderButton(page, "Concede");
  await page.getByRole("button", { name: "Concede game" }).click();

  await expect.poll(async () => (await storedReplays(page)).length).toBe(1);
  const [replay] = await storedReplays(page);
  expect(replay!.players).toEqual({ p1: "You", p2: "Bot" });
  expect(replay!.intents.at(-1)?.type).toBe("concede");
  expect(replay!.finalHash).toMatch(/^[0-9a-f]{16}$/);
  expect(replay!.checkpoints.length).toBeGreaterThan(0);
});
