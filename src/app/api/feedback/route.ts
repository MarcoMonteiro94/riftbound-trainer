/**
 * `GET /api/feedback` (lista + contagens por status) e `POST /api/feedback`
 * (cria feedback/bug report) da issue #1210.
 *
 * Sessão obrigatória (#1042); o usuário comum só lista/cria os seus, o admin
 * (allowlist `ADMIN_EMAILS`) lista todos. `Cache-Control: no-store`.
 */
import { requireApiUser } from "@/lib/auth/guard";
import { isAdminEmail } from "@/lib/admin";
import { getDb } from "@/lib/db";
import { createFeedback, getFeedbackStatusCounts, listFeedback } from "@/lib/db/feedback";
import { readWithDeadline } from "@/lib/db/read";
import {
  FEEDBACK_PAGE_SIZE,
  FEEDBACK_STATUS_FILTERS,
  feedbackStatusCounts,
  isOwnScreenshotPath,
  SCREENSHOT_PATH_MESSAGE,
  submitFeedbackInputSchema,
  toFeedbackListItemPayload,
  type FeedbackStatusFilter,
} from "@/lib/feedback";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

function json(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

function parseStatus(raw: string | null): FeedbackStatusFilter | null {
  if (raw === null || raw === "") return "all";
  return (FEEDBACK_STATUS_FILTERS as readonly string[]).includes(raw)
    ? (raw as FeedbackStatusFilter)
    : null;
}

function parsePage(raw: string | null): number | null {
  if (raw === null || raw === "") return 1;
  if (!/^\d{1,6}$/.test(raw)) return null;
  const page = Number(raw);
  return page >= 1 ? page : null;
}

export async function GET(request: Request): Promise<Response> {
  const auth = await requireApiUser();
  if (auth.response !== null) return auth.response;
  const user = auth.user;

  const search = new URL(request.url).searchParams;
  const status = parseStatus(search.get("status"));
  if (status === null) {
    return json(
      { error: "invalid_request", message: "Status must be one of all, open, resolved, closed." },
      400,
    );
  }
  const page = parsePage(search.get("page"));
  if (page === null) {
    return json(
      { error: "invalid_request", message: "Page must be a positive whole number." },
      400,
    );
  }

  const admin = isAdminEmail(user.email);
  const scope = admin ? {} : { userId: user.id };
  try {
    const [list, countRows] = await readWithDeadline(
      () =>
        Promise.all([
          listFeedback(getDb(), {
            ...scope,
            ...(status === "all" ? {} : { status }),
            page,
            pageSize: FEEDBACK_PAGE_SIZE,
          }),
          getFeedbackStatusCounts(getDb(), scope),
        ]),
      { label: "Feedback list" },
    );
    return json(
      {
        admin,
        status,
        page: list.page,
        pageSize: list.pageSize,
        total: list.total,
        totalPages: list.totalPages,
        counts: feedbackStatusCounts(countRows),
        items: list.items.map(toFeedbackListItemPayload),
      },
      200,
    );
  } catch (error) {
    console.error("feedback_list_failed", {
      name: error instanceof Error ? error.name : "unknown",
    });
    return json({ error: "internal_error", message: "Feedback is unavailable right now." }, 500);
  }
}

export async function POST(request: Request): Promise<Response> {
  const auth = await requireApiUser();
  if (auth.response !== null) return auth.response;
  const user = auth.user;

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return json({ error: "invalid_request", message: "Send a JSON body." }, 400);
  }
  const parsed = submitFeedbackInputSchema.safeParse(raw);
  if (!parsed.success) {
    return json(
      {
        error: "invalid_request",
        message: parsed.error.issues[0]?.message ?? "Check the form and try again.",
      },
      400,
    );
  }
  const input = parsed.data;
  // Só a pasta da sessão: nunca o que o corpo disser (#1465).
  if (input.screenshotPath !== undefined && !isOwnScreenshotPath(input.screenshotPath, user.id)) {
    return json({ error: "invalid_request", message: SCREENSHOT_PATH_MESSAGE }, 400);
  }
  try {
    const created = await createFeedback(getDb(), {
      userId: user.id,
      type: input.type,
      title: input.title,
      description: input.description,
      ...(input.screenshotPath === undefined ? {} : { screenshotUrl: input.screenshotPath }),
      ...(input.context === undefined ? {} : { context: input.context }),
    });
    return json({ id: created.id }, 201);
  } catch (error) {
    console.error("feedback_create_failed", {
      name: error instanceof Error ? error.name : "unknown",
    });
    return json(
      { error: "unavailable", message: "Feedback couldn't be saved right now. Try again." },
      503,
    );
  }
}
