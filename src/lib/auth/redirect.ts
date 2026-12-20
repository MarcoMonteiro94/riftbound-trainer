/**
 * Destino seguro depois do login (#1003): só aceita caminho interno do site
 * (começa com uma única `/`, sem esquema, barra invertida ou caracteres de
 * controle). Qualquer outra coisa cai no fallback.
 */

const CONTROL_OR_BACKSLASH = /[\\\u0000-\u001f\u007f]/;

export function safeNextPath(raw: unknown, fallback = "/"): string {
  if (typeof raw !== "string") return fallback;
  const value = raw.trim();
  if (value === "" || value.length > 512) return fallback;
  if (!value.startsWith("/") || value.startsWith("//")) return fallback;
  if (CONTROL_OR_BACKSLASH.test(value)) return fallback;
  // Rejeita algo como "/\evil" já coberto; e um eventual esquema depois da barra.
  if (/^\/[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) return fallback;
  return value;
}
