import { expect, test, type Page } from "@playwright/test";
import { click, newPlayContext, playRun, VIEWPORTS } from "../../../scripts/play/property-run";

/** Página de prática mínima para exercitar o harness (o botão End Turn roda `onEndTurn`). */
async function serveFakePractice(page: Page, onEndTurn: string): Promise<void> {
  await page.route("**/practice**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html>
<html>
  <head>
    <style>
      html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; }
      [data-testid="match-table"] { position: relative; width: 100%; height: 100%; }
      button { position: absolute; width: 100px; height: 40px; }
    </style>
  </head>
  <body>
    <div data-testid="match-table" data-seat="p1" data-seq="0" data-status="playing">
      <button style="left:10px;top:10px" aria-label="Keep hand">Keep hand</button>
      <button id="start" style="left:10px;top:60px;display:none" aria-label="Start game">Start game</button>
    </div>
    <script>
      document.querySelector('[aria-label="Keep hand"]').addEventListener("click", function () {
        document.getElementById("start").style.display = "block";
      });
      document.getElementById("start").addEventListener("click", function () {
        document.getElementById("start").remove();
        const turn = document.createElement("header");
        turn.innerHTML = "<span>Turn 1</span>";
        const end = document.createElement("button");
        end.style.cssText = "left:10px;top:120px";
        end.setAttribute("aria-label", "End Turn");
        end.textContent = "End Turn";
        end.addEventListener("click", function () {
          ${onEndTurn}
        });
        document.querySelector('[data-testid="match-table"]').append(turn, end);
      });
    </script>
  </body>
</html>`,
    }),
  );
}

test.describe("property harness timeouts (#1292)", () => {
  test("click returns in a few seconds on a covered button that disappears", async ({ page }) => {
    await page.setContent(`
      <button id="target" style="position:absolute;left:100px;top:100px;width:120px;height:40px">Target</button>
      <div data-testid="cover" style="position:absolute;left:0;top:0;width:400px;height:300px"></div>
    `);
    await page.evaluate(() => {
      window.setTimeout(() => document.getElementById("target")?.remove(), 150);
    });
    const started = Date.now();
    const result = await click(page, "Target");
    expect(result).toBeNull();
    expect(Date.now() - started).toBeLessThan(6_000);
  });

  test("click uses a reachable point when the centre is covered", async ({ page }) => {
    await page.setContent(`
      <button id="target" style="position:absolute;left:100px;top:100px;width:200px;height:100px;z-index:1"
        onclick="this.dataset.clicked = 'yes'">Target</button>
      <button style="position:absolute;left:130px;top:100px;width:170px;height:100px;z-index:2">Cover</button>
    `);
    const started = Date.now();
    const result = await click(page, "Target");
    expect(result).toBeNull();
    expect(Date.now() - started).toBeLessThan(3_000);
    await expect(page.locator("#target")).toHaveAttribute("data-clicked", "yes");
  });

  test("click uses a reachable same-name button when the first duplicate is covered (#1482)", async ({
    page,
  }) => {
    await page.setContent(`
      <button id="base" style="position:absolute;left:100px;top:100px;width:44px;height:44px;z-index:1"
        aria-label="Select Hand Hammer, gear, cost 2, ready, Equip, playable"
        onclick="this.dataset.clicked='yes'">Base</button>
      <button id="hand" style="position:absolute;left:200px;top:300px;width:49px;height:69px;z-index:2"
        aria-label="Select Hand Hammer, gear, cost 2, ready, Equip, playable"
        onclick="this.dataset.clicked='yes'">Hand</button>
      <div style="position:absolute;left:80px;top:80px;width:500px;height:160px;z-index:5"></div>
    `);
    const started = Date.now();
    const result = await click(page, "Select Hand Hammer, gear, cost 2, ready, Equip, playable");
    expect(result).toBeNull();
    expect(Date.now() - started).toBeLessThan(3_000);
    await expect(page.locator("#hand")).toHaveAttribute("data-clicked", "yes");
    await expect(page.locator("#base")).not.toHaveAttribute("data-clicked", "yes");
  });

  test("click stays click-blocked when every same-name duplicate is covered (#1482)", async ({
    page,
  }) => {
    await page.setContent(`
      <button style="position:absolute;left:100px;top:100px;width:44px;height:44px;z-index:1">Target</button>
      <button style="position:absolute;left:200px;top:100px;width:44px;height:44px;z-index:1">Target</button>
      <div style="position:absolute;left:80px;top:80px;width:500px;height:160px;z-index:5"></div>
    `);
    const started = Date.now();
    const result = await click(page, "Target");
    expect(result).not.toBeNull();
    expect(Date.now() - started).toBeLessThan(6_000);
  });

  // #1525: pagando com runas, a fileira se espalha sobre a Base de propósito (#640/#1336);
  // o Cancel da própria jogada devolve a Base, então o robô não conta como defeito.
  const underRunes = (spread: string) => `
    <button style="position:absolute;left:100px;top:100px;width:44px;height:44px"
      aria-label="Select Brutalizer, gear, cost 2, ready, Equip, playable">Base gear</button>
    <section ${spread} style="position:absolute;left:80px;top:80px;width:400px;height:120px;z-index:10">
      <button style="width:400px;height:120px">Recycle Order Rune</button>
    </section>`;

  test("click accepts a Base card under the spread rune row (#1525)", async ({ page }) => {
    await page.setContent(underRunes("data-spread"));
    const name = "Select Brutalizer, gear, cost 2, ready, Equip, playable";
    expect(await click(page, name)).toBeNull();
  });

  test("click stays click-blocked when the cover is not a spread rune row (#1525)", async ({
    page,
  }) => {
    await page.setContent(underRunes(""));
    const name = "Select Brutalizer, gear, cost 2, ready, Equip, playable";
    expect(await click(page, name)).not.toBeNull();
  });

  test("click stays click-blocked when no grid point reaches the button", async ({ page }) => {
    await page.setContent(`
      <button style="position:absolute;left:100px;top:100px;width:200px;height:100px;z-index:1">Target</button>
      <button style="position:absolute;left:100px;top:100px;width:200px;height:100px;z-index:2">Cover</button>
    `);
    const started = Date.now();
    const result = await click(page, "Target");
    expect(result).not.toBeNull();
    expect(Date.now() - started).toBeLessThan(6_000);
  });

  test("locator waits fall back to the context default timeout", async ({ browser }) => {
    const context = await newPlayContext(browser, VIEWPORTS[0]!);
    try {
      const page = await context.newPage();
      await page.setContent(`<button>Target</button>`);
      await page.evaluate(() => document.querySelector("button")?.remove());
      const started = Date.now();
      await expect(
        page.getByRole("button", { name: "Target" }).getAttribute("data-seq"),
      ).rejects.toThrow();
      expect(Date.now() - started).toBeLessThan(8_000);
    } finally {
      await context.close().catch(() => {});
    }
  });

  test("playRun reports a missing match-table as a crash violation with screen and console (#1444)", async ({
    page,
  }) => {
    await serveFakePractice(
      page,
      `console.error("boom: table crashed");
          document.querySelector('[data-testid="match-table"]').remove();
          const screen = document.createElement("main");
          screen.setAttribute("data-testid", "error-boundary");
          screen.textContent = "Error Something went wrong Try again";
          document.body.appendChild(screen);`,
    );
    const result = await playRun(
      page,
      {
        deck: "azir",
        seed: 1,
        viewport: VIEWPORTS[0]!,
        mode: "greedy",
        steps: 1,
        playSeed: 1,
      },
      ["End Turn"],
      { screenshot: true },
    );
    expect(result.violation?.kind).toBe("crash");
    expect(result.violation?.detail).toContain("Something went wrong");
    expect(result.violation?.detail).toContain("console: boom: table crashed");
    expect(result.actions).toEqual(["End Turn"]);
    expect(result.step).toBe(1);
    expect(result.finished).toBe(false);
    expect(result.screenshot?.subarray(0, 4).toString("hex")).toBe("89504e47");
  });

  test("playRun rejects instead of reporting a crash when the page closes (#1444)", async ({
    page,
  }) => {
    await serveFakePractice(page, `window.confirm("close the page");`);
    page.on("dialog", () => {
      void page.close().catch(() => {});
    });
    await expect(
      playRun(
        page,
        {
          deck: "azir",
          seed: 1,
          viewport: VIEWPORTS[0]!,
          mode: "greedy",
          steps: 1,
          playSeed: 1,
        },
        ["End Turn"],
      ),
    ).rejects.toThrow();
  });
});
