import { expect, type Page } from "@playwright/test";
import {
  answer,
  endTurn,
  equipPopover,
  playFromHand,
  startMatch,
} from "../../../scripts/play/driver";
import { realPlayUse, test, type Proof } from "./support";

test.use(realPlayUse);

const SEED = 1;

interface FocusInfo {
  readonly tag: string;
  readonly role: string | null;
  readonly label: string;
  readonly inLegend: boolean;
  readonly inBase: boolean;
  readonly inBattlefield: boolean;
}

async function active(page: Page): Promise<FocusInfo> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (el === null) {
      return {
        tag: "",
        role: null,
        label: "",
        inLegend: false,
        inBase: false,
        inBattlefield: false,
      };
    }
    return {
      tag: el.tagName,
      role: el.getAttribute("role"),
      label: el.getAttribute("aria-label") ?? "",
      inLegend: el.closest('section[aria-label="Your Legend"]') !== null,
      inBase: el.closest('section[aria-label="Your Base"]') !== null,
      inBattlefield: el.closest('section[aria-label^="Battlefield "]') !== null,
    };
  });
}

/** Tabs from the top of the page until the target card control receives focus. */
async function tabFromTop(page: Page, match: (info: FocusInfo) => boolean): Promise<FocusInfo> {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    // Reset sequential focus to the table root (tabindex -1) so Tab starts from the top;
    // blurring alone keeps the previous click as the navigation starting point.
    document
      .querySelector<HTMLElement>('[data-testid="match-table"]')
      ?.focus({ preventScroll: true });
  });
  for (let i = 0; i < 400; i++) {
    await page.keyboard.press("Tab");
    const info = await active(page);
    if (match(info)) return info;
  }
  throw new Error("Tab from the top never reached the target card control.");
}

/** Every element scrolled inside the board (the board owns the viewport, #538). */
async function scrolled(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const table = document.querySelector<HTMLElement>('[data-testid="match-table"]');
    const elements = table ? [table, ...table.querySelectorAll<HTMLElement>("*")] : [];
    for (const el of elements) {
      if (el.closest("[data-scrollable], dialog, [role='dialog'], [data-testid='turn-log']"))
        continue;
      if (el.scrollTop !== 0 || el.scrollLeft !== 0) {
        out.push(
          `${el.tagName}.${String(el.className).slice(0, 40)} ${el.scrollTop}/${el.scrollLeft}`,
        );
      }
    }
    const root = document.scrollingElement;
    if (root && (root.scrollTop !== 0 || root.scrollLeft !== 0)) out.push("document");
    return out;
  });
}

/**
 * Opens the focused card's large preview from the keyboard, checks Close preview has
 * focus, closes with Esc and checks focus goes back to the same View control (never a
 * bare role=img) without scrolling the table.
 */
async function expectKeyboardPreview(
  page: Page,
  control: FocusInfo,
  name: string,
  key: "Enter" | "Space",
  proof: Proof,
  shot: string,
): Promise<void> {
  expect(control.tag).toBe("BUTTON");
  expect(control.role).not.toBe("img");
  await page.keyboard.press(key);
  const dialog = page.getByRole("dialog");
  await expect(dialog).toHaveAttribute("aria-label", `${name}, large preview`);
  await expect(dialog.getByTestId("card-text")).toBeVisible();
  const close = page.getByRole("button", { name: "Close preview" });
  await expect(close).toBeFocused();
  proof.note(`${key} opened ${name}, large preview; Close preview has focus`);
  await proof.shot(shot);

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  const returned = await active(page);
  expect(returned.tag).toBe("BUTTON");
  expect(returned.role).not.toBe("img");
  expect(returned.label).toBe(control.label);
  expect(await scrolled(page), "table scrolled after closing the preview").toEqual([]);
  proof.note(
    `Esc closed the preview and returned focus to ${returned.label}; table did not scroll`,
  );
}

async function moveKeeperToAltar(page: Page): Promise<void> {
  await page
    .getByRole("button", { name: /^Move Clockwork Keeper/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Move here: Altar to Unity" }).click();
  const pass = page.getByRole("button", { name: "Pass Focus" });
  if ((await pass.count()) > 0) await pass.click();
}

// #893: a card with no action of its own on the board (a Legend without an ability,
// an exhausted unit, an attached gear tag) is reachable with Tab and opens its large
// preview with Enter/Space; focus returns to the card control on Esc.
test("desktop: Your Legend is reachable by Tab and its large preview opens with Enter and returns focus on Esc", async ({
  page,
  proof,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop keyboard path at 1440x900");
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/893",
  });
  proof.seed = SEED;
  await startMatch(page, { deck: "azir", seed: SEED, skipAnimation: true });

  const legend = await tabFromTop(
    page,
    (info) =>
      info.tag === "BUTTON" &&
      /^View Azir - Emperor of the Sands, legend/.test(info.label) &&
      info.inLegend,
  );
  proof.note(`Tab from the top reached Your Legend control: ${legend.label}`);
  await proof.shot("1-legend-view-focused");
  await expectKeyboardPreview(
    page,
    legend,
    "Azir - Emperor of the Sands",
    "Enter",
    proof,
    "2-legend-preview",
  );
  await proof.shot("3-legend-focus-returned");
});

test("desktop: the played unit and its attached gear tag are reachable by Tab and open their previews from the keyboard", async ({
  page,
  proof,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop keyboard path at 1440x900");
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/893",
  });
  proof.seed = SEED;
  await startMatch(page, { deck: "azir", seed: SEED, skipAnimation: true });

  await playFromHand(page, "Clockwork Keeper");
  await answer(page, false);
  await endTurn(page);
  await playFromHand(page, "Doran's Shield");
  await equipPopover(page);

  const gear = await tabFromTop(
    page,
    (info) => info.tag === "BUTTON" && /^View Doran's Shield, gear/.test(info.label) && info.inBase,
  );
  proof.note(`Tab from the top reached the attached gear tag: ${gear.label}`);
  await proof.shot("1-gear-tag-focused");
  await expectKeyboardPreview(page, gear, "Doran's Shield", "Enter", proof, "2-gear-preview");

  await moveKeeperToAltar(page);
  const moved = page
    .getByRole("region", { name: "Battlefield Altar to Unity" })
    .getByRole("img", { name: /^Clockwork Keeper.*with Doran's Shield attached/ });
  await expect(moved).toBeVisible();
  await expect(moved).toHaveAttribute("aria-label", /exhausted/);

  const unit = await tabFromTop(
    page,
    (info) =>
      info.tag === "BUTTON" &&
      /^View Clockwork Keeper, unit/.test(info.label) &&
      info.inBattlefield,
  );
  proof.note(`Tab from the top reached the exhausted battlefield unit: ${unit.label}`);
  await proof.shot("3-unit-view-focused");
  await expectKeyboardPreview(page, unit, "Clockwork Keeper", "Space", proof, "4-unit-preview");
  await proof.shot("5-unit-focus-returned");
});
