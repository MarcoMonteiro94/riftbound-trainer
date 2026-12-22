import type { KnownViolation } from "../../../scripts/play/property";

/** Violações já registradas como issue: aparecem como anotação em vez de derrubar a suíte. */
export const KNOWN: readonly KnownViolation[] = [
  { kind: "click-blocked", detail: /Auto pay for Block/, issue: 790 },
  // #1291: as etiquetas de Equipment cobrem o centro da unidade e bloqueiam o clique nela.
  { kind: "click-blocked", detail: /^".* with .+ attached": locator\.click: Timeout/, issue: 1291 },
  {
    kind: "covered",
    detail: /^button\[View .*with .* attached\] is covered by span\[/,
    issue: 1291,
  },
  // #1297: unidade no battlefield com habilidade ativada fica com pointer-events: none porque o
  // AbilityCard embrulha o botão num .abilityHost; o clique passa para a ul/etiqueta de Gear.
  {
    kind: "covered",
    detail:
      /^button\[Abilities of [^\]]+\] is covered by (?:ul\[[^\]]*units at [^\]]+\]|span\[[^\]]*gear[^\]]*attached[^\]]*\])/,
    issue: 1297,
  },
  // #1308: a barra flutuante de Confirm play cobre o toggle Resolve triggers automatically.
  {
    kind: "covered",
    detail: /^input\[\?\] is covered by button\[Confirm play\]/,
    issue: 1308,
  },
  // #1309: o Decision cobre um alvo Choose ... do board (runas no celular deitado, Equipment).
  {
    kind: "covered",
    detail:
      /^button\[Choose .+\] is covered by (?:span\[[^\]]*Rune|button\[(?:Hide list|[^\]]*\(at )[^\]]*\]|p\[0 of up to \d+ chosen\])/,
    issue: 1309,
  },
];
