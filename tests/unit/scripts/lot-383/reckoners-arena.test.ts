import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, hashState, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  resolveAll,
  settle,
  type Game,
} from "../lot-317/helpers";

const arena = free("Reckoner's Arena");
const kaisa = free("Kai'Sa - Survivor");
const scorch = free("Scorchclaw");
const adaptatron = free("Adaptatron");
const ahri = free("Ahri - Alluring");
const seal = def("Seal of Focus");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(arena, kaisa, scorch, adaptatron, ahri, seal, sergeant, gust);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);

function putAt(game: Game, index: 0 | 1, ids: readonly CardInstanceId[]) {
  game.edit((draft) => {
    for (const side of ["p1", "p2"] as const) {
      draft.players[side].base = draft.players[side].base.filter((id) => !ids.includes(id));
    }
    draft.battlefields[index]!.units.push(...ids);
  });
}

/**
 * p1 controls Reckoner's Arena at battlefield 0 and holds it at the start of
 * p1's next turn. Returns what each player had right before that turn (during
 * p2's turn), so the Draw Phase's 1 card is accounted separately.
 */
function holdHere(
  units: readonly { defId: string; seat: "p1" | "p2" }[],
  extra?: (game: Game) => void,
) {
  const game = makeGame(
    {
      p1: { mainDeck: Array<string>(6).fill(gust.id) },
      p2: { mainDeck: Array<string>(6).fill(gust.id) },
    },
    defs,
  );
  becomeField(game, 0, "Reckoner's Arena", "p1");
  const ids = units.map(({ defId, seat }) => {
    const card = def(defId);
    game.edit((draft) => {
      const id = `forged-${draft.nextInstance}`;
      draft.nextInstance += 1;
      draft.cards[id as CardInstanceId] = {
        id: id as CardInstanceId,
        defId: card.id,
        owner: seat,
        controller: seat,
        exhausted: false,
        damage: 0,
        damageBy: {},
        lastDamage: null,
      };
      draft.players[seat].base.push(id as CardInstanceId);
    });
    return Object.keys(game.state.cards).find(
      (key) => game.state.cards[key as CardInstanceId]!.defId === card.id,
    ) as CardInstanceId;
  });
  putAt(game, 0, ids);
  extra?.(game);
  game.apply({ type: "endTurn", seat: "p1" });
  settle(game);
  const before = {
    p1: { hand: game.state.players.p1.hand.length, xp: game.state.players.p1.xp ?? 0 },
    p2: { hand: game.state.players.p2.hand.length, xp: game.state.players.p2.xp ?? 0 },
  };
  game.apply({ type: "endTurn", seat: "p2" });
  settle(game);
  return { game, before, ids };
}

function drive(game: Game, answer: boolean) {
  for (let guard = 0; guard < 60; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "yesNo") game.decide(answer);
      else if (decision.kind === "chooseObjects" && answer) {
        const options = decision.options as readonly CardInstanceId[];
        const params = decision.params as { min?: number; max?: number } | undefined;
        game.decide(options.slice(0, Math.max(params?.min ?? 0, Math.min(params?.max ?? 1, 1))));
      } else if (decision.kind === "chooseObjects") game.decide([]);
      else if (decision.kind === "orderItems") game.decide([...(decision.options as string[])]);
      else throw new Error(`Unexpected decision ${decision.kind}`);
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    return;
  }
  throw new Error("The game did not settle");
}

describe("Reckoner's Arena: When you hold here, activate the conquer effects of units here.", () => {
  it("is registered with the hold trigger and activateConquer step", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Reckoner's Arena")).toBe(true);
    expect(CARD_SCRIPTS["Reckoner's Arena"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "scored", method: "hold", player: "you", here: true },
      effect: { kind: "activateConquer", units: { type: "unit", location: "here" } },
    });
  });

  it("activates a unit's Conquer Effect on the Hold: Kai'Sa draws 1 for its controller", () => {
    const { game, before } = holdHere([{ defId: "Kai'Sa - Survivor", seat: "p1" }]);
    if (game.state.pendingDecision !== null) drive(game, true);
    resolveAll(game);
    const extra = game.state.players.p1.hand.length - before.p1.hand - 1;
    expect(extra).toBe(1);
    expect(game.state.players.p2.hand.length - before.p2.hand).toBe(0);
  });

  it("activates Hunt as another Conquer Effect: the holder gets both the Hold and the activated Conquer", () => {
    const { game } = holdHere([{ defId: "Scorchclaw", seat: "p1" }]);
    if (game.state.pendingDecision !== null) drive(game, true);
    resolveAll(game);
    // Hunt is a Conquer and a Hold Effect: 2 XP for the Hold, 2 more from the activation.
    expect(game.state.players.p1.xp).toBe(4);
  });

  it("activates the Conquer Effect of an enemy unit here for its controller", () => {
    const { game } = holdHere([
      { defId: "Scorchclaw", seat: "p2" },
      { defId: "Vanguard Sergeant", seat: "p1" },
    ]);
    if (game.state.pendingDecision !== null) drive(game, true);
    resolveAll(game);
    expect(game.state.players.p2.xp).toBe(2);
    expect(game.state.players.p1.xp ?? 0).toBe(0);
  });

  it("does not activate a Hold Effect of a unit here: only its Conquer Effect", () => {
    const { game } = holdHere([{ defId: "Ahri - Alluring", seat: "p1" }]);
    if (game.state.pendingDecision !== null) drive(game, true);
    resolveAll(game);
    // The Hold's own point plus Ahri's Hold Effect, not a second activation of it.
    expect(game.state.players.p1.points).toBe(2);
  });

  it("does not activate units outside this battlefield (base or the other battlefield)", () => {
    const game = makeGame(
      {
        p1: {
          base: [scorch.id, scorch.id, scorch.id],
          mainDeck: Array<string>(6).fill(gust.id),
        },
        p2: { mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs,
    );
    becomeField(game, 0, "Reckoner's Arena", "p1");
    const [here, inBase, elsewhere] = namedIn(game, "p1", "base", scorch.id);
    putAt(game, 0, [here!]);
    game.edit((draft) => {
      draft.players.p1.base = draft.players.p1.base.filter(
        (id) => id !== inBase && id !== elsewhere,
      );
      draft.players.p1.base.push(inBase!);
      draft.battlefields[1]!.units.push(elsewhere!);
      draft.battlefields[1]!.controller = "p2";
    });
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    settle(game);
    if (game.state.pendingDecision !== null) drive(game, true);
    resolveAll(game);
    // Only the unit here gets Hunt on the Hold and on the activated Conquer: 4 XP.
    expect(game.state.players.p1.xp).toBe(4);
  });

  it("keeps the May of an activated Conquer Effect: accepting kills the gear and buffs the unit", () => {
    const sealId = { value: null as CardInstanceId | null };
    const { game, ids } = holdHere([{ defId: "Adaptatron", seat: "p1" }], (g) => {
      g.edit((draft) => {
        const id = `forged-${draft.nextInstance}`;
        draft.nextInstance += 1;
        draft.cards[id as CardInstanceId] = {
          id: id as CardInstanceId,
          defId: seal.id,
          owner: "p2",
          controller: "p2",
          exhausted: false,
          damage: 0,
          damageBy: {},
          lastDamage: null,
        };
        draft.players.p2.base.push(id as CardInstanceId);
        sealId.value = id as CardInstanceId;
      });
    });
    drive(game, true);
    expect(game.state.cards[sealId.value!]).toBeUndefined();
    expect(mightOf(game, ids[0]!)).toBe(4);
  });

  it("keeps the May of an activated Conquer Effect: declining leaves the gear and the unit", () => {
    const sealId = { value: null as CardInstanceId | null };
    const { game, ids } = holdHere([{ defId: "Adaptatron", seat: "p1" }], (g) => {
      g.edit((draft) => {
        const id = `forged-${draft.nextInstance}`;
        draft.nextInstance += 1;
        draft.cards[id as CardInstanceId] = {
          id: id as CardInstanceId,
          defId: seal.id,
          owner: "p1",
          controller: "p1",
          exhausted: false,
          damage: 0,
          damageBy: {},
          lastDamage: null,
        };
        draft.players.p1.base.push(id as CardInstanceId);
        sealId.value = id as CardInstanceId;
      });
    });
    drive(game, false);
    expect(game.state.cards[sealId.value!]).toBeDefined();
    expect(mightOf(game, ids[0]!)).toBe(3);
  });

  it("does nothing and does not fail with no unit here", () => {
    const { game, before } = holdHere([]);
    if (game.state.pendingDecision !== null) drive(game, true);
    resolveAll(game);
    expect(game.state.players.p1.xp ?? 0).toBe(before.p1.xp);
    expect(game.state.players.p1.hand.length - before.p1.hand).toBe(1);
  });

  it("replays deterministically", () => {
    const run = () => {
      const { game } = holdHere([
        { defId: "Kai'Sa - Survivor", seat: "p1" },
        { defId: "Scorchclaw", seat: "p1" },
      ]);
      if (game.state.pendingDecision !== null) drive(game, true);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
