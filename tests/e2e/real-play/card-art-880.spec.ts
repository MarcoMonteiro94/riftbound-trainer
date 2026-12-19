import { expect, type Locator, type Page } from "@playwright/test";
import { startMatch } from "../../../scripts/play/driver";
import { BEWITCHING_SPIRIT_DECK, VIKTOR_DECK } from "./decks";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

interface ArtIssue {
  readonly zone: string;
  readonly card: string;
  readonly reason: string;
}

/** Card art is a 744px render: anything this small is the 1x1 placeholder, not the art. */
const MIN_ART_WIDTH = 100;

const ZONES: readonly { readonly name: string; readonly selector: string }[] = [
  { name: "hand", selector: '[data-area="hand"]' },
  { name: "Your Base", selector: 'section[aria-label="Your Base"]' },
  { name: "Bot's Base", selector: 'section[aria-label="Bot\'s Base"]' },
  { name: "Your Legend", selector: 'section[aria-label="Your Legend"]' },
  { name: "Bot's Legend", selector: 'section[aria-label="Bot\'s Legend"]' },
  { name: "Your Champion Zone", selector: 'section[aria-label="Your Champion Zone"]' },
  { name: "Bot's Champion Zone", selector: 'section[aria-label="Bot\'s Champion Zone"]' },
  { name: "battlefields", selector: '[data-area="battlefield"]' },
];

async function readVisibleCardArt(page: Page): Promise<{
  checked: number;
  pending: number;
  issues: ArtIssue[];
}> {
  return page.evaluate(
    ({ zones, minWidth }) => {
      let checked = 0;
      let pending = 0;
      const issues: ArtIssue[] = [];
      for (const { name: zone, selector } of zones) {
        for (const root of document.querySelectorAll<HTMLElement>(selector)) {
          const cards = [
            ...root.querySelectorAll<HTMLElement>(
              '[data-card-id]:not([data-hidden="true"]):not([data-rune-card]):not([data-attached-to])',
            ),
          ];
          for (const card of cards) {
            const label =
              card.getAttribute("aria-label") ?? card.getAttribute("data-card-id") ?? "?";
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
      }
      return { checked, pending, issues };
    },
    { zones: ZONES, minWidth: MIN_ART_WIDTH },
  );
}

async function expectVisibleCardArt(page: Page, note?: (text: string) => void): Promise<void> {
  await expect
    .poll(async () => (await readVisibleCardArt(page)).pending, { timeout: 15_000 })
    .toBe(0);
  const result = await readVisibleCardArt(page);
  note?.(
    `Card art checked ${result.checked} visible cards in hand, Bases, Legends, Champion Zones and battlefields; issues ${result.issues.length}`,
  );
  expect(result.checked).toBeGreaterThan(0);
  expect(result.issues).toEqual([]);
}

async function expectArtLoaded(page: Page, image: Locator): Promise<number> {
  const art = image.locator('img[data-testid="card-art"]');
  await expect(art).toBeVisible();
  await expect
    .poll(async () => art.evaluate((img: HTMLImageElement) => img.naturalWidth), {
      timeout: 15_000,
    })
    .toBeGreaterThanOrEqual(MIN_ART_WIDTH);
  return art.evaluate((img: HTMLImageElement) => img.naturalWidth);
}

// #880: Bewitching Spirit and Viktor - Herald of the Arcane / Viktor - Innovator used to show the
// blue 1x1 placeholder in real-play proofs because scripts/play/art had no fixture for them.
test("Bewitching Spirit shows real card art in the opening hand (#880)", async ({
  page,
  proof,
}) => {
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/880",
  });
  proof.seed = 6;
  await startMatch(page, { deck: BEWITCHING_SPIRIT_DECK, seed: 6, skipAnimation: true });
  await expectVisibleCardArt(page, (text) => proof.note(text));

  const card = page
    .getByRole("list", { name: "Cards in your hand" })
    .getByRole("img", { name: /^Bewitching Spirit/ })
    .first();
  const width = await expectArtLoaded(page, card);
  proof.note(`Bewitching Spirit hand art naturalWidth: ${width}`);
  await proof.check("Bewitching Spirit hand art", card, {
    expected: `card-art naturalWidth >= ${MIN_ART_WIDTH}`,
    observed: `naturalWidth ${width}`,
  });
  await proof.shot("bewitching-spirit-hand-art");
});

test("Viktor Legend and Champion show real card art on the board (#880)", async ({
  page,
  proof,
}) => {
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/880",
  });
  proof.seed = 7;
  await startMatch(page, {
    deck: "annie",
    opponent: VIKTOR_DECK,
    seed: 7,
    level: "normal",
    skipAnimation: true,
  });
  await expectVisibleCardArt(page, (text) => proof.note(text));

  const legend = page
    .getByRole("region", { name: "Bot's Legend" })
    .getByRole("img", { name: /^Viktor - Herald of the Arcane/ })
    .first();
  const champion = page
    .getByRole("region", { name: "Bot's Champion Zone" })
    .getByRole("img", { name: /^Viktor - Innovator/ })
    .first();
  const legendWidth = await expectArtLoaded(page, legend);
  const championWidth = await expectArtLoaded(page, champion);
  proof.note(`Viktor - Herald of the Arcane Legend art naturalWidth: ${legendWidth}`);
  proof.note(`Viktor - Innovator Champion art naturalWidth: ${championWidth}`);
  await proof.check("Viktor Legend art", legend, {
    expected: `card-art naturalWidth >= ${MIN_ART_WIDTH}`,
    observed: `naturalWidth ${legendWidth}`,
  });
  await proof.check("Viktor Champion art", champion, {
    expected: `card-art naturalWidth >= ${MIN_ART_WIDTH}`,
    observed: `naturalWidth ${championWidth}`,
  });
  await proof.shot("viktor-legend-champion-art");
});
