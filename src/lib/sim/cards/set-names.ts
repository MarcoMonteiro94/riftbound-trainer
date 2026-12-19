/**
 * Nomes completos dos sets impressos. O catálogo guarda só o código da
 * Riftcodex (`OGN`); a UI mostra o nome. Código desconhecido volta como veio.
 */

export const SET_NAMES: Readonly<Record<string, string>> = {
  OGN: "Origins",
  OGS: "Proving Grounds",
  SFD: "Spiritforged",
  UNL: "Unleashed",
  VEN: "Vendetta",
  RAD: "Radiance",
  OPP: "Organized Play Promos",
  PR: "Promos",
  JDG: "Judge Promos",
  RWB: "Riftbound Worlds Bundle 2025",
  RFTB: "Riftbound Bundles",
  SGN: "Secret Garden",
  KDA: "Riftbound x K/DA: Couture Collection",
  GRFT: "Gift of the Rift Bundle",
  LGC: "Legacy",
};

export function setName(code: string): string {
  return SET_NAMES[code] ?? code;
}

/** "Origins (OGN)": the label of a set in a menu. */
export function setLabel(code: string): string {
  const name = SET_NAMES[code];
  return name ? `${name} (${code})` : code;
}
