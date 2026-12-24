/** O link compartilhado (#1471) volta para a home, não para o histórico. */
export function backLabel(backHref: string): string {
  return backHref === "/" ? "Back to home" : "Back to matches";
}
