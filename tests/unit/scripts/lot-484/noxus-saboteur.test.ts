import { describe, expect, it } from "vitest";
import { legalIntents } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, placeAt, rejectionOf, type Game } from "./helpers";

const saboteur = free("Noxus Saboteur");
const hidden = {
  ...free("Daring Poro"),
  id: "hiddenProbe",
  name: "Hidden Probe",
  might: 2,
  keywords: [{ id: "hidden" as const }],
};
const defs = defsOf(saboteur, hidden);

function p2Hides(options: { saboteurAtField?: boolean } = {}) {
  const game = makeGame(
    {
      p1: { base: [saboteur.id] },
      p2: { hand: [hidden.id] },
    },
    defs,
  );
  const [saboteurId] = namedIn(game, "p1", "base", saboteur.id);
  const [hiddenId] = namedIn(game, "p2", "hand", hidden.id);
  if (options.saboteurAtField !== false) placeAt(game, 0, "p2", [saboteurId!]);
  else {
    game.edit((draft) => {
      draft.battlefields[0]!.controller = "p2";
    });
  }
  game.edit((draft) => {
    draft.turn.turnPlayer = "p2";
    draft.chain.priority = "p2";
    draft.runePools.p2.universal = 1;
  });
  game.apply({
    type: "hide",
    seat: "p2",
    cardId: hiddenId!,
    battlefieldId: game.state.battlefields[0]!.card,
  });
  return { game, saboteurId: saboteurId!, hiddenId: hiddenId! };
}

function nextTurnForP2(game: Game) {
  game.edit((draft) => {
    draft.turn.number = 3;
    draft.turn.turnPlayer = "p2";
    draft.chain.priority = "p2";
  });
}

describe("Noxus Saboteur: Your opponents' [Hidden] cards can't be revealed here.", () => {
  it("is registered with the local revealHidden restriction", () => {
    expect(CARD_SCRIPTS["Noxus Saboteur"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [
        {
          affects: { player: "opponent" },
          op: { kind: "restriction", action: "revealHidden", at: "here" },
        },
      ],
    });
  });

  it("rejects playing the opponent's Hidden card here and offers no legal play", () => {
    const { game } = p2Hides();
    const played = game.state.battlefields[0]!.facedown!;
    nextTurnForP2(game);
    expect(
      rejectionOf(() => game.apply({ type: "playCard", seat: "p2", cardId: played })).code,
    ).toBe("restricted");
    expect(
      legalIntents(game.state, "p2", game.defs).some(
        (intent) => intent.type === "playCard" && intent.cardId === played,
      ),
    ).toBe(false);
  });

  it("allows revealing the Hidden card once the Saboteur leaves the battlefield", () => {
    const { game, saboteurId } = p2Hides();
    const played = game.state.battlefields[0]!.facedown!;
    nextTurnForP2(game);
    game.edit((draft) => {
      draft.battlefields[0]!.units = draft.battlefields[0]!.units.filter((id) => id !== saboteurId);
      draft.players.p1.base.push(saboteurId);
    });
    game.apply({ type: "playCard", seat: "p2", cardId: played });
    expect(game.state.battlefields[0]!.facedown).toBeNull();
  });

  it("does not block an opponent's Hidden card when the Saboteur is at a Base", () => {
    const { game } = p2Hides({ saboteurAtField: false });
    const played = game.state.battlefields[0]!.facedown!;
    nextTurnForP2(game);
    game.apply({ type: "playCard", seat: "p2", cardId: played });
    expect(game.state.battlefields[0]!.facedown).toBeNull();
  });

  it("does not block its own controller's Hidden card at the same battlefield", () => {
    const game = makeGame({ p1: { base: [saboteur.id], hand: [hidden.id] } }, defs);
    const [saboteurId] = namedIn(game, "p1", "base", saboteur.id);
    const [hiddenId] = namedIn(game, "p1", "hand", hidden.id);
    placeAt(game, 0, "p1", [saboteurId!]);
    game.edit((draft) => {
      draft.runePools.p1.universal = 1;
    });
    game.apply({
      type: "hide",
      seat: "p1",
      cardId: hiddenId!,
      battlefieldId: game.state.battlefields[0]!.card,
    });
    const played = game.state.battlefields[0]!.facedown!;
    game.edit((draft) => {
      draft.turn.number = 3;
      draft.chain.priority = "p1";
    });
    game.apply({ type: "playCard", seat: "p1", cardId: played });
    expect(game.state.battlefields[0]!.facedown).toBeNull();
  });
});
