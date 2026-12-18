import fs from "node:fs";
import { expect, type Page } from "@playwright/test";
import { STARTER_DECKS } from "@/lib/sim/cards/decks/starters";
import {
  DECKS_DIR,
  endTurn,
  passChain,
  playFromHand,
  startMatch,
  type DeckFile,
} from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

interface ArtIssue {
  readonly zone: string;
  readonly card: string;
  readonly reason: string;
}

/** Card art is a 744px render: anything this small is the 1x1 placeholder, not the art. */
const MIN_ART_WIDTH = 100;

async function readVisibleCardArt(page: Page): Promise<{
  checked: number;
  pending: number;
  issues: ArtIssue[];
}> {
  return page.evaluate((minWidth) => {
    const zones: { name: string; root: ParentNode | null }[] = [
      { name: "hand", root: document.querySelector('[data-area="hand"]') },
      { name: "Base", root: document.querySelector('section[aria-label="Your Base"]') },
    ];
    let checked = 0;
    let pending = 0;
    const issues: ArtIssue[] = [];
    for (const { name: zone, root } of zones) {
      if (root === null) continue;
      const cards = [
        ...root.querySelectorAll<HTMLElement>(
          '[data-card-id]:not([data-hidden="true"]):not([data-rune-card]):not([data-attached-to])',
        ),
      ];
      for (const card of cards) {
        const label = card.getAttribute("aria-label") ?? card.getAttribute("data-card-id") ?? "?";
        // Printless tokens keep the text placeholder (documented in the card data README).
        if (card.querySelector('[data-testid="token-placeholder"]') !== null) continue;
        checked++;
        const img = card.querySelector<HTMLImageElement>('img[data-testid="card-art"]');
        if (img === null) {
          issues.push({ zone, card: label, reason: "no card-art image (text fallback shown)" });
          continue;
        }
        if (!img.complete) {
          pending++;
          continue;
        }
        if (img.naturalWidth < minWidth) {
          issues.push({
            zone,
            card: label,
            reason: `card-art naturalWidth ${img.naturalWidth} (src ${img.currentSrc || img.src})`,
          });
        }
      }
    }
    return { checked, pending, issues };
  }, MIN_ART_WIDTH);
}

async function expectVisibleCardArt(page: Page, note?: (text: string) => void): Promise<void> {
  await expect
    .poll(async () => (await readVisibleCardArt(page)).pending, { timeout: 15_000 })
    .toBe(0);
  const result = await readVisibleCardArt(page);
  note?.(
    `Card art checked ${result.checked} visible hand/Base cards; issues ${result.issues.length}`,
  );
  expect(result.checked).toBeGreaterThan(0);
  expect(result.issues).toEqual([]);
}

const metaDecks = fs
  .readdirSync(DECKS_DIR)
  .filter((file) => file.endsWith(".json"))
  .map((file) => file.slice(0, -".json".length))
  .sort();

const starterDecks: { id: string; list: DeckFile }[] = STARTER_DECKS.map((deck) => ({
  id: `starter-${deck.id}`,
  list: {
    legend: deck.legend,
    champion: deck.champion,
    mainDeck: deck.mainDeck,
    runes: deck.runes,
    battlefields: deck.battlefields,
  },
}));

for (const deck of metaDecks) {
  test(`${deck}: every visible card in hand and Base shows real art`, async ({ page, proof }) => {
    proof.seed = 1;
    await startMatch(page, { deck, seed: 1, skipAnimation: true });
    await expectVisibleCardArt(page, (text) => proof.note(text));
    await proof.shot(`${deck}-hand-art`);
  });
}

for (const deck of starterDecks) {
  test(`${deck.id}: every visible card in hand and Base shows real art`, async ({
    page,
    proof,
  }) => {
    proof.seed = 1;
    await startMatch(page, { deck: deck.id, list: deck.list, seed: 1, skipAnimation: true });
    await expectVisibleCardArt(page, (text) => proof.note(text));
    await proof.shot(`${deck.id}-hand-art`);
  });
}

test("ekko-breach seed 17: the Mech token in Base shows its printed art", async ({
  page,
  proof,
}) => {
  proof.seed = 17;
  await startMatch(page, { deck: "ekko-breach", seed: 17, skipAnimation: true });
  await expectVisibleCardArt(page, (text) => proof.note(text));

  // #829's path: play Iterative Design from the hand; its Mech token lands in the Base.
  await endTurn(page);
  await playFromHand(page, "Iterative Design");
  await passChain(page);
  const mech = page.getByRole("region", { name: "Your Base" }).getByRole("img", { name: /^Mech/ });
  await expect(mech).toBeVisible();
  await proof.note("Mech token played from Iterative Design is visible in Your Base");
  await expectVisibleCardArt(page, (text) => proof.note(text));
  await proof.shot("ekko-breach-mech-base-art");
  await proof.check("Mech art in Base", mech, {
    expected: "card-art img naturalWidth >= 100",
    observed: String(
      await mech
        .locator('img[data-testid="card-art"]')
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    ),
  });
});
