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
