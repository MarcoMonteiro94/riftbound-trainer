import type { KnownViolation } from "../../../scripts/play/property";

/** Violações já registradas como issue: aparecem como anotação em vez de derrubar a suíte. */
export const KNOWN: readonly KnownViolation[] = [
  { kind: "click-blocked", detail: /Auto pay for Block/, issue: 790 },
  // #1297: unidade no battlefield com habilidade ativada fica com pointer-events: none porque o
  // AbilityCard embrulha o botão num .abilityHost; o clique passa para a ul/etiqueta de Gear.
  {
    kind: "covered",
    detail: /^button\[Abilities of .*\] is covered by (?!button\[(?:Play here|Move here))/,
    issue: 1297,
  },
];
