/**
 * `GET /api/feedback/[id]/screenshot` (issue #1465): o print privado do
 * feedback, com a mesma regra de acesso do detalhe (autor ou admin; os demais
 * recebem o mesmo 404). O objeto é lido no servidor só depois dessa checagem.
 */
import { isAdminEmail } from "@/lib/admin";
import { requireApiUser } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { getFeedbackById } from "@/lib/db/feedback";
import { readWithDeadline } from "@/lib/db/read";
import {
  canViewFeedback,
  feedbackIdSchema,
  isOwnScreenshotPath,
  screenshotContentType,
} from "@/lib/feedback";
import { readFeedbackScreenshot } from "@/lib/feedback-storage";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };

function json(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

const notFound = () => json({ error: "not_found", message: "Feedback not found." }, 404);
const unavailable = () =>
  json({ error: "unavailable", message: "Screenshot unavailable right now." }, 503);

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const auth = await requireApiUser();
  if (auth.response !== null) return auth.response;
  const user = auth.user;

  const { id } = await context.params;
  if (!feedbackIdSchema.safeParse(id).success) return notFound();
  let path: string;
  try {
    const item = await readWithDeadline(() => getFeedbackById(getDb(), id), {
      label: "Feedback screenshot",
    });
    if (item === null || !canViewFeedback(item, user.id, isAdminEmail(user.email))) {
      return notFound();
    }
    // A linha também pode vir do PostgREST (RLS de insert): só a pasta do autor.
    if (item.screenshotUrl === null || !isOwnScreenshotPath(item.screenshotUrl, item.userId)) {
      return notFound();
    }
    path = item.screenshotUrl;
  } catch (error) {
    console.error("feedback_screenshot_failed", {
      name: error instanceof Error ? error.name : "unknown",
    });
    return unavailable();
  }

  const stored = await readFeedbackScreenshot(path);
  if (!stored.ok) return stored.code === "not_found" ? notFound() : unavailable();
  return new Response(stored.data, {
    status: 200,
    headers: {
      ...NO_STORE,
      "Content-Type": screenshotContentType(path),
      "X-Content-Type-Options": "nosniff",
    },
  });
}
