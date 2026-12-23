/**
 * Filtros de efeitos contínuos por tipo de operação (#1313).
 *
 * `activeEffects`/`allEffects` sempre podem derivar todos os passivos do
 * estado. Muitas leituras só perguntam por uma família de operações (Might,
 * palavras-chave, custo, restrição...), e derivar todos os passivos a cada
 * pergunta faz o custo da leitura crescer com o tabuleiro inteiro. Um filtro
 * deixa `derivePassives` pular os passivos que não produzem nenhuma operação
 * pedida, inclusive antes de avaliar a condição deles.
 *
 * Os dois operadores de concessão de habilidade são sempre aceitos: um passivo
 * com `grantAbility`/`grantActivatedAbilities` pode produzir o efeito pedido
 * em outra passagem da derivação (e esses passivos são poucos).
 */

export interface EffectOpFilter {
  /** Identidade estável para o cache e para chaves de cache. */
  readonly key: string;
  readonly accepts: (kind: string) => boolean;
}

const IMPLIED = ["grantAbility", "grantActivatedAbilities"] as const;

export function effectOpFilter(name: string, kinds: readonly string[]): EffectOpFilter {
  const accepted = new Set<string>([...kinds, ...IMPLIED]);
  const key = `${name}:${[...accepted].sort().join(",")}`;
  return Object.freeze({
    key,
    accepts: (kind: string) => accepted.has(kind),
  });
}

export const KEYWORD_EFFECTS = effectOpFilter("keywords", ["grantKeyword", "removeKeyword"]);
export const TAG_EFFECTS = effectOpFilter("tags", ["grantTag", "removeTag"]);
export const MIGHT_EFFECTS = effectOpFilter("might", ["setBaseMight", "unitGear", "modifyMight"]);
export const COST_EFFECTS = effectOpFilter("cost", ["modifyCost", "grantKeyword", "removeKeyword"]);
export const RESTRICTION_EFFECTS = effectOpFilter("restriction", ["restriction"]);
export const SUPPRESS_TRIGGER_EFFECTS = effectOpFilter("suppressTrigger", ["suppressTrigger"]);
export const ASSIGNED_LAST_EFFECTS = effectOpFilter("assignedLast", ["assignedLast"]);
export const IGNORE_TANK_EFFECTS = effectOpFilter("ignoreTank", ["ignoreTank"]);
export const ANY_DAMAGE_KILLS_EFFECTS = effectOpFilter("anyDamageKills", ["anyDamageKills"]);
export const CHANNEL_LIMIT_EFFECTS = effectOpFilter("channelLimit", ["channelLimit"]);
export const VICTORY_SCORE_EFFECTS = effectOpFilter("victoryScore", ["victoryScore"]);
export const BONUS_DAMAGE_EFFECTS = effectOpFilter("bonusDamage", ["bonusDamage"]);
export const SKIP_PHASE_EFFECTS = effectOpFilter("skipPhase", ["skipPhase"]);
export const REPLACE_TRASH_EFFECTS = effectOpFilter("replaceTrash", ["replaceTrash"]);
export const HIDE_COST_EFFECTS = effectOpFilter("hideCost", ["hideCost"]);
export const HIDE_LIMIT_EFFECTS = effectOpFilter("hideLimit", ["hideLimit"]);
export const PERMISSION_EFFECTS = effectOpFilter("permission", ["permission"]);
export const PAID_LOCATION_EFFECTS = effectOpFilter("paidLocation", [
  "permission",
  "modifyCost",
  "grantKeyword",
  "removeKeyword",
  "restriction",
]);
export const ADDITIONAL_TRIGGER_EFFECTS = effectOpFilter("additionalTrigger", [
  "additionalTrigger",
]);
export const TRIGGER_EFFECTS = effectOpFilter("triggers", [
  "additionalTrigger",
  "equateScoreMethods",
  "grantAbility",
  "grantKeyword",
  "removeKeyword",
]);
export const STANDARD_MOVE_EFFECTS = effectOpFilter("standardMove", [
  "restriction",
  "standardMoveCost",
]);
export const STANDARD_MOVE_COST_EFFECTS = effectOpFilter("standardMoveCost", ["standardMoveCost"]);
export const ACTIVATED_ABILITY_EFFECTS = effectOpFilter("activatedAbility", [
  "grantAbility",
  "grantActivatedAbilities",
  "grantKeyword",
  "removeKeyword",
]);
export const LOCAL_REPLACEMENT_EFFECTS = effectOpFilter("keywordReplacements", [
  "grantKeyword",
  "removeKeyword",
]);
export const GRANT_ABILITY_EFFECTS = effectOpFilter("grantAbility", ["grantAbility"]);
export const UNTARGETABLE_EFFECTS = effectOpFilter("untargetable", ["untargetable"]);
export const EVALUATE_EFFECTS = effectOpFilter("evaluate", [
  "grantKeyword",
  "removeKeyword",
  "grantTag",
  "removeTag",
  "setBaseMight",
  "unitGear",
  "modifyMight",
  "untargetable",
]);
export const BONUS_ADD_EFFECTS = effectOpFilter("bonusAdd", ["bonusAdd"]);
