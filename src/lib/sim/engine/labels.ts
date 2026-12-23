/**
 * Labels for repeated names (#1414): the same name twice reads "#1", "#2" in
 * list order, and a unique one stays plain. Shared by the replacement order
 * options and the replacement question's target.
 */
export function numberedNames(names: readonly (string | null)[]): (string | null)[] {
  const totals = new Map<string, number>();
  for (const name of names) {
    if (name !== null) totals.set(name, (totals.get(name) ?? 0) + 1);
  }
  const seen = new Map<string, number>();
  return names.map((name) => {
    if (name === null) return null;
    const nth = (seen.get(name) ?? 0) + 1;
    seen.set(name, nth);
    return (totals.get(name) ?? 0) > 1 ? `${name} #${nth}` : name;
  });
}
