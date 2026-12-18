import type { CardDefinitionMap, CardInstanceId, GameState } from "../types";
import type { Ability, ActivatedAbility, TriggeredAbility } from "./ability";
import { isDynamicAmount } from "./amount";
import type { KeywordInstance } from "./keyword";

export function equipAbilities(keywords: readonly KeywordInstance[]): ActivatedAbility[] {
  return keywords
    .filter(
      ({ id, value }) => id === "equip" && typeof value === "object" && !isDynamicAmount(value),
    )
    .map((keyword, index) => ({
      id: `kw:equip:${index}`,
      kind: "activated",
      cost: keyword.value as ActivatedAbility["cost"],
      ...(keyword.alternativeCosts === undefined
        ? {}
        : { alternativeCosts: [...keyword.alternativeCosts] }),
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "attach", card: "self", to: { bound: "unit" } },
        ],
      },
    }));
}

/** Latest copied Effect Text on `id` (Svellsongur), if any. */
function copiedTextOf(state: GameState, id: CardInstanceId): readonly Ability[] | undefined {
  let latest: { readonly timestamp: number; readonly abilities: readonly Ability[] } | undefined;
  for (const effect of state.effects) {
    if (effect.target !== id || effect.op.kind !== "copyText") continue;
    if (latest === undefined || effect.timestamp > latest.timestamp) {
      latest = { timestamp: effect.timestamp, abilities: effect.op.abilities };
    }
  }
  return latest?.abilities;
}

/** 435.1.c: the Top-Most Card supplies the source and controller of these abilities. */
export function attachedAbilities(
  state: GameState,
  defs: CardDefinitionMap,
  id: CardInstanceId,
): Ability[] {
  return (state.cards[id]?.attachments ?? []).flatMap((attachment) => {
    const card = state.cards[attachment];
    if (card?.attachedTo !== id) return [];
    const def = Object.hasOwn(defs, card.defId) ? defs[card.defId] : undefined;
    const text = copiedTextOf(state, attachment) ?? def?.effectText ?? [];
    return text.map((ability) => ({
      ...ability,
      id: `kw:effectText:${attachment}:${ability.id}`,
      linkSource: attachment,
    }));
  });
}

/** 819.1.d and 821.1.c: Play Effects of Equipment keywords. */
export function equipmentPlayEffects(keywords: readonly KeywordInstance[]): TriggeredAbility[] {
  return keywords
    .filter(({ id }) => id === "quickDraw" || id === "weaponmaster")
    .map((keyword, index) => ({
      id: `kw:${keyword.id}:${index}`,
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps:
          keyword.id === "quickDraw"
            ? [
                {
                  kind: "choose",
                  filter: { type: "unit", controller: "friendly" },
                  count: { exact: 1 },
                  bind: "unit",
                },
                { kind: "attach", card: "self", to: { bound: "unit" } },
              ]
            : [
                {
                  kind: "choose",
                  filter: { zone: "board", tags: ["Equipment"], controller: "friendly" },
                  count: { upTo: 1 },
                  bind: "equipment",
                  payableEquip: true,
                },
                { kind: "weaponmaster", card: { bound: "equipment" } },
              ],
      },
    }));
}
