import { describe, expect, it } from "vitest";
import type { CardInstanceId, Seat } from "@/lib/sim/engine";
import { TOKEN_DEFINITIONS } from "@/lib/sim/cards/tokens";
import {
  defsOf,
  driveWith,
  free,
  makeGame,
  mightOf,
  namedIn,
  placeAt,
  setPool,
  type Game,
} from "./lot-337/helpers";

/**
 * #652: um token que morre deixa de existir (186.1), então o id vinculado por `kill`
 * não aponta mais para nenhum objeto. `controllerOf`/`ownerOf` e `mightOf` de um bind
 * assim precisam ler o que o token era (`lookBack` do `unitKilled`), não lançar.
 */

const offer = free("An Offer You Can't Refuse");
const grip = free("Deathgrip");
const hook = free("Baited Hook");
const heedless = free("Heedless Resurrection");
const disintegrate = free("Disintegrate");
const alpha = free("Alpha Strike");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(offer, grip, hook, heedless, disintegrate, alpha, poro, sergeant, gust);

let tokenSeq = 0;
/** Puts a token of `name` (a gear or unit token definition) in `seat`'s Base, controlled by `controller`. */
function addToken(
  game: Game,
  name: keyof typeof TOKEN_DEFINITIONS,
  owner: Seat,
  controller: Seat = owner,
): CardInstanceId {
  const id = `tok-652-${(tokenSeq += 1)}` as CardInstanceId;
  game.edit((draft) => {
    draft.cards[id] = {
      id,
      defId: `token:${name}`,
      owner,
      controller,
      token: true,
      exhausted: false,
      damage: 0,
      damageBy: {},
      lastDamage: null,
      timestamp: draft.nextTimestamp++,
    };
    draft.players[controller].base.push(id);
  });
  return id;
}

/** Escolhe o token quando ele é opção; senão a primeira opção; sim para yesNo. */
const preferring =
  (token: CardInstanceId) => (decision: NonNullable<Game["state"]["pendingDecision"]>) => {
    if (decision.kind === "chooseObjects") {
      const options = decision.options as readonly CardInstanceId[];
      return [options.includes(token) ? token : options[0]!];
    }
    if (decision.kind === "orderItems") return decision.options as string[];
    return true;
  };

const gold = (game: Game, seat: Seat) => namedIn(game, seat, "base", "token:Gold");

describe("An Offer You Can't Refuse com um gear token (Gold) como alvo", () => {
  it.each(["p1", "p2"] as const)("o controlador %s do token recebe o Gold exausto", (seat) => {
    const game = makeGame({ p1: { hand: [offer.id] } }, defs);
    const target = addToken(game, "Gold", seat);
    game.play(offer.id);
    driveWith(game, preferring(target));
    expect(game.state.cards[target]).toBeUndefined();
    // O Gold alvo morreu; sobra só o novo, exausto, na Base de quem controlava o token.
    const received = gold(game, seat);
    expect(received).toHaveLength(1);
    expect(game.state.cards[received[0]!]).toMatchObject({ token: true, exhausted: true });
    expect(gold(game, seat === "p1" ? "p2" : "p1")).toHaveLength(0);
  });

  it("um token de gear cujo dono difere do controlador entrega o Gold ao controlador", () => {
    const game = makeGame({ p1: { hand: [offer.id] } }, defs);
    const target = addToken(game, "Gold", "p1", "p2");
    game.play(offer.id);
    driveWith(game, preferring(target));
    expect(gold(game, "p2")).toHaveLength(1);
    expect(gold(game, "p1")).toHaveLength(0);
  });
});

describe("scripts com bind de kill e leitura do objeto morto, alvo token", () => {
  it("Deathgrip: mata um Recruit amigo e transfere o Might dele", () => {
    const game = makeGame(
      { p1: { hand: [grip.id], base: [sergeant.id], mainDeck: [gust.id, gust.id] } },
      defs,
    );
    const recruit = addToken(game, "Recruit", "p1");
    const [other] = namedIn(game, "p1", "base", sergeant.id);
    const before = mightOf(game, other!);
    game.play(grip.id);
    driveWith(game, preferring(recruit));
    expect(game.state.cards[recruit]).toBeUndefined();
    expect(mightOf(game, other!)).toBe(before + 1);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });

  it("Baited Hook: mata um Recruit amigo e lê o Might dele para o limite", () => {
    const game = makeGame(
      {
        p1: {
          hand: [hook.id],
          mainDeck: [poro.id, sergeant.id, poro.id, poro.id, poro.id],
        },
      },
      defs,
    );
    game.play(hook.id);
    driveWith(game, (decision) =>
      decision.kind === "orderItems" ? (decision.options as string[]) : true,
    );
    const hookId = namedIn(game, "p1", "base", hook.id)[0]!;
    const recruit = addToken(game, "Recruit", "p1");
    setPool(game, 1, { order: 1 });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: hookId,
      abilityId: "killLookPlay",
    });
    driveWith(game, preferring(recruit));
    expect(game.state.cards[recruit]).toBeUndefined();
  });

  it("Heedless Resurrection: paga o custo adicional matando um Recruit", () => {
    const game = makeGame({ p1: { hand: [heedless.id, poro.id] } }, defs);
    const [inHand] = namedIn(game, "p1", "hand", poro.id);
    game.edit((draft) => {
      const player = draft.players.p1;
      player.hand = player.hand.filter((id) => id !== inHand);
      player.trash.push(inHand!);
    });
    const recruit = addToken(game, "Recruit", "p1");
    game.play(heedless.id);
    driveWith(game, preferring(recruit));
    expect(game.state.cards[recruit]).toBeUndefined();
  });

  it("Disintegrate: dano letal num Recruit em battlefield não lança e compra 1", () => {
    const game = makeGame({ p1: { hand: [disintegrate.id], mainDeck: [gust.id, gust.id] } }, defs);
    const recruit = addToken(game, "Recruit", "p2");
    placeAt(game, 0, "p2", [recruit]);
    setPool(game, 3, { fury: 1 });
    game.play(disintegrate.id);
    driveWith(game, preferring(recruit));
    expect(game.state.cards[recruit]).toBeUndefined();
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });

  it("Alpha Strike: mata um Recruit inimigo em battlefield e ganha XP sem lançar", () => {
    const game = makeGame({ p1: { hand: [alpha.id], base: [sergeant.id] } }, defs);
    const recruit = addToken(game, "Recruit", "p2");
    placeAt(game, 0, "p2", [recruit]);
    setPool(game, 3, { calm: 1 });
    game.play(alpha.id);
    driveWith(game, preferring(recruit));
    expect(game.state.cards[recruit]).toBeUndefined();
  });
});
