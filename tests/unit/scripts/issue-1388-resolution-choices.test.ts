import { describe, expect, it } from "vitest";
import { TOKEN_DEFINITIONS } from "@/lib/sim/cards/tokens";
import type { CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, dummy, free, makeGame, namedIn, setPool } from "./lot-487/helpers";

/**
 * #1388: um alvo (355.10) é escolhido quando a mágica ou habilidade entra na Chain
 * (355.5, 383.3, 403.2), não na resolução. Toda escolha na resolução precisa estar
 * aqui com a regra que a permite. Carta nova que falhe aqui: use um `choose` sem
 * `when` ou acrescente a exceção com a regra.
 */
const ALLOWED: Readonly<Record<string, string>> = {
  // 355.10.e: escolhido no todo ou em parte por outros jogadores.
  "Acceptable Losses:gear": "355.10.e each player",
  "Cataclysmic Duel:kept": "355.10.e each player",
  "Cull the Weak:unit": "355.10.e each player",
  "Whirlwind:unit": "355.10.e each player",
  "Divine Judgment:units": "355.10.e each player",
  "Divine Judgment:gear": "355.10.e each player",
  "Divine Judgment:runes": "355.10.e each player",
  "Divine Judgment:cards": "355.10.a hand is not public",
  "Safety Inspector:unit": "355.10.e each player / the opponent",
  "Atakhan:unit": "355.10.e the defender chooses",
  "King's Edict:unit": "355.10.e the opponent chooses",
  "Shard of Undoing:unit": "355.10.e the opponent chooses",
  "Call to Battle:theirUnit": "355.10.e the opponent chooses",
  "Angler Wyrm:unit": "355.10.e the opponent chooses",
  // 355.10.a: zona não pública.
  "Journey to the Freljord:found": "355.10.a collection",
  // 355.10.b: só restringe o destino de uma ação.
  "Temptation:destinationUnit": "355.10.b restriction on the destination",
  "Ava Achiever:battlefield": "355.10.d the battlefield of this combat",
  "Bard - Mercurial:openField": "355.10.b destination",
  "Explosimian:field": "355.10.b destination of the tokens",
  "Satchel Charge:field": "355.10.b destination of the token",
  "Ziggs - Explosive:field": "355.10.b destination of the token",
  "Thrill of the Hunt:battlefield": "355.10.b destination; its owner chooses",
  // 355.10.c.1: custo dentro da instrução, não é alvo.
  "Albus Ferros:spent": "355.10.c.1 spending buffs",
  "Overt Operation:spent": "355.10.c.1 spending buffs",
  "Ziggs - Explosive:gear": "355.10.c.1 kill a gear to give +2",
  // Errata: "This doesn't choose anything": não é alvo.
  "Sigil of the Storm:rune": "errata (#1405): picked on resolution, not a target",
  // Objeto que só existe depois de a resolução começar.
  "Chronobreak:unit": "order among the units it just banished",
  "Arise!:chosen": "tokens created by this resolution (#1390)",
  // Desvios conhecidos, fora desta issue.
  "Dragon's Rage:other": "needs the move destination at play time (355.4)",
  "Battle Preparations:runes": "friendly runes, chosen after the cost exhausts them",
  "Azir - Ascendant:equipment": "friendly Equipment, no Deflect",
};

function resolutionChoices(node: unknown, out: string[] = []): string[] {
  if (Array.isArray(node)) {
    for (const child of node) resolutionChoices(child, out);
  } else if (typeof node === "object" && node !== null) {
    const step = node as { kind?: unknown; when?: unknown; bind?: unknown };
    if (step.kind === "choose" && step.when === "resolution") out.push(String(step.bind));
    for (const value of Object.values(node)) resolutionChoices(value, out);
  }
  return out;
}

describe("#1388: choices made at resolution", () => {
  it("every one is listed with the rule that allows it", () => {
    const sources: [string, unknown][] = [
      ...Object.entries(CARD_SCRIPTS),
      ...Object.values(TOKEN_DEFINITIONS).map((card): [string, unknown] => [card.name, card]),
    ];
    const unlisted = sources.flatMap(([name, script]) =>
      resolutionChoices(script)
        .map((bind) => `${name}:${bind}`)
        .filter((key) => !Object.hasOwn(ALLOWED, key)),
    );
    expect(unlisted).toEqual([]);
  });
});

describe("#1388: Deflect on a spell's play-time targets", () => {
  it("Falling Star charges Deflect twice for the same unit chosen by both lines (809.1.c)", () => {
    const star = free("Falling Star");
    const shield: CardDefinition = {
      ...dummy("star-deflect", 10),
      keywords: [{ id: "deflect" }],
    };
    const game = makeGame(
      { p1: { hand: [star.id] }, p2: { base: [shield.id] } },
      defsOf(star, shield),
    );
    const [shieldId] = namedIn(game, "p2", "base", shield.id);
    setPool(game, 0, { fury: 2 });
    game.play(star.id);
    // One legal unit: both lines choose it while playing, and Deflect is added twice to the play's cost.
    const item = game.state.chain.items[0]!;
    expect(game.state.pendingDecision).toBeNull();
    expect(item.frame?.targets).toEqual({ first: [shieldId], second: [shieldId] });
    expect(item.paidCost).toEqual({ energy: 0, power: ["A", "A"] });
    expect(game.state.runePools.p1.power.fury).toBe(0);
    expect(game.state.cards[shieldId!]!.damage).toBe(0);
  });
});
