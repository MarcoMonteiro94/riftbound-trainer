/**
 * Versão do servidor online (#1229): o SHA do commit entra no bundle pelo
 * define `__ONLINE_BUILD_SHA__` no build (Dockerfile.online/online:build).
 * Sem build com SHA, o endpoint `/version` responde `unknown`.
 */

declare const __ONLINE_BUILD_SHA__: string | undefined;

export const UNKNOWN_ONLINE_VERSION = "unknown";

export function onlineBuildVersion(): string {
  const value = typeof __ONLINE_BUILD_SHA__ === "string" ? __ONLINE_BUILD_SHA__.trim() : "";
  return value === "" ? UNKNOWN_ONLINE_VERSION : value;
}
