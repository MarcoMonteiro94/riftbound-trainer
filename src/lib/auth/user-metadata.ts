/** Nome de exibição vindo de `user_metadata` (e-mail/senha ou OAuth Google). */

const DISPLAY_NAME_KEYS = ["display_name", "full_name", "name"] as const;

export function displayNameFromMetadata(metadata: unknown): string | null {
  if (typeof metadata !== "object" || metadata === null) return null;
  const record = metadata as Record<string, unknown>;
  for (const key of DISPLAY_NAME_KEYS) {
    const value = record[key];
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed !== "") return trimmed;
    }
  }
  return null;
}

/** Nome de exibição do jogador logado: profile > metadata > prefixo do e-mail > Player. */
export function displayNameForAccount(input: {
  readonly profileName?: string | null;
  readonly userName?: string | null;
  readonly email?: string | null;
}): string {
  const candidates = [input.profileName, input.userName, input.email?.split("@")[0]];
  for (const candidate of candidates) {
    const trimmed = candidate?.trim();
    if (trimmed !== undefined && trimmed !== "") return trimmed;
  }
  return "Player";
}
