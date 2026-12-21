/**
 * `POST /api/feedback/[id]/github-issue` (issue #1210): só admin; cria a
 * issue pela API do GitHub (`GITHUB_TOKEN` + `GITHUB_REPO`) e salva
 * `github_issue_url`/`github_issue_number` no feedback. Idempotente: se já
 * existe issue salva, devolve o link sem chamar a API de novo.
 */
import { requireApiUser } from "@/lib/auth/guard";
import { isAdminEmail } from "@/lib/admin";
import { getDb } from "@/lib/db";
import { attachGithubIssue, getFeedbackById } from "@/lib/db/feedback";
import { createFeedbackGithubIssueInputSchema, feedbackIdSchema } from "@/lib/feedback";
import { createGithubIssue } from "@/lib/github";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

function json(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const auth = await requireApiUser();
  if (auth.response !== null) return auth.response;
  const user = auth.user;
  if (!isAdminEmail(user.email)) {
    return json({ error: "forbidden", message: "Only admins can create GitHub issues." }, 403);
  }

  const { id } = await context.params;
  if (!feedbackIdSchema.safeParse(id).success) {
    return json({ error: "not_found", message: "Feedback not found." }, 404);
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return json({ error: "invalid_request", message: "Send a JSON body." }, 400);
  }
  const parsed = createFeedbackGithubIssueInputSchema.safeParse(raw);
  if (!parsed.success) {
    return json(
      {
        error: "invalid_request",
        message: parsed.error.issues[0]?.message ?? "Check the issue and try again.",
      },
      400,
    );
  }

  try {
    const existing = await getFeedbackById(getDb(), id);
    if (existing === null) {
      return json({ error: "not_found", message: "Feedback not found." }, 404);
    }
    if (existing.githubIssueUrl !== null && existing.githubIssueNumber !== null) {
      return json(
        {
          url: existing.githubIssueUrl,
          number: existing.githubIssueNumber,
          alreadyExists: true,
        },
        200,
      );
    }

    const created = await createGithubIssue(parsed.data);
    if (!created.ok) {
      return json({ error: "github_error", message: created.error }, 502);
    }
    const attached = await attachGithubIssue(getDb(), id, {
      url: created.url,
      number: created.number,
    });
    if (!attached) {
      const current = await getFeedbackById(getDb(), id);
      if (current?.githubIssueUrl !== null && current?.githubIssueNumber != null) {
        return json(
          {
            url: current.githubIssueUrl,
            number: current.githubIssueNumber,
            alreadyExists: true,
          },
          200,
        );
      }
      return json(
        { error: "unavailable", message: "The GitHub issue link couldn't be saved. Try again." },
        503,
      );
    }
    return json({ url: created.url, number: created.number, alreadyExists: false }, 200);
  } catch (error) {
    console.error("feedback_github_issue_failed", {
      name: error instanceof Error ? error.name : "unknown",
    });
    return json(
      { error: "unavailable", message: "The GitHub issue couldn't be created. Try again." },
      503,
    );
  }
}
