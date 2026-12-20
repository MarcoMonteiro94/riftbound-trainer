/** PWA colors from the dark/light tokens (theme-color meta and manifest). */
export const PWA_THEME_COLORS = { dark: "#0f171c", light: "#f5f1e8" } as const;

export interface SiteOriginInput {
  readonly configured?: string | null;
  readonly host?: string | null;
  readonly proto?: string | null;
  readonly port?: string | null;
}

function parseHttpOrigin(value: string | null | undefined): URL | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return new URL(url.origin);
  } catch {
    return null;
  }
}

function firstHeaderValue(value: string | null | undefined): string | null {
  const first = value?.split(",")[0]?.trim();
  return first ? first : null;
}

function isLocalHost(host: string): boolean {
  return /^(localhost|127\.0\.0\.1|\[::1\])(?::|$)/i.test(host);
}

/**
 * Resolves the public origin used as Next `metadataBase` (OG/Twitter images):
 * the configured site URL wins; otherwise the current request origin (or the
 * local origin when there is no request, e.g. a static render).
 */
export function resolveSiteOrigin(input: SiteOriginInput): URL {
  const configured = parseHttpOrigin(input.configured);
  if (configured) return configured;

  const host = firstHeaderValue(input.host);
  if (host) {
    const proto = firstHeaderValue(input.proto) ?? (isLocalHost(host) ? "http" : "https");
    const fromRequest = parseHttpOrigin(`${proto}://${host}`);
    if (fromRequest) return fromRequest;
  }

  const port = input.port?.trim();
  return new URL(port ? `http://localhost:${port}` : "http://localhost");
}
