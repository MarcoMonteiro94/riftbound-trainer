/**
 * `GET /api/feedback/[id]`: detalhe do próprio feedback (ou qualquer um para
 * admin; 404 para inexistente/alheio sem vazar existência).
 * `PATCH /api/feedback/[id]`: admin muda status/resposta; resolved/closed
 * exigem resposta. Issue #1210.
 */
import { requireApiUser } from "@/lib/auth/guard";
import { isAdminEmail } from "@/lib/admin";
import { getDb } from "@/lib/db";
import { getFeedbackById, updateFeedbackStatus } from "@/lib/db/feedback";
import { readWithDeadline } from "@/lib/db/read";
import {
  canViewFeedback,
  feedbackIdSchema,
  toFeedbackDetailPayload,
  updateFeedbackStatusInputSchema,
} from "@/lib/feedback";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

function json(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

const notFound = () => json({ error: "not_found", message: "Feedback not found." }, 404);

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const auth = await requireApiUser();
  if (auth.response !== null) return auth.response;
  const user = auth.user;

  const { id } = await context.params;
  if (!feedbackIdSchema.safeParse(id).success) return notFound();
  const admin = isAdminEmail(user.email);
  try {
    const item = await readWithDeadline(() => getFeedbackById(getDb(), id), {
      label: "Feedback detail",
    });
    if (item === null || !canViewFeedback(item, user.id, admin)) return notFound();
    return json(toFeedbackDetailPayload(item, admin), 200);
  } catch (error) {
    console.error("feedback_detail_failed", {
      name: error instanceof Error ? error.name : "unknown",
    });
    return json({ error: "internal_error", message: "Feedback is unavailable right now." }, 500);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const auth = await requireApiUser();
  if (auth.response !== null) return auth.response;
  const user = auth.user;
  if (!isAdminEmail(user.email)) {
    return json({ error: "forbidden", message: "Only admins can update feedback." }, 403);
  }

  const { id } = await context.params;
  if (!feedbackIdSchema.safeParse(id).success) return notFound();

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return json({ error: "invalid_request", message: "Send a JSON body." }, 400);
  }
  const parsed = updateFeedbackStatusInputSchema.safeParse(raw);
  if (!parsed.success) {
    return json(
      {
        error: "invalid_request",
        message: parsed.error.issues[0]?.message ?? "Check the response and try again.",
      },
      400,
    );
  }
  const input = parsed.data;

  try {
    const existing = await getFeedbackById(getDb(), id);
    if (existing === null) return notFound();
    const provided = (input.response ?? "").trim();
    const effective = provided === "" ? (existing.adminResponse ?? "").trim() : provided;
    if (input.status !== "open" && effective === "") {
      return json(
        {
          error: "invalid_request",
          message: "Write a response before resolving or closing feedback.",
        },
        400,
      );
    }
    const keepResponse = input.status === "open" && provided === "";
    const updated = await updateFeedbackStatus(getDb(), {
      id,
      status: input.status,
      ...(keepResponse
        ? {}
        : {
            adminResponse: effective,
            respondedBy: user.id,
            respondedAt: new Date(),
          }),
    });
    if (updated === null) return notFound();
    return json(toFeedbackDetailPayload(updated, true), 200);
  } catch (error) {
    console.error("feedback_update_failed", {
      name: error instanceof Error ? error.name : "unknown",
    });
    return json(
      { error: "unavailable", message: "Feedback couldn't be updated right now. Try again." },
      503,
    );
  }
}
