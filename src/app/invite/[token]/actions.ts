"use server";

import { headers } from "next/headers";
import { startGoogleAuthAction } from "@/app/login/actions";
import { ACCOUNTS_UNAVAILABLE_MESSAGE, AUTH_ERROR_MESSAGES } from "@/lib/auth/errors";
import { createInviteAdminClient, invitesConfigured } from "@/lib/auth/invite-admin";
import { serverInviteLimiters } from "@/lib/auth/invite-rate-limit";
import { acceptInvite } from "@/lib/auth/invite-service";
import { isInviteToken, normalizeInviteEmail } from "@/lib/auth/invites";
import type { InviteAcceptResult } from "@/lib/auth/types";
import { getDb } from "@/lib/db";

const INVALID_REDIRECT = { ok: false, redirect: "/login" } as const;

async function clientIp(): Promise<string> {
  const requestHeaders = await headers();
  const forwarded = requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim();
  const real = requestHeaders.get("x-real-ip")?.trim();
  const ip = forwarded || real || "unknown";
  return ip.slice(0, 96);
}

/**
 * Envio do formulário `/invite/<token>` (#1320): valida o convite, cria ou
 * corrige o usuário no Auth (via `SUPABASE_SECRET_KEY`, só no servidor) e
 * devolve a URL OAuth do Google com `login_hint`. Convite inexistente, vencido,
 * usado, cancelado ou e-mail que já tem conta recebem a mesma resposta:
 * redirect para `/login`, sem motivo. Token e e-mail nunca são logados.
 */
export async function acceptInviteAction(input: unknown): Promise<InviteAcceptResult> {
  if (typeof input !== "object" || input === null) {
    return { ok: false, error: "Check the form and try again." };
  }
  const record = input as Record<string, unknown>;
  const token = typeof record.token === "string" ? record.token : "";
  if (!isInviteToken(token)) return INVALID_REDIRECT;
  const rawEmail = typeof record.email === "string" ? record.email.trim() : "";
  const email = normalizeInviteEmail(rawEmail);
  if (email === null) {
    return {
      ok: false,
      error: "Check the highlighted field.",
      fieldErrors: {
        email: rawEmail === "" ? "Enter your Google email." : "Enter a valid email address.",
      },
    };
  }
  if (!invitesConfigured()) return INVALID_REDIRECT;
  const admin = createInviteAdminClient();
  if (admin === null) return INVALID_REDIRECT;

  let ip: string;
  try {
    ip = await clientIp();
  } catch {
    ip = "unknown";
  }

  let result;
  try {
    result = await acceptInvite(getDb(), admin, {
      token,
      email,
      ip,
      now: new Date(),
      limiters: serverInviteLimiters,
    });
  } catch (error) {
    console.error("invite_accept_action_failed", {
      name: error instanceof Error ? error.name : "unknown",
    });
    return { ok: false, error: ACCOUNTS_UNAVAILABLE_MESSAGE };
  }

  if (result.status === "invalid" || result.status === "email_taken") {
    return INVALID_REDIRECT;
  }
  if (result.status === "rate_limited") {
    return { ok: false, error: AUTH_ERROR_MESSAGES.rateLimited };
  }
  if (result.status === "unavailable") {
    return { ok: false, error: ACCOUNTS_UNAVAILABLE_MESSAGE };
  }

  const oauth = await startGoogleAuthAction({ next: "/", loginHint: result.email });
  if (!oauth.ok) return { ok: false, error: oauth.error };
  return { ok: true, url: oauth.url };
}
