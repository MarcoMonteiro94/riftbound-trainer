import type { KnownViolation } from "../../../scripts/play/property";

/** Violações já registradas como issue: aparecem como anotação em vez de derrubar a suíte. */
export const KNOWN: readonly KnownViolation[] = [
  { kind: "click-blocked", detail: /Auto pay for Block/, issue: 790 },
  // #1308: a barra flutuante de Play (data-testid="play-action") cobre o toggle Resolve
  // triggers automatically; o ícone svg sobe para o botão da barra no nameOf.
  {
    kind: "covered",
    detail:
      /^input\[\?\] is covered by button\[(?:Confirm play|Choose runes|View card|Hide card|Equip|Cancel)\] \(0\/49 points reach it, at 88,808\)/,
    issue: 1308,
  },
  // #1336: no monitor largo os botões Recycle sobem sobre a área do battlefield e a lista de
  // unidades de lá fica por cima deles ao escolher runas.
  {
    kind: "covered",
    detail: /^button\[Recycle [^\]]*Rune[^\]]*\] is covered by ul\[[^\]]*units at [^\]]*\]/,
    issue: 1336,
  },
  // #1309: o Decision cobre um alvo Choose ... do board (runas no celular deitado, Equipment).
  {
    kind: "covered",
    detail:
      /^button\[Choose .+\] is covered by (?:span\[[^\]]*Rune|button\[(?:Hide list|[^\]]*\(at )[^\]]*\]|p\[0 of up to \d+ chosen\])/,
    issue: 1309,
  },
];
