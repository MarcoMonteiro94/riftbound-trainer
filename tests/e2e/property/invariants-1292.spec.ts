import { expect, test } from "@playwright/test";
import { checkInvariants, collectViolations } from "../../../scripts/play/invariants";
import { RAW_TEXT, matchKnown } from "../../../scripts/play/property";
import { KNOWN } from "./known";

const html = (body: string, style = "") => `<!doctype html>
<html>
  <head>
    <style>
      html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; }
      [data-testid="match-table"] { position: relative; width: 100%; height: 100%; }
      button { position: absolute; width: 80px; height: 40px; }
      ${style}
    </style>
  </head>
  <body>${body}</body>
</html>`;

async function violations(page: import("@playwright/test").Page) {
  return page.evaluate(collectViolations, { rawText: RAW_TEXT.source });
}

test.describe("property invariants classification (#1292)", () => {
  test("game result modal may cover log controls", async ({ page }) => {
    await page.setContent(
      html(`
        <div data-testid="match-table" data-seat="p1" data-status="finished">
          <aside><button style="left:10px;top:10px" aria-label="Show earlier turns">Show earlier turns</button></aside>
          <section role="dialog" aria-modal="true" style="position:fixed;inset:0;z-index:10;background:#000">
            <button style="left:400px;top:300px">New game</button>
          </section>
        </div>
      `),
    );
    expect(await violations(page)).toEqual([]);
  });

  test("a decision waiting for the bot does not need a visible player panel", async ({ page }) => {
    await page.setContent(
      html(`
        <div data-testid="match-table" data-seat="p1" data-decision="pending">
          <section aria-label="Decision" data-testid="decision" style="display:none">
            <p role="status" data-testid="decision-waiting">Waiting for Bot to decide.</p>
          </section>
        </div>
      `),
    );
    expect(await violations(page)).toEqual([]);
  });

  test("open decision dialog may cover the bot Trash pile", async ({ page }) => {
    await page.setContent(
      html(`
        <div data-testid="match-table" data-seat="p1" data-decision="pending">
          <button style="left:100px;top:100px" aria-label="Bot: Trash, 1 card. Show the cards">Bot trash</button>
          <section role="dialog" aria-modal="true" data-testid="decision"
            style="position:fixed;left:300px;top:40px;width:500px;height:300px;z-index:10;background:#111">
            <span>Chaos Rune 0 of 1</span>
            <button style="left:500px;top:250px">Confirm</button>
          </section>
        </div>
      `),
    );
    expect(await violations(page)).toEqual([]);
  });

  test("a Choose target covered by the open Decision is a violation", async ({ page }) => {
    await page.setContent(
      html(`
        <div data-testid="match-table" data-seat="p1" data-decision="pending">
          <button style="left:100px;top:200px" aria-label="Choose Chaos Rune, exhausted">Chaos Rune</button>
          <section role="dialog" aria-modal="true" data-testid="decision"
            style="position:fixed;left:80px;top:180px;width:500px;height:200px;z-index:10;background:#111">
            <span>Chaos Rune 0 of 1</span>
            <button style="left:300px;top:150px">Confirm</button>
          </section>
        </div>
      `),
    );
    const found = await violations(page);
    expect(found).toHaveLength(1);
    expect(found[0]!.kind).toBe("covered");
    expect(found[0]!.detail).toContain("button[Choose Chaos Rune, exhausted]");
  });

  test("a Choose target under the list the player opened (#1309) is allowed while Hide list is one tap away", async ({
    page,
  }) => {
    await page.setContent(
      html(`
        <div data-testid="match-table" data-seat="p1" data-decision="pending">
          <button style="left:100px;top:200px" aria-label="Choose Chaos Rune, exhausted">Chaos Rune</button>
          <section role="dialog" aria-modal="true" data-testid="decision"
            style="position:fixed;left:80px;top:180px;width:500px;height:200px;z-index:10;background:#111">
            <form data-on-table style="position:absolute;left:10px;top:10px">
              <ul><li>Chaos Rune</li></ul>
            </form>
            <button style="left:20px;top:150px">Hide list</button>
            <button style="left:300px;top:150px">Confirm</button>
          </section>
        </div>
      `),
    );
    expect(await violations(page)).toEqual([]);
  });

  test("a Choose target under the decision is still a violation without the opened list (#1309)", async ({
    page,
  }) => {
    await page.setContent(
      html(`
        <div data-testid="match-table" data-seat="p1" data-decision="pending">
          <button style="left:100px;top:200px" aria-label="Choose Chaos Rune, exhausted">Chaos Rune</button>
          <section role="dialog" aria-modal="true" data-testid="decision"
            style="position:fixed;left:80px;top:180px;width:500px;height:200px;z-index:10;background:#111">
            <form data-on-table style="position:absolute;left:10px;top:10px">
              <ul data-folded="true"><li>Chaos Rune</li></ul>
            </form>
            <button style="left:300px;top:150px">Confirm</button>
          </section>
        </div>
      `),
    );
    const found = await violations(page);
    expect(found).toHaveLength(1);
    expect(found[0]!.detail).toContain("button[Choose Chaos Rune, exhausted]");
  });

  test("Undo covered by the open Decision is a violation", async ({ page }) => {
    await page.setContent(
      html(`
        <div data-testid="match-table" data-seat="p1" data-decision="pending">
          <button style="left:100px;top:200px" aria-label="Undo">Undo</button>
          <section role="dialog" aria-modal="true" data-testid="decision"
            style="position:fixed;left:80px;top:180px;width:500px;height:200px;z-index:10;background:#111">
            <button style="left:300px;top:150px">Confirm</button>
          </section>
        </div>
      `),
    );
    const found = await violations(page);
    expect(found).toHaveLength(1);
    expect(found[0]!.kind).toBe("covered");
    expect(found[0]!.detail).toContain("button[Undo]");
  });

  test("a move-targeting action popover may cover a board View button", async ({ page }) => {
    await page.setContent(
      html(`
        <div data-testid="match-table" data-seat="p1">
          <button style="left:300px;top:400px" aria-label="View Brutalizer, gear, cost 2, ready, Equip, attached">View</button>
          <button style="left:600px;top:100px;z-index:2" aria-label="Move here: Aspirant's Climb">Move here</button>
          <div data-testid="play-action" style="position:absolute;left:280px;top:330px;z-index:5">
            <span style="display:block;width:160px;height:120px;background:#222">Tap where to move</span>
          </div>
        </div>
      `),
    );
    expect(await violations(page)).toEqual([]);
  });

  test("rune choice spread may cover Base cards", async ({ page }) => {
    await page.setContent(
      html(`
        <div data-testid="match-table" data-seat="p1">
          <button style="left:100px;top:500px" aria-label="View Annie - Fiery, unit, cost 5, 4 Might, exhausted">View</button>
          <section data-spread="true" style="position:absolute;left:80px;top:480px;z-index:5">
            <ul><li data-rune-id="r1"><img style="display:block;width:140px;height:120px" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt=""></li></ul>
          </section>
        </div>
      `),
    );
    expect(await violations(page)).toEqual([]);
  });

  test("a unit View button under a sibling card in the battlefield fan is accepted", async ({
    page,
  }) => {
    await page.setContent(
      html(`
        <div data-testid="match-table" data-seat="p1">
          <section aria-label="Battlefield Aspirant's Climb" data-area="battlefield">
            <ul style="position:absolute;left:100px;top:100px;width:100px;height:100px;margin:0;padding:0;list-style:none"
              aria-label="Bot's units at Aspirant's Climb">
              <li>
                <button style="left:100px;top:100px;width:44px;height:57px"
                  aria-label="View Faithful Manufactor, unit, cost 3, 2 Might, ready">Faithful</button>
              </li>
              <li>
                <button style="left:106px;top:100px;width:44px;height:57px;z-index:2"
                  aria-label="View Recruit, unit, cost 0, 1 Might, ready">
                  <span data-card-id="c2" data-card-type="unit"
                    style="display:block;width:44px;height:57px;background:#234">
                    <img style="display:block;width:44px;height:57px" alt=""
                      src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">
                  </span>
                </button>
              </li>
            </ul>
          </section>
        </div>
      `),
    );
    expect(await violations(page)).toEqual([]);
  });

  test("a hide-target destination may cover a battlefield Preview button", async ({ page }) => {
    await page.setContent(
      html(`
        <div data-testid="match-table" data-seat="p1">
          <button style="left:300px;top:400px" aria-label="Preview Aspirant's Climb">Preview</button>
          <button style="left:280px;top:330px;width:160px;height:120px;z-index:5"
            aria-label="Hide here: Aspirant's Climb">Hide here</button>
        </div>
      `),
    );
    expect(await violations(page)).toEqual([]);
  });

  test("a generic button covering a battlefield Preview is still a violation", async ({ page }) => {
    await page.setContent(
      html(`
        <div data-testid="match-table" data-seat="p1">
          <button style="left:300px;top:400px" aria-label="Preview Aspirant's Climb">Preview</button>
          <button style="left:280px;top:330px;width:160px;height:120px;z-index:5"
            aria-label="Other action">Other</button>
        </div>
      `),
    );
    const found = await violations(page);
    expect(found).toHaveLength(1);
    expect(found[0]!.detail).toContain("button[Preview Aspirant's Climb]");
  });

  test("an svg icon inside a play-action button reports that button as the coverer (#1308)", async ({
    page,
  }) => {
    await page.setContent(
      html(`
        <div data-testid="match-table" data-seat="p1">
          <input style="position:absolute;left:88px;top:808px;width:16px;height:16px">
          <div data-testid="play-action" style="position:absolute;left:26px;top:788px;width:164px;height:44px">
            <button style="left:0;top:0;width:164px;height:44px" aria-label="Choose runes">
              <svg style="position:absolute;left:62px;top:20px;width:40px;height:20px">
                <rect width="40" height="20" fill="#222"></rect>
              </svg>
            </button>
          </div>
        </div>
      `),
    );
    const found = await violations(page);
    expect(found).toHaveLength(1);
    expect(found[0]!.detail).toContain(
      "input[?] is covered by play-action > button[Choose runes] (0/49 points reach it, at 88,808)",
    );
    expect(matchKnown(found[0]!, KNOWN)).toBeUndefined();
  });

  test("a bare svg is not masked as the #1308 play-action button", async ({ page }) => {
    await page.setContent(
      html(`
        <div data-testid="match-table" data-seat="p1">
          <input style="position:absolute;left:88px;top:808px;width:16px;height:16px">
          <svg style="position:absolute;left:80px;top:800px;width:40px;height:32px;z-index:5">
            <rect width="40" height="32" fill="#222"></rect>
          </svg>
        </div>
      `),
    );
    const found = await violations(page);
    expect(found).toHaveLength(1);
    expect(found[0]!.detail).toMatch(/^input\[\?\] is covered by (?:svg|rect)\[\?\]/);
    expect(matchKnown(found[0]!, KNOWN)).toBeUndefined();
  });

  test("a View button of a unit with own Equipment labels and a strip showing is accepted", async ({
    page,
  }) => {
    await page.setContent(
      html(`
        <div data-testid="match-table" data-seat="p1">
          <ul style="position:absolute;left:100px;top:100px;width:100px;height:70px;margin:0;padding:0;list-style:none">
            <li data-equipped="true" style="position:absolute;inset:0">
              <button style="position:absolute;left:0;top:0;width:100px;height:70px;padding:0;border:0"
                aria-label="View Daring Poro, unit, cost 2, 4 Might, exhausted, Assault 1, Deathknell, with Sacred Shears, Soul Sword attached">
                <div data-card-id="unit-1" style="width:100px;height:70px"></div>
              </button>
              <span data-attachments="unit-1" style="position:absolute;left:0;top:10px;width:100px;height:60px;z-index:2">
                <span>Sacred Shears</span>
                <span>Soul Sword</span>
              </span>
            </li>
          </ul>
        </div>
      `),
    );
    expect(await violations(page)).toEqual([]);
  });

  async function coveredViewViolations(
    page: import("@playwright/test").Page,
    label: string,
    attachmentsTop: number,
    attachmentsFor = "unit-1",
  ) {
    await page.setContent(
      html(`
        <div data-testid="match-table" data-seat="p1">
          <ul style="position:absolute;left:100px;top:100px;width:100px;height:70px;margin:0;padding:0;list-style:none">
            <li data-equipped="true" style="position:absolute;inset:0">
              <button style="position:absolute;left:0;top:0;width:100px;height:70px;padding:0;border:0"
                aria-label="${label}">
                <div data-card-id="unit-1" style="width:100px;height:70px"></div>
              </button>
              <span data-attachments="${attachmentsFor}" style="position:absolute;left:0;top:${attachmentsTop}px;width:100px;height:${70 - attachmentsTop}px;z-index:2">
                <span>Sacred Shears</span>
                <span>Soul Sword</span>
              </span>
            </li>
          </ul>
        </div>
      `),
    );
    return violations(page);
  }

  test("a fully covered View button, or a non-View control, stays a violation", async ({
    page,
  }) => {
    const view =
      "View Daring Poro, unit, cost 2, 4 Might, exhausted, Assault 1, Deathknell, with Sacred Shears, Soul Sword attached";
    for (const [label, top, owner] of [
      [view, 0, "unit-1"],
      ["Move Daring Poro, unit, cost 2, 4 Might, exhausted", 10, "unit-1"],
      ["Choose Daring Poro, unit, cost 2, 4 Might, exhausted", 10, "unit-1"],
      ["Equip Daring Poro, unit, cost 2, 4 Might, exhausted", 10, "unit-1"],
      ["Abilities of Daring Poro, unit, cost 2, 4 Might, exhausted", 10, "unit-1"],
      [view, 10, "another-unit"],
    ] as const) {
      const found = await coveredViewViolations(page, label, top, owner);
      expect(found, label).toHaveLength(1);
      expect(found[0]!.kind).toBe("covered");
      expect(found[0]!.detail).toContain("is covered by");
    }
  });

  test("a View button covered by the units list itself is still a violation", async ({ page }) => {
    await page.setContent(
      html(`
        <div data-testid="match-table" data-seat="p1">
          <section aria-label="Battlefield Aspirant's Climb" data-area="battlefield">
            <ul style="position:absolute;left:100px;top:100px;width:100px;height:100px;margin:0;padding:0;list-style:none;background:#111"
              aria-label="Bot's units at Aspirant's Climb">
              <li>
                <button style="left:100px;top:100px;width:44px;height:57px;pointer-events:none"
                  aria-label="View Faithful Manufactor, unit, cost 3, 2 Might, ready">Faithful</button>
              </li>
            </ul>
          </section>
        </div>
      `),
    );
    const found = await violations(page);
    expect(found).toHaveLength(1);
    expect(found[0]!.kind).toBe("covered");
    expect(found[0]!.detail).toContain("button[View Faithful Manufactor");
  });

  test("battlefield preview stays allowed under the units of that battlefield", async ({
    page,
  }) => {
    await page.setContent(
      html(`
        <div data-testid="match-table" data-seat="p1">
          <section aria-label="Battlefield Altar to Unity" data-area="battlefield">
            <button style="left:100px;top:100px;width:100px;height:100px" aria-label="Preview Altar to Unity">
              <img style="display:block;width:100px;height:100px" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="">
            </button>
            <ul style="position:absolute;left:100px;top:100px;width:100px;height:100px;margin:0;padding:0;list-style:none;z-index:2"
              aria-label="You's units at Altar to Unity">
              <li><button style="left:0;top:0;width:100px;height:45px">Unit A</button></li>
              <li><button style="left:0;top:55px;width:100px;height:45px">Unit B</button></li>
            </ul>
          </section>
        </div>
      `),
    );
    expect(await violations(page)).toEqual([]);
  });

  test("the unclickable battlefield Abilities button is still a violation and not masked after #1322", async ({
    page,
  }) => {
    await page.setContent(
      html(`
        <div data-testid="match-table" data-seat="p1">
          <section aria-label="Battlefield Aspirant's Climb" data-area="battlefield">
            <ul style="position:absolute;left:100px;top:100px;width:100px;height:100px;margin:0;padding:0;list-style:none;z-index:2"
              aria-label="You's units at Aspirant's Climb">
              <li>
                <button style="left:0;top:0;pointer-events:none"
                  aria-label="Abilities of Azir - Ascendant, unit, cost 6, 6 Might, exhausted">Azir</button>
              </li>
            </ul>
          </section>
        </div>
      `),
    );
    const found = await violations(page);
    expect(found).toHaveLength(1);
    expect(found[0]!.kind).toBe("covered");
    expect(found[0]!.detail).toContain("button[Abilities of Azir - Ascendant");
    expect(matchKnown(found[0]!, KNOWN)).toBeUndefined();
  });

  test("a genuinely covered button is still reported", async ({ page }) => {
    await page.setContent(
      html(`
        <div data-testid="match-table" data-seat="p1">
          <button style="left:100px;top:100px" aria-label="Confirm">Confirm</button>
          <div style="position:absolute;left:90px;top:90px;width:120px;height:60px;z-index:5;background:#222"></div>
        </div>
      `),
    );
    const found = await violations(page);
    expect(found).toHaveLength(1);
    expect(found[0]!.kind).toBe("covered");
    expect(found[0]!.detail).toContain("button[Confirm]");
  });

  test("an N Equipment button covered by an open Move here destination is accepted (#1444)", async ({
    page,
  }) => {
    await page.setContent(
      html(`
        <div data-testid="match-table" data-seat="p1">
          <button style="left:100px;top:100px;width:120px;height:40px" aria-label="5 Equipment">5 Equipment</button>
          <button style="left:100px;top:100px;width:120px;height:40px;z-index:2"
            aria-label="Move here: Abandoned Hall">Move here</button>
        </div>
      `),
    );
    expect(await violations(page)).toEqual([]);
  });

  test("an N Equipment button covered by another control is still a violation (#1444)", async ({
    page,
  }) => {
    await page.setContent(
      html(`
        <div data-testid="match-table" data-seat="p1">
          <button style="left:100px;top:100px;width:120px;height:40px" aria-label="5 Equipment">5 Equipment</button>
          <button style="left:100px;top:100px;width:120px;height:40px;z-index:2"
            aria-label="Other action">Other</button>
          <button style="left:600px;top:100px;width:120px;height:40px"
            aria-label="Move here: Abandoned Hall">Move here</button>
        </div>
      `),
    );
    const found = await violations(page);
    expect(found).toHaveLength(1);
    expect(found[0]!.kind).toBe("covered");
    expect(found[0]!.detail).toContain("button[5 Equipment] is covered by button[Other action]");
  });

  test("a battlefield Preview covered by units and the open Play bar is accepted (#1444)", async ({
    page,
  }) => {
    await page.setContent(
      html(`
        <div data-testid="match-table" data-seat="p1">
          <section aria-label="Battlefield Trifarian War Camp" data-area="battlefield">
            <button style="left:100px;top:100px;width:83px;height:60px"
              aria-label="Preview Trifarian War Camp">
              <img style="display:block;width:83px;height:60px" alt=""
                src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">
            </button>
            <ul style="position:absolute;left:100px;top:100px;width:83px;height:60px;margin:0;padding:0;list-style:none;z-index:2"
              aria-label="Bot's units at Trifarian War Camp">
              <li>
                <button style="left:0;top:0;width:83px;height:60px;padding:0;border:0"
                  aria-label="View Petty Officer, unit, cost 5, 7 Might, ready">
                  <span data-card-id="unit-1" data-card-type="unit"
                    style="display:block;width:83px;height:60px"></span>
                </button>
              </li>
            </ul>
            <div data-testid="play-action" role="region" aria-label="Play action" data-card-action
              style="position:absolute;left:100px;top:130px;width:83px;height:30px;z-index:3">
              <button style="left:0;top:0;width:40px;height:30px" aria-label="Cancel">Cancel</button>
            </div>
          </section>
        </div>
      `),
    );
    expect(await violations(page)).toEqual([]);
  });

  test("a battlefield Preview covered without the Play bar is still a violation (#1444)", async ({
    page,
  }) => {
    await page.setContent(
      html(`
        <div data-testid="match-table" data-seat="p1">
          <section aria-label="Battlefield Trifarian War Camp" data-area="battlefield">
            <button style="left:100px;top:100px;width:83px;height:60px"
              aria-label="Preview Trifarian War Camp">
              <img style="display:block;width:83px;height:60px" alt=""
                src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">
            </button>
            <ul style="position:absolute;left:100px;top:100px;width:83px;height:60px;margin:0;padding:0;list-style:none;z-index:2"
              aria-label="Bot's units at Trifarian War Camp">
              <li>
                <button style="left:0;top:0;width:83px;height:60px;padding:0;border:0"
                  aria-label="View Petty Officer, unit, cost 5, 7 Might, ready">
                  <span data-card-id="unit-1" data-card-type="unit"
                    style="display:block;width:83px;height:60px"></span>
                </button>
              </li>
            </ul>
            <button style="left:100px;top:130px;width:83px;height:30px;z-index:3"
              aria-label="Other action">Other</button>
          </section>
        </div>
      `),
    );
    const found = await violations(page);
    expect(found).toHaveLength(1);
    expect(found[0]!.kind).toBe("covered");
    expect(found[0]!.detail).toContain("button[Preview Trifarian War Camp]");
  });

  const previewUnderUnits = (decision: string, extra = "") =>
    html(`
    <div data-testid="match-table" data-seat="p1">
      <section aria-label="Battlefield Grove of the God-Willow" data-area="battlefield">
        <button style="left:100px;top:100px;width:83px;height:60px"
          aria-label="Preview Grove of the God-Willow">
          <img style="display:block;width:83px;height:60px" alt=""
            src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">
        </button>
        ${decision}
        <ul style="position:absolute;left:136px;top:126px;width:12px;height:12px;margin:0;padding:0;list-style:none;z-index:3"
          aria-label="Bot's units at Grove of the God-Willow">
          <li>
            <button style="left:136px;top:126px;width:12px;height:12px;padding:0;border:0"
              aria-label="View Traveling Merchant, unit, cost 2, 4 Might, exhausted">
              <span data-card-id="unit-1" data-card-type="unit"
                style="display:block;width:12px;height:12px"></span>
            </button>
          </li>
        </ul>
        ${extra}
      </section>
    </div>
  `);
  const decisionWithMinimize = (attrs = "", extra = "") =>
    `<section data-testid="decision" data-decision="pending"
      style="position:absolute;left:100px;top:100px;width:83px;height:60px;z-index:2;background:#111">
      <button style="left:0;top:0;width:40px;height:20px" aria-label="Minimize" ${attrs}>Minimize</button>
      ${extra}
    </section>`;

  test("a battlefield Preview covered by units and the Decision with a clickable Minimize is accepted (#1460)", async ({
    page,
  }) => {
    await page.setContent(previewUnderUnits(decisionWithMinimize()));
    expect(await violations(page)).toEqual([]);
  });

  test("a battlefield Preview covered by units and a Decision with an unclickable Minimize is still a violation (#1460)", async ({
    page,
  }) => {
    await page.setContent(previewUnderUnits(decisionWithMinimize("disabled")));
    const found = await violations(page);
    expect(found).toHaveLength(1);
    expect(found[0]!.kind).toBe("covered");
    expect(found[0]!.detail).toContain("button[Preview Grove of the God-Willow]");
  });

  test("a battlefield Preview under a clickable Decision but also another control is still a violation (#1460)", async ({
    page,
  }) => {
    await page.setContent(
      previewUnderUnits(
        decisionWithMinimize(),
        `<button style="left:174px;top:146px;width:9px;height:10px;z-index:4"
          aria-label="Other action">Other</button>`,
      ),
    );
    const found = await violations(page);
    expect(found).toHaveLength(1);
    expect(found[0]!.kind).toBe("covered");
    expect(found[0]!.detail).toContain("button[Preview Grove of the God-Willow]");
  });
});

// #1451: em 844x390 o Cancel do aviso de alvo fica atrás da barra do Decision; só vale se o
// Minimize for clicável e, minimizado, o Cancel aparecer.
const toastCancel = (minimize: string) =>
  html(
    `
    <div data-testid="match-table" data-seat="p1" data-decision="pending">
      <div data-testid="target-toast" style="position:fixed;left:380px;top:0;width:200px;height:40px">
        <button style="left:100px;top:0" aria-label="Cancel"><svg width="18" height="18"></svg></button>
      </div>
      <section data-testid="decision" id="expanded"
        style="position:fixed;left:0;top:0;width:800px;height:110px;z-index:10;background:#111">
        <button style="left:700px;top:0" onclick="${minimize}">Minimize</button>
      </section>
      <section data-testid="decision" id="folded" style="display:none;position:fixed;left:0;top:300px">
        <button style="left:0;top:0" aria-label="Show decision: Flash"
          onclick="expanded.style.display='';folded.style.display='none'">Show decision</button>
      </section>
    </div>
  `,
  );
const FOLD = "expanded.style.display='none';folded.style.display=''";

test.describe("target toast Cancel under the Decision bar (#1451)", () => {
  test.use({ viewport: { width: 844, height: 390 } });

  test("is accepted when minimizing shows it, and the panel comes back", async ({ page }) => {
    await page.setContent(toastCancel(FOLD));
    expect(await checkInvariants(page)).toEqual([]);
    await expect(page.locator("#expanded")).toBeVisible();
  });

  test("stays a violation when minimizing does not show it", async ({ page }) => {
    await page.setContent(toastCancel(""));
    expect(await checkInvariants(page)).toEqual([
      expect.objectContaining({ kind: "covered", detail: expect.stringContaining("Cancel") }),
    ]);
  });

  test("stays a violation on any other screen", async ({ page }) => {
    await page.setViewportSize({ width: 932, height: 430 });
    await page.setContent(toastCancel(FOLD));
    expect(await checkInvariants(page)).toHaveLength(1);
  });
});

// #1482: no celular o Decision cobre o alvo de um `Choose ...`; só é aceito se, minimizado, o
// alvo receber o clique. Continua violação se o alvo seguir coberto com o Decision minimizado.
const coveredChoose = (foldedStyle: string, extra = "") =>
  html(
    `
    <div data-testid="match-table" data-seat="p1" data-decision="pending">
      <button style="left:100px;top:200px" aria-label="Choose Chaos Rune, exhausted">Chaos Rune</button>
      ${extra}
      <section role="dialog" data-testid="decision" id="expanded"
        style="position:fixed;left:60px;top:180px;width:300px;height:200px;z-index:10;background:#111">
        <span>Chaos Rune 0 of 1 chosen</span>
        <button style="left:200px;top:10px" onclick="expanded.style.display='none';folded.style.display=''">Minimize</button>
      </section>
      <section role="dialog" data-testid="decision" id="folded" style="display:none;${foldedStyle}">
        <button style="left:200px;top:10px" aria-label="Show decision: Chaos Rune"
          onclick="expanded.style.display='';folded.style.display='none'">Show decision</button>
      </section>
    </div>
  `,
  );

test.describe("a Choose target under the Decision on phones (#1482)", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("is accepted when minimizing the Decision receives the click and shows it", async ({
    page,
  }) => {
    await page.setContent(
      coveredChoose(
        "position:fixed;left:60px;top:0;width:300px;height:60px;z-index:10;background:#111",
      ),
    );
    expect(await checkInvariants(page)).toEqual([]);
    await expect(page.locator("#expanded")).toBeVisible();
  });

  test("stays a violation when the target is still covered with the Decision minimized", async ({
    page,
  }) => {
    await page.setContent(
      coveredChoose(
        "position:fixed;left:60px;top:180px;width:300px;height:100px;z-index:10;background:#111",
      ),
    );
    const found = await checkInvariants(page);
    expect(found).toHaveLength(1);
    expect(found[0]!.kind).toBe("covered");
    expect(found[0]!.detail).toContain("button[Choose Chaos Rune, exhausted]");
    await expect(page.locator("#expanded")).toBeVisible();
  });
});

test.describe("same-name Choose targets under the Decision (#1482)", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  const twin = (top: number) =>
    `<button style="left:100px;top:${top}px" aria-label="Choose Chaos Rune, exhausted">Chaos Rune</button>`;
  const folded =
    "position:fixed;left:60px;top:0;width:300px;height:60px;z-index:10;background:#111";

  test("are accepted when all of them receive the click once minimized", async ({ page }) => {
    await page.setContent(coveredChoose(folded, twin(300)));
    expect(await checkInvariants(page)).toEqual([]);
  });

  test("stay a violation when one of them is still covered once minimized", async ({ page }) => {
    await page.setContent(coveredChoose(folded, twin(10)));
    const found = await checkInvariants(page);
    expect(found.map((v) => v.kind)).toContain("covered");
    await expect(page.locator("#expanded")).toBeVisible();
  });
});

// #1525: a mesma regra para o "Play here" do destino, que o painel "Choose a location" cobre.
const coveredPlayHere = (foldedStyle: string) =>
  coveredChoose(foldedStyle).replace(
    'aria-label="Choose Chaos Rune, exhausted">Chaos Rune',
    'aria-label="Play here: Altar to Unity">Play here',
  );

test.describe("a Play here destination under the Decision on phones (#1525)", () => {
  test.use({ viewport: { width: 844, height: 390 } });

  test("is accepted when minimizing the Decision receives the click and shows it", async ({
    page,
  }) => {
    await page.setContent(
      coveredPlayHere(
        "position:fixed;left:60px;top:0;width:300px;height:60px;z-index:10;background:#111",
      ),
    );
    expect(await checkInvariants(page)).toEqual([]);
    await expect(page.locator("#expanded")).toBeVisible();
  });

  test("stays a violation when it is still covered with the Decision minimized", async ({
    page,
  }) => {
    await page.setContent(
      coveredPlayHere(
        "position:fixed;left:60px;top:180px;width:300px;height:100px;z-index:10;background:#111",
      ),
    );
    const found = await checkInvariants(page);
    expect(found).toHaveLength(1);
    expect(found[0]!.detail).toContain("button[Play here: Altar to Unity]");
    await expect(page.locator("#expanded")).toBeVisible();
  });
});

test.describe("a Choose target under the Decision on desktop (#1482)", () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  test("is not confirmed by minimizing", async ({ page }) => {
    await page.setContent(
      coveredChoose(
        "position:fixed;left:60px;top:0;width:300px;height:60px;z-index:10;background:#111",
      ),
    );
    expect(await checkInvariants(page)).toHaveLength(1);
  });
});

// #1525: a carta tocada sobe no leque (hover/foco, #540) e deixa só um filete da vizinha;
// tocar fora devolve a faixa. Só é aceito se, sem foco nem hover, a vizinha recebe o clique.
const raisedFan = (cover: string) =>
  html(
    `
    <div data-testid="match-table" data-seat="p1">
      <ul aria-label="Your units at Navori Fighting Pit" style="margin:0">
        <li id="chosen"><button style="left:100px;width:44px" aria-label="Choose Disciple of Shen">Disciple</button></li>
        <li><button style="left:106px;width:44px" aria-label="Choose Honest Broker">Broker</button></li>
      </ul>
      ${cover}
    </div>`,
    `li > button { top: 100px; height: 57px; z-index: 1; }
     li:hover > button, li:focus-within > button { z-index: 2; }
     li:not(:hover):not(:focus-within) > button[aria-label="Choose Disciple of Shen"] { z-index: 0; }`,
  );

test.describe("a Choose target under the touched card of its fan (#1525)", () => {
  test.use({ viewport: { width: 844, height: 390 } });

  test("is accepted when tapping away gives it the click back", async ({ page }) => {
    await page.setContent(raisedFan(""));
    await page.getByRole("button", { name: "Choose Disciple of Shen" }).focus();
    expect(await checkInvariants(page)).toEqual([]);
  });

  // A mesma regra no grupo de Move: a unidade selecionada sobe e cobre a vizinha.
  const movePair = (cover: string) => raisedFan(cover).replaceAll('="Choose ', '="Move ');

  test("is accepted for a Move target too", async ({ page }) => {
    await page.setContent(movePair(""));
    await page.locator("#chosen button").focus();
    expect(await checkInvariants(page)).toEqual([]);
  });

  test("keeps a Move target a violation when something else covers it", async ({ page }) => {
    await page.setContent(
      movePair(
        `<div style="position:absolute;left:115px;top:100px;width:40px;height:57px;z-index:5"></div>`,
      ),
    );
    await page.locator("#chosen button").focus();
    const found = await checkInvariants(page);
    expect(found.map((v) => v.detail).join()).toContain("button[Move Honest Broker]");
  });

  test("is accepted when the covered one is disabled because the pick is full", async ({
    page,
  }) => {
    await page.setContent(raisedFan(""));
    await page.getByRole("button", { name: "Choose Honest Broker" }).evaluate((el) => {
      (el as HTMLButtonElement).disabled = true;
    });
    await page.getByRole("button", { name: "Choose Disciple of Shen" }).focus();
    expect(await checkInvariants(page)).toEqual([]);
  });

  test("stays a violation when something else still covers it", async ({ page }) => {
    await page.setContent(
      raisedFan(
        `<div style="position:absolute;left:115px;top:100px;width:40px;height:57px;z-index:5"></div>`,
      ),
    );
    await page.getByRole("button", { name: "Choose Disciple of Shen" }).focus();
    const found = await checkInvariants(page);
    expect(found.map((v) => v.detail).join()).toContain("button[Choose Honest Broker]");
  });
});
