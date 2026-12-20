"use client";

/**
 * Hook do próprio perfil Ranked (F8, #1008): busca `GET /ranked/me` quando há
 * access token e expõe loading/ready/error/guest + refresh. A UI Match Finder
 * (#1005) e a integração de conta (#1003) consomem este contrato; sem token
 * (guest) nada é buscado e o estado é `guest`. Nunca guarda nem loga o token.
 */
import { useCallback, useEffect, useState } from "react";
import type { RankedProfileView } from "@/lib/sim/online";
import { fetchOwnRankedProfile, type RankedClientErrorCode } from "../online/ranked-client";

export interface UseRankedProfileOptions {
  readonly baseUrl: string;
  /** Access token when signed in; absent/null/empty means guest. */
  readonly authToken?: string | null;
  /** `YYYY-MM`; omitted asks for the current UTC-month season. */
  readonly season?: string;
  readonly fetchImpl?: typeof fetch;
}

export interface RankedProfileState {
  readonly status: "guest" | "loading" | "ready" | "error";
  readonly profile: RankedProfileView | null;
  readonly error: string | null;
  readonly code: RankedClientErrorCode | null;
  readonly refresh: () => void;
}

interface LoadedState {
  readonly key: string;
  readonly status: "ready" | "error";
  readonly profile: RankedProfileView | null;
  readonly error: string | null;
  readonly code: RankedClientErrorCode | null;
}

/** Small non-reversible fingerprint so the token itself is not kept in state. */
function fingerprint(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `${(hash >>> 0).toString(36)}:${value.length}`;
}

export function useRankedProfile(options: UseRankedProfileOptions): RankedProfileState {
  const { baseUrl, authToken, season, fetchImpl } = options;
  const signedIn = authToken !== undefined && authToken !== null && authToken.trim() !== "";
  const [reloadKey, setReloadKey] = useState(0);
  const [loaded, setLoaded] = useState<LoadedState | null>(null);
  const refresh = useCallback(() => setReloadKey((key) => key + 1), []);
  const requestKey = signedIn
    ? `${baseUrl}\u0000${season ?? ""}\u0000${fingerprint(authToken)}\u0000${reloadKey}`
    : null;

  useEffect(() => {
    if (requestKey === null || !signedIn || authToken === undefined || authToken === null) return;
    let active = true;
    const controller = typeof AbortController === "undefined" ? null : new AbortController();
    void fetchOwnRankedProfile({
      baseUrl,
      authToken,
      ...(season === undefined ? {} : { season }),
      ...(fetchImpl === undefined ? {} : { fetchImpl }),
      ...(controller === null ? {} : { signal: controller.signal }),
    }).then((result) => {
      if (!active) return;
      if (result.ok) {
        setLoaded({
          key: requestKey,
          status: "ready",
          profile: result.profile,
          error: null,
          code: null,
        });
      } else if (result.code !== "aborted") {
        setLoaded({
          key: requestKey,
          status: "error",
          profile: null,
          error: result.message,
          code: result.code,
        });
      }
    });
    return () => {
      active = false;
      controller?.abort();
    };
  }, [requestKey, signedIn, authToken, baseUrl, season, fetchImpl]);

  if (requestKey === null) {
    return { status: "guest", profile: null, error: null, code: null, refresh };
  }
  if (loaded === null || loaded.key !== requestKey) {
    return { status: "loading", profile: null, error: null, code: null, refresh };
  }
  return {
    status: loaded.status,
    profile: loaded.profile,
    error: loaded.error,
    code: loaded.code,
    refresh,
  };
}
