/**
 * Nome do perfil no primeiro login OAuth (#1320): o Google manda `full_name`/
 * `name`; o trigger de signup criou o profile sem esse nome (vazio ou prefixo
 * do e-mail). Só preenche quando o nome ainda não foi escolhido.
 */

export function googleDisplayNameFromMetadata(metadata: unknown): string | null {
  if (typeof metadata !== "object" || metadata === null) return null;
  const record = metadata as Record<string, unknown>;
  for (const key of ["full_name", "name"] as const) {
    const value = record[key];
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed !== "") return trimmed;
    }
  }
  return null;
}

/** Vazio ou igual ao prefixo do e-mail (fallback automático do trigger) = ainda sem nome escolhido. */
export function isMissingDisplayName(
  displayName: string | null | undefined,
  email: string | null | undefined,
): boolean {
  const trimmed = displayName?.trim() ?? "";
  if (trimmed === "") return true;
  const local = email?.trim().split("@")[0]?.trim() ?? "";
  return local !== "" && trimmed.toLowerCase() === local.toLowerCase();
}
