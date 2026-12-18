import { expect } from "@playwright/test";
import { conquerAndHideBlock, startMatch } from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 1;

// #771: your own Facedown card takes the click, on phone and desktop: it is the topmost element
// at its centre, tapping selects it (aria-pressed) and a second tap deselects it.
test("your own Facedown card is clickable and takes the tap", async ({ page, proof }) => {
  proof.seed = SEED;
  await startMatch(page, { deck: "azir", seed: SEED });
  await conquerAndHideBlock(page);
  const zone = page.getByRole("region", { name: /^Facedown Zone at/ });
  const facedown = zone.getByRole("button", { name: /^Select Block/ });
  await expect(facedown).toBeEnabled();

  const topmostIsFacedown = () =>
    zone.evaluate((el) => {
      const card = el.querySelector("button")!;
      const r = card.getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return top !== null && el.contains(top);
    });
  expect(await topmostIsFacedown()).toBe(true);

  await facedown.click();
  await expect(facedown).toHaveAttribute("aria-pressed", "true");
  await proof.check("Facedown Block after one tap", zone, {
    expected: "aria-pressed=true",
    observed: `aria-pressed=${await facedown.getAttribute("aria-pressed")}`,
    pad: 110,
  });
  await facedown.click();
  await expect(facedown).toHaveAttribute("aria-pressed", "false");
  proof.note("Second tap deselects it (aria-pressed=false)");
  await proof.shot("deselected");
});
