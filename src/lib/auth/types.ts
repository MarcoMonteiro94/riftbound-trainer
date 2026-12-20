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
      readonly ok: true;
      readonly status: "confirm_email";
      readonly message: string;
    }
  | {
      readonly ok: false;
      readonly error: string;
      readonly fieldErrors?: AuthFieldErrors | undefined;
    };

export interface SignOutResult {
  readonly ok: boolean;
}
