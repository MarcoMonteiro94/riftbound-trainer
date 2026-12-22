/**
 * `DELETE /api/invites/[id]` (#1320): admin cancela um convite em Waiting.
 * Se o usuário já foi criado no Auth e ainda não entrou, ele é removido; quem
 * já entrou nunca é removido. Sem `SUPABASE_SECRET_KEY` responde 503.
 */
import { isAdminEmail } from "@/lib/admin";
import { requireApiUser } from "@/lib/auth/guard";
import { createInviteAdminClient, invitesConfigured } from "@/lib/auth/invite-admin";
import { cancelInviteForAdmin } from "@/lib/auth/invite-service";
import { toInviteListItem } from "@/lib/auth/invites";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

const NOT_FOUND_MESSAGE = "Invite not found.";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const auth = await requireApiUser();
  if (auth.response !== null) return auth.response;
  if (!isAdminEmail(auth.user.email)) {
    return json({ error: "forbidden", message: "Only admins can manage invites." }, 403);
  }
  const { id } = await context.params;
  if (!UUID_PATTERN.test(id)) {
    return json({ error: "not_found", message: NOT_FOUND_MESSAGE }, 404);
  }
  if (!invitesConfigured()) {
    return json({ error: "not_configured", message: "Invites aren't set up yet." }, 503);
  }
  const admin = createInviteAdminClient();
  if (admin === null) {
    return json({ error: "not_configured", message: "Invites aren't set up yet." }, 503);
  }
  const now = new Date();
  const result = await cancelInviteForAdmin(getDb(), admin, { id, now });
  if (result.status === "not_found") {
    return json({ error: "not_found", message: NOT_FOUND_MESSAGE }, 404);
  }
  if (result.status === "not_waiting") {
    return json({ error: "not_waiting", message: "Only waiting invites can be canceled." }, 409);
  }
  if (result.status === "unavailable") {
    return json(
      { error: "unavailable", message: "Invites are unavailable right now. Try again." },
      503,
    );
  }
  return json({ invite: toInviteListItem(result.invite, now) }, 200);
}
