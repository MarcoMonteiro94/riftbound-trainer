/**
 * Token aleatório de 32 bytes e hash SHA-256 para guardar no banco (#1320).
 * Token e e-mail nunca são logados; o banco só conhece o hash.
 */
import { createHash, randomBytes } from "node:crypto";
import { INVITE_TOKEN_BYTES, INVITE_TOKEN_PATTERN } from "./invites";

export function generateInviteToken(): string {
  return randomBytes(INVITE_TOKEN_BYTES).toString("base64url");
}

export function hashInviteToken(token: string): string {
  if (!INVITE_TOKEN_PATTERN.test(token)) {
    throw new Error("Invalid invite token format");
  }
  return createHash("sha256").update(token, "utf8").digest("hex");
}
