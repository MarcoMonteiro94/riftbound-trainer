/**
 * `/api/invites` (#1320): só o admin da allowlist (`ADMIN_EMAILS`) lista e
 * cria convites. A criação devolve o token uma única vez (o banco guarda só o
 * hash SHA-256); o resto das respostas nunca inclui token. Sem
 * `SUPABASE_SECRET_KEY` a API responde 503 e o resto do site segue igual.
 */
import { isAdminEmail } from "@/lib/admin";
import { requireApiUser } from "@/lib/auth/guard";
import { invitesConfigured } from "@/lib/auth/invite-admin";
import { createInviteForAdmin, listInvitesForAdmin } from "@/lib/auth/invite-service";
import { invitePath, parseInviteLabel, toInviteListItem } from "@/lib/auth/invites";
import { getDb } from "@/lib/db";
import { readWithDeadline } from "@/lib/db/read";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

function json(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

const NOT_CONFIGURED = "Invites aren't set up yet.";
const FORBIDDEN_MESSAGE = "Only admins can manage invites.";
const UNAVAILABLE_MESSAGE = "Invites are unavailable right now. Try again.";

async function adminOrResponse(): Promise<
  | { readonly userId: string; readonly response: null }
  | { readonly userId: null; readonly response: Response }
> {
  const auth = await requireApiUser();
  if (auth.response !== null) return { userId: null, response: auth.response };
  if (!isAdminEmail(auth.user.email)) {
    return {
      userId: null,
      response: json({ error: "forbidden", message: FORBIDDEN_MESSAGE }, 403),
    };
  }
  return { userId: auth.user.id, response: null };
}

export async function GET(): Promise<Response> {
  const auth = await adminOrResponse();
  if (auth.response !== null) return auth.response;
  if (!invitesConfigured()) {
    return json({ error: "not_configured", message: NOT_CONFIGURED }, 503);
  }
  try {
    const now = new Date();
    const records = await readWithDeadline(() => listInvitesForAdmin(getDb()), {
      label: "Invites list",
    });
    return json({ invites: records.map((record) => toInviteListItem(record, now)) }, 200);
  } catch (error) {
    console.error("invites_list_failed", {
      name: error instanceof Error ? error.name : "unknown",
    });
    return json({ error: "unavailable", message: UNAVAILABLE_MESSAGE }, 503);
  }
}

export async function POST(request: Request): Promise<Response> {
  const auth = await adminOrResponse();
  if (auth.response !== null) return auth.response;
  if (!invitesConfigured()) {
    return json({ error: "not_configured", message: NOT_CONFIGURED }, 503);
  }
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return json({ error: "invalid_request", message: "Send a JSON body." }, 400);
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return json({ error: "invalid_request", message: "Check the form and try again." }, 400);
  }
  const label = parseInviteLabel((raw as { readonly label?: unknown }).label);
  if (!label.ok) {
    return json({ error: "invalid_request", message: label.message }, 400);
  }
  try {
    const now = new Date();
    const { invite, token } = await createInviteForAdmin(getDb(), {
      createdBy: auth.userId,
      label: label.value,
      now,
    });
    return json(
      {
        invite: toInviteListItem(invite, now),
        path: invitePath(token),
      },
      201,
    );
  } catch (error) {
    console.error("invite_create_failed", {
      name: error instanceof Error ? error.name : "unknown",
    });
    return json({ error: "unavailable", message: UNAVAILABLE_MESSAGE }, 503);
  }
}
