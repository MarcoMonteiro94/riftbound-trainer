/** Contrato do client admin de Auth usado só pelos convites (#1320). */

export interface InviteAdminClient {
  /** Cria usuário com e-mail já confirmado; devolve o id do Auth. */
  createUser(input: {
    readonly email: string;
    readonly emailConfirm: boolean;
  }): Promise<{ readonly userId: string }>;
  /** Lê o usuário no Auth admin para verificar se já entrou (`last_sign_in_at`). */
  getUserById(userId: string): Promise<{
    readonly userId: string;
    readonly lastSignInAt: string | null;
  }>;
  /** Corrige o e-mail do usuário criado no convite antes do primeiro login. */
  updateUserEmail(input: {
    readonly userId: string;
    readonly email: string;
    readonly emailConfirm: boolean;
  }): Promise<void>;
  /** Remove usuário de convite cancelado antes do primeiro login. */
  deleteUser(userId: string): Promise<void>;
}

export type InviteAdminErrorKind = "email_taken" | "user_not_found" | "unavailable";

export class InviteAdminError extends Error {
  readonly kind: InviteAdminErrorKind;

  constructor(kind: InviteAdminErrorKind) {
    super(`invite admin error: ${kind}`);
    this.name = "InviteAdminError";
    this.kind = kind;
  }
}
