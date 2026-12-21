/**
 * Normaliza valores de `searchParams` do Next para o primeiro valor, como
 * `URLSearchParams.get` das APIs e o `/login` (#1168).
 */
export type SearchParamValue = string | string[] | undefined;

export function firstSearchParam(value: SearchParamValue): string | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return typeof value === "string" ? value : null;
}
