import { describe, expect, it } from "vitest";
import { TOKEN_DEFINITIONS } from "@/lib/sim/cards/tokens";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";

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
  "Falling Star:second": "388.1.a Do this twice (#1390)",
  "Icathian Rain:t2": "388.1.a Do this 6 times (same model as #1390)",
  "Icathian Rain:t3": "388.1.a Do this 6 times",
  "Icathian Rain:t4": "388.1.a Do this 6 times",
  "Icathian Rain:t5": "388.1.a Do this 6 times",
  "Icathian Rain:t6": "388.1.a Do this 6 times",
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
