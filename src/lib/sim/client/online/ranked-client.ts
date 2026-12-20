/**
 * Cliente HTTP do Ranked (F8, #1008): lê o próprio perfil/season pelo
 * `GET /ranked/me` do servidor online. Envia o access token só no header
 * Authorization (nunca em URL/log) e valida a resposta com o schema do
 * protocolo. Função pura de UI: `fetch` e `baseUrl` são injetados.
 */
import { rankedProfileViewSchema, type RankedProfileView } from "@/lib/sim/online";

export type RankedClientErrorCode =
  | "unauthorized"
  | "not_configured"
  | "invalid_request"
  | "server_error"
  | "invalid_response"
  | "network"
  | "aborted";

export type RankedProfileFetchResult =
  | { readonly ok: true; readonly profile: RankedProfileView }
  | { readonly ok: false; readonly code: RankedClientErrorCode; readonly message: string };

export interface FetchOwnRankedProfileOptions {
  /** HTTP origin of the online server (e.g. `http://localhost:3001`). */
  readonly baseUrl: string;
  /** Account access token; sent only as `Authorization: Bearer`. */
  readonly authToken: string;
  /** `YYYY-MM`; omitted asks for the current UTC-month season. */
  readonly season?: string;
  readonly fetchImpl?: typeof fetch;
  readonly signal?: AbortSignal;
}

function errorBodyCode(status: number): RankedClientErrorCode {
  if (status === 401) return "unauthorized";
  if (status === 503) return "not_configured";
  return "server_error";
}

export async function fetchOwnRankedProfile(
  options: FetchOwnRankedProfileOptions,
): Promise<RankedProfileFetchResult> {
  const base = options.baseUrl.trim().replace(/\/+$/, "");
  if (base === "") {
    return {
      ok: false,
      code: "invalid_request",
      message: "The game server URL is not configured.",
    };
  }
  if (options.authToken.trim() === "") {
    return { ok: false, code: "unauthorized", message: "Sign in to view your Ranked rating" };
  }
  let url: string;
  try {
    const parsed = new URL(`${base}/ranked/me`);
    if (options.season !== undefined) parsed.searchParams.set("season", options.season);
    url = parsed.toString();
  } catch {
    return { ok: false, code: "invalid_request", message: "The game server URL is invalid." };
  }
  const fetchImpl = options.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${options.authToken}`,
        Accept: "application/json",
      },
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      return { ok: false, code: "aborted", message: "Request cancelled." };
    }
    return { ok: false, code: "network", message: "Could not reach the game server" };
  }
  if (!response.ok) {
    let message = "Ranked rating is unavailable";
    let code = errorBodyCode(response.status);
    try {
      const body = (await response.json()) as unknown;
      if (typeof body === "object" && body !== null) {
        const record = body as { message?: unknown; error?: unknown };
        if (typeof record.message === "string" && record.message.length <= 4096) {
          message = record.message;
        }
        if (record.error === "not_configured") code = "not_configured";
        else if (record.error === "unauthorized") code = "unauthorized";
        else if (record.error === "invalid_request") code = "invalid_request";
      }
    } catch {
      // non-JSON error body keeps the generic message
    }
    return { ok: false, code, message };
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return {
      ok: false,
      code: "invalid_response",
      message: "The server returned an invalid Ranked profile.",
    };
  }
  const parsed = rankedProfileViewSchema.safeParse(body);
  if (!parsed.success) {
    return {
      ok: false,
      code: "invalid_response",
      message: "The server returned an invalid Ranked profile.",
    };
  }
  return { ok: true, profile: parsed.data };
}
