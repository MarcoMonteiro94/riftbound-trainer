import { expect } from "@playwright/test";
import { endTurn, regionCards, startMatch, turnNumber } from "../../../scripts/play/driver";
import { openMenu } from "../helpers";
import { IVERN_AZIR_BOT_DECK } from "./decks";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 144;

interface SeatInfo {
  readonly hand: readonly {
    readonly name: string;
    readonly type: string;
    readonly energyCost: number;
    readonly powerCost: readonly string[];
    readonly domains: readonly string[];
    readonly equip: boolean;
  }[];
  readonly runes: readonly { readonly domain: string | null; readonly exhausted: boolean }[];
  readonly pool: {
    readonly energy: number;
    readonly power: Readonly<Record<string, number>>;
    readonly universal: number;
  };
}

/** Equipment na mão do bot que ainda podia ser pago com as runas/energia prontas ao fim do turno. */
function payableEquipment(info: SeatInfo): string[] {
  const ready = info.runes.filter((rune) => !rune.exhausted).map((rune) => rune.domain);
  return info.hand
    .filter((card) => card.type === "gear" && card.equip)
    .filter((card) => {
      const poolPower: Record<string, number> = { ...info.pool.power };
      let universal = info.pool.universal;
      const runes = [...ready];
      const poolEnergy = info.pool.energy;
      for (const symbol of card.powerCost) {
        if (universal > 0) {
          universal -= 1;
          continue;
        }
        if (symbol === "A") {
          const domain = Object.keys(poolPower).find((key) => (poolPower[key] ?? 0) > 0);
          if (domain !== undefined) {
            poolPower[domain] = (poolPower[domain] ?? 0) - 1;
            continue;
          }
          if (runes.length > 0) {
            runes.pop();
            continue;
          }
          return false;
        }
        const domains = symbol === "C" ? card.domains : [symbol];
        const fromPool = domains.find((domain) => (poolPower[domain] ?? 0) > 0);
        if (fromPool !== undefined) {
          poolPower[fromPool] = (poolPower[fromPool] ?? 0) - 1;
          continue;
        }
        const index = runes.findIndex((domain) => domain !== null && domains.includes(domain));
        if (index >= 0) {
          runes.splice(index, 1);
          continue;
        }
        return false;
      }
      return poolEnergy + runes.length >= card.energyCost;
    })
    .map((card) => card.name);
}

async function botTurnInfo(page: import("@playwright/test").Page): Promise<SeatInfo | null> {
  return page.evaluate(() => {
    const probe = window.__rbProbe as { seatInfo?: (seat: "p2") => SeatInfo } | undefined;
    if (!probe || typeof probe.seatInfo !== "function") return null;
    return probe.seatInfo("p2");
  });
}

// #822: Doran's Shield, Soul Sword, Hand Hammer and the other Equipment without an immediate
// `effect` used to score -1, so the Master bot ended its turn instead of playing them. Azir × Azir
// (bot with the Ivern Legend, #1473), seed 144, Master (no noise): on its turn 2 the bot plays Apprentice Smith; on turn 4 it plays
// B.F. Sword and Soul Sword and attaches both to Apprentice Smith (Might 2 → 6; Brutalizer before
// #1474).
test("the Master bot plays Equipment without effect and equips it (#822)", async ({
  page,
  proof,
}) => {
  test.setTimeout(90_000);
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/822",
  });
  proof.seed = SEED;
  await startMatch(page, {
    deck: "azir",
    opponent: IVERN_AZIR_BOT_DECK,
    seed: SEED,
    level: "mestre",
    skipAnimation: true,
  });

  await endTurn(page);
  const turn2Info = await botTurnInfo(page);
  proof.note(
    `Turn ${await turnNumber(page)}: Bot's Base ${JSON.stringify(await regionCards(page, "Bot's Base"))}; Bot hand ${JSON.stringify(turn2Info?.hand ?? null)}`,
  );
  await proof.shot("1-bot-turn-2");

  await endTurn(page);
  const turn4Info = await botTurnInfo(page);
  proof.note(
    `Turn ${await turnNumber(page)}: Bot hand ${JSON.stringify(turn4Info?.hand ?? null)}; payable Equipment ${JSON.stringify(turn4Info ? payableEquipment(turn4Info) : null)}`,
  );

  const equipped = page.getByRole("img", {
    name: /^Apprentice Smith, unit, cost 2, \d+ Might, exhausted, with .* attached/,
  });
  await expect(equipped).toBeVisible();
  const label = (await equipped.getAttribute("aria-label")) ?? "";
  proof.note(`Apprentice Smith on board: ${label}`);
  expect(label).toContain("B.F. Sword");
  expect(label).toContain("Soul Sword");

  await openMenu(page);
  const logToggle = page.getByRole("button", { name: "Log", exact: true });
  if (await logToggle.isVisible()) await logToggle.click();
  if (await page.getByRole("button", { name: "Show earlier turns" }).count()) {
    await page.getByRole("button", { name: "Show earlier turns" }).first().click();
  }
  await expect(page.getByText("Bot played B.F. Sword").first()).toBeAttached();
  await expect(
    page.getByText("Bot attached B.F. Sword to Apprentice Smith").first(),
  ).toBeAttached();
  await expect(
    page.getByText("Bot attached Soul Sword to Apprentice Smith").first(),
  ).toBeAttached();
  await proof.shot("2-bot-equipment-attached");

  await proof.check("Apprentice Smith with Equipment", equipped, {
    expected: "Apprentice Smith … exhausted, with B.F. Sword and Soul Sword attached",
    observed: label,
  });
  expect(turn2Info).not.toBeNull();
  expect(turn4Info).not.toBeNull();
  expect(payableEquipment(turn2Info!)).toEqual([]);
  expect(payableEquipment(turn4Info!)).toEqual([]);
});
