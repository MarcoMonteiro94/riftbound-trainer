import type { KnownViolation } from "../../../scripts/play/property";

/** Violações já registradas como issue: aparecem como anotação em vez de derrubar a suíte. */
export const KNOWN: readonly KnownViolation[] = [
  { kind: "click-blocked", detail: /Auto pay for Block/, issue: 790 },
  // #1308: a barra flutuante de Play (data-testid="play-action") cobre o toggle Resolve
  // triggers automatically no rodapé dos celulares em retrato.
  {
    kind: "covered",
    detail: /^input\[\?\] is covered by play-action > .+ \(\d+\/49 points reach it, at 88,808\)/,
    issue: 1308,
  },
  // #1308: a mesma barra flutuante cobre também Resolve, Pass/Pass Focus e End Turn.
  {
    kind: "covered",
    detail: /^button\[(?:Resolve|Pass|Pass Focus|End Turn)\] is covered by play-action > /,
    issue: 1308,
  },
  // #1336: no monitor largo os botões Recycle sobem sobre a área do battlefield e a lista de
  // unidades de lá fica por cima deles ao escolher runas.
  {
    kind: "covered",
    detail: /^button\[Recycle [^\]]*Rune[^\]]*\] is covered by ul\[[^\]]*units at [^\]]*\]/,
    issue: 1336,
  },
  // #1341: no celular deitado uma unidade some no leque de 6 do mesmo battlefield e o alvo
  // Choose dela fica 0/49 sob a imagem de outra unidade do mesmo leque.
  {
    kind: "covered",
    detail:
      /^button\[Choose [^\]]*, unit, [^\]]*\] is covered by img\[\?\] \(0\/49 points reach it, at \d+,\d+\)/,
    issue: 1341,
  },
  // #1342: no celular uma unidade com 3+ Equipment fica inteira (0/49) sob as etiquetas da
  // própria unidade.
  {
    kind: "covered",
    detail:
      /^button\[View [^\]]* with (?:[^,\]]+, ){2,}[^,\]]+ attached\] is covered by (?:span|button)\[[^\]]*\] \(0\/49 points reach it, at \d+,\d+\)/,
    issue: 1342,
  },
  // #1343: no celular deitado o aviso transitório da jogada do bot (log-toast) cobre o
  // View/Choose de uma unidade.
  {
    kind: "covered",
    detail: /^button\[(?:View|Choose) [^\]]*, unit, [^\]]*\] is covered by button\[Bot [^\]]+\]/,
    issue: 1343,
  },
  // #1309: o Decision cobre um alvo Choose ... do board (runas no celular deitado, Equipment).
  {
    kind: "covered",
    detail:
      /^button\[Choose .+\] is covered by (?:span\[[^\]]*Rune|button\[(?:Hide list|[^\]]*\(at )[^\]]*\]|p\[0 of up to \d+ chosen\])/,
    issue: 1309,
  },
];
