import type { KnownViolation } from "../../../scripts/play/property";

/** Violações já registradas como issue: aparecem como anotação em vez de derrubar a suíte. */
export const KNOWN: readonly KnownViolation[] = [
  { kind: "click-blocked", detail: /Auto pay for Block/, issue: 790 },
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
