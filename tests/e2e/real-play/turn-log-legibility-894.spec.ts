import { expect } from "@playwright/test";
import { answer, endTurn, handCard, startMatch } from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 1;

// #894: in the 1440x900 desktop panel the turn log keeps --text-small (12.5px/18px)
// lines and readable toolbar buttons, the toolbar wraps inside the native 248px
// panel, and nothing overflows or scrolls the page.
test("desktop: turn log reads at --text-small inside the 248px panel", async ({
  page,
  proof,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop side panel");
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/894",
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  proof.seed = SEED;
  await startMatch(page, { deck: "azir", seed: SEED, skipAnimation: true });

  // Step 1: play Clockwork Keeper from the hand and answer No to its optional effect.
  await handCard(page, "Clockwork Keeper").click();
  await page.getByRole("button", { name: "Confirm play" }).click();
  await answer(page, false);

  // Step 2: end turns so the log gains lines from both seats and earlier turns exist.
  await endTurn(page);
  await endTurn(page);
  await endTurn(page);

  const logSection = page.getByTestId("log-section");
  const toolbar = logSection.getByRole("toolbar", { name: "Turn log controls" });
  const showEarlier = toolbar.getByRole("button", {
    name: /Show earlier turns|Hide earlier turns/,
  });
  if (await showEarlier.isVisible()) {
    if ((await showEarlier.textContent())?.includes("Show earlier")) await showEarlier.click();
  }
  await expect(logSection.getByRole("button", { name: "Clockwork Keeper" }).first()).toBeVisible();

  const metrics = await page.evaluate(() => {
    const section = document.querySelector('[data-testid="log-section"]') as HTMLElement;
    const scroller = document.querySelector('[data-testid="turn-log"]') as HTMLElement;
    const panel = document.querySelector('[data-area="panel"]') as HTMLElement;
    const toolbar = section.querySelector('[role="toolbar"]') as HTMLElement;
    const items = [...scroller.querySelectorAll("li")];
    const names = items.flatMap((li) => [...li.querySelectorAll("button")]);
    const pixel = (value: string) => Number.parseFloat(value);
    const liStyle = getComputedStyle(items[0]!);
    const whoStyle = getComputedStyle(items[0]!.firstElementChild!);
    const buttonStyle = getComputedStyle(toolbar.querySelector("button")!);
    const panelRect = panel.getBoundingClientRect();
    const box = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, height: r.height };
    };
    return {
      liFont: pixel(liStyle.fontSize),
      liLine: pixel(liStyle.lineHeight),
      whoFont: pixel(whoStyle.fontSize),
      nameFont: names.length > 0 ? pixel(getComputedStyle(names[0]!).fontSize) : 0,
      toolbar: [...toolbar.querySelectorAll("button")].map((button) => ({
        text: button.textContent?.trim() ?? "",
        fontSize: pixel(getComputedStyle(button).fontSize),
        box: box(button),
      })),
      toolbarButtonFont: pixel(buttonStyle.fontSize),
      toolbarWrap: getComputedStyle(toolbar).flexWrap,
      toolbarBox: box(toolbar),
      panelBox: box(panel),
      panelWidth: panelRect.width,
      scroller: {
        clientWidth: scroller.clientWidth,
        scrollWidth: scroller.scrollWidth,
        clientHeight: scroller.clientHeight,
      },
      section: {
        clientWidth: section.clientWidth,
        scrollWidth: section.scrollWidth,
      },
      doc: {
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        scrollHeight: document.documentElement.scrollHeight,
        clientHeight: document.documentElement.clientHeight,
      },
    };
  });

  proof.note(
    `Turn log li: ${metrics.liFont}px/${metrics.liLine}px; actor ${metrics.whoFont}px; card name ${metrics.nameFont}px`,
  );
  proof.note(
    `Toolbar: ${metrics.toolbar.map((b) => `${b.text} ${b.fontSize}px/${Math.round(b.box.height)}px`).join(", ")}; wrap=${metrics.toolbarWrap}`,
  );
  proof.note(
    `Panel: ${metrics.panelWidth}px; toolbar right ${metrics.toolbarBox.right} <= panel right ${metrics.panelBox.right}`,
  );
  await proof.shot("turn-log-desktop-1440x900");

  expect(metrics.liFont).toBeGreaterThanOrEqual(12.5);
  expect(metrics.liLine).toBeGreaterThanOrEqual(18);
  expect(metrics.whoFont).toBeGreaterThanOrEqual(12.5);
  expect(metrics.nameFont).toBeGreaterThanOrEqual(12.5);
  expect(metrics.toolbar.length).toBeGreaterThanOrEqual(2);
  for (const button of metrics.toolbar) {
    expect(button.fontSize, `${button.text} font-size`).toBeGreaterThanOrEqual(12.5);
    expect(button.box.left, `${button.text} inside panel`).toBeGreaterThanOrEqual(
      metrics.panelBox.left - 1,
    );
    expect(button.box.right, `${button.text} inside panel`).toBeLessThanOrEqual(
      metrics.panelBox.right + 1,
    );
  }
  expect(metrics.toolbarWrap).toBe("wrap");
  expect(metrics.toolbarBox.right).toBeLessThanOrEqual(metrics.panelBox.right + 1);
  expect(Math.round(metrics.panelWidth)).toBe(248);
  expect(metrics.scroller.scrollWidth).toBeLessThanOrEqual(metrics.scroller.clientWidth + 1);
  expect(metrics.scroller.clientHeight).toBeGreaterThan(60);
  expect(metrics.section.scrollWidth).toBeLessThanOrEqual(metrics.section.clientWidth + 1);
  expect(metrics.doc.scrollWidth).toBeLessThanOrEqual(metrics.doc.clientWidth);
  expect(metrics.doc.scrollHeight).toBeLessThanOrEqual(metrics.doc.clientHeight);
});
