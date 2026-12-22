/** Resultado das server actions de conta (#1003), compartilhado com o cliente. */

export interface AuthFieldErrors {
  readonly email?: string;
  readonly password?: string;
}

export type AuthActionResult =
  | {
      readonly ok: true;
      readonly status: "signed_in";
      readonly next: string;
    }
  | {
      readonly ok: false;
      readonly error: string;
      readonly fieldErrors?: AuthFieldErrors | undefined;
    };

export interface SignOutResult {
  readonly ok: boolean;
}

/** Estado do provider Google no projeto Supabase (via `/auth/v1/settings`). */
export type GoogleOAuthStatus = "enabled" | "disabled" | "unavailable";

/** Resultado de iniciar o OAuth PKCE do Google numa server action. */
export type GoogleAuthStartResult =
  { readonly ok: true; readonly url: string } | { readonly ok: false; readonly error: string };

/** Resultado de aceitar um convite por link (#1320). */
export type InviteAcceptResult =
  | { readonly ok: true; readonly url: string }
  | { readonly ok: false; readonly redirect: "/login" }
  | {
      readonly ok: false;
      readonly error: string;
      readonly fieldErrors?: { readonly email: string } | undefined;
    };
