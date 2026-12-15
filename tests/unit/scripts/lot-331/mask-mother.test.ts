import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, driveWith, free, makeGame, namedIn, type Game } from "./helpers";

const mother = free("Mask Mother");
const jinx = free("Jinx - Demolitionist");
const poro = free("Daring Poro");
const gust = free("Gust");
const defs = defsOf(mother, jinx, poro, gust);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

function discardMother(answerPay: boolean, withFriendly: boolean) {
  const game = makeGame(
    {
      p1: {
        hand: [jinx.id, mother.id, gust.id, gust.id],
        base: withFriendly ? [poro.id] : [],
      },
      p2: { base: [poro.id] },
    },
    defs,
  );
  const [motherId] = namedIn(game, "p1", "hand", mother.id);
  const [spellId] = namedIn(game, "p1", "hand", gust.id);
  const [friendly] = namedIn(game, "p1", "base", poro.id);
  const [enemy] = namedIn(game, "p2", "base", poro.id);
  game.edit((draft) => void (draft.runePools.p1.energy = 1));
  game.play(jinx.id);
  let picks = 0;
  let target: CardInstanceId | undefined;
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") {
      picks += 1;
      if (decision.options.includes(enemy!)) {
        throw new Error("The enemy unit was offered as a friendly target");
      }
      if (picks === 1) return [motherId!, spellId!];
      target = decision.options[0] as CardInstanceId;
      return [target];
    }
    if (decision.kind === "yesNo") return answerPay;
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  return { game, friendly, enemy, target };
}

describe("Mask Mother: When you discard me, you may pay [1] to give a friendly unit +2 Might this turn.", () => {
  it("is registered with the trash discard trigger and the optional cost", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Mask Mother")).toBe(true);
    expect(CARD_SCRIPTS["Mask Mother"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      zone: "trash",
      trigger: { event: "discarded", filter: { self: true } },
      optional: true,
      cost: { energy: 1 },
    });
  });

  it("pays 1 Energy to give a chosen friendly unit +2 Might this turn", () => {
    const { game, enemy, target } = discardMother(true, true);
    expect(namedIn(game, "p1", "trash", mother.id)).toHaveLength(1);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(target).toBeDefined();
    expect(mightOf(game, target!)).toBe(
      (game.defs[game.state.cards[target!]!.defId]!.might ?? 0) + 2,
    );
    expect(mightOf(game, enemy!)).toBe(2);
  });

  it("declining leaves the Energy and Might unchanged", () => {
    const { game, enemy } = discardMother(false, true);
    expect(game.state.runePools.p1.energy).toBe(1);
    expect(mightOf(game, enemy!)).toBe(2);
    const unit = game.state.players.p1.base.find((id) => game.state.cards[id]!.defId === poro.id);
    expect(mightOf(game, unit!)).toBe(2);
  });

  it("can be declined when there is no friendly unit to pump", () => {
    const { game } = discardMother(false, false);
    expect(namedIn(game, "p1", "trash", mother.id)).toHaveLength(1);
    expect(game.state.runePools.p1.energy).toBe(1);
  });
});
