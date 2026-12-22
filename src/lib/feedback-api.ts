/**
 * Cliente HTTP da área de feedback (issue #1210): chamadas às rotas
 * `/api/feedback*` com erros tipados em inglês. Sem `server-only`, então roda
 * no browser e nos testes de componente.
 */
import {
  feedbackDetailPayloadSchema,
  feedbackGithubIssuePayloadSchema,
  feedbackListPayloadSchema,
  type CreateFeedbackGithubIssueInput,
  type FeedbackDetailPayload,
  type FeedbackGithubIssuePayload,
  type FeedbackListPayload,
  type FeedbackStatusFilter,
  type SubmitFeedbackInput,
  type UpdateFeedbackStatusInput,
} from "./feedback";

export class FeedbackApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "FeedbackApiError";
    this.status = status;
    this.code = code;
  }
}

async function readError(response: Response): Promise<FeedbackApiError> {
  let code = "request_failed";
  let message = "Something went wrong. Try again.";
  try {
    const body = (await response.json()) as { error?: unknown; message?: unknown };
    if (typeof body.error === "string" && body.error !== "") code = body.error;
    if (typeof body.message === "string" && body.message !== "") message = body.message;
  } catch {
    // Non-JSON error body: keep the generic message.
  }
  return new FeedbackApiError(response.status, code, message);
}

async function requestJson(url: string, init: RequestInit, signal?: AbortSignal): Promise<unknown> {
  const response = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
    ...(signal === undefined ? {} : { signal }),
  });
  if (!response.ok) throw await readError(response);
  try {
    return await response.json();
  } catch {
    throw new FeedbackApiError(500, "invalid_response", "Unexpected response from the server.");
  }
}

export async function fetchFeedbackList(
  filters: { readonly status: FeedbackStatusFilter; readonly page: number },
  signal?: AbortSignal,
): Promise<FeedbackListPayload> {
  const query = new URLSearchParams();
  if (filters.status !== "all") query.set("status", filters.status);
  if (filters.page > 1) query.set("page", String(filters.page));
  const search = query.toString();
  const raw = await requestJson(
    `/api/feedback${search === "" ? "" : `?${search}`}`,
    { method: "GET" },
    signal,
  );
  const parsed = feedbackListPayloadSchema.safeParse(raw);
  if (!parsed.success) {
    throw new FeedbackApiError(500, "invalid_response", "Unexpected response from the server.");
  }
  return parsed.data;
}

export async function fetchFeedbackDetail(
  id: string,
  signal?: AbortSignal,
): Promise<FeedbackDetailPayload> {
  const raw = await requestJson(
    `/api/feedback/${encodeURIComponent(id)}`,
    { method: "GET" },
    signal,
  );
  const parsed = feedbackDetailPayloadSchema.safeParse(raw);
  if (!parsed.success) {
    throw new FeedbackApiError(500, "invalid_response", "Unexpected response from the server.");
  }
  return parsed.data;
}

export async function submitFeedbackRequest(
  input: SubmitFeedbackInput,
): Promise<{ readonly id: string }> {
  const raw = await requestJson("/api/feedback", {
    method: "POST",
    body: JSON.stringify(input),
  });
  if (typeof raw !== "object" || raw === null || typeof (raw as { id?: unknown }).id !== "string") {
    throw new FeedbackApiError(500, "invalid_response", "Unexpected response from the server.");
  }
  return { id: (raw as { id: string }).id };
}

export async function updateFeedbackStatusRequest(
  id: string,
  input: UpdateFeedbackStatusInput,
): Promise<FeedbackDetailPayload> {
  const raw = await requestJson(`/api/feedback/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
  const parsed = feedbackDetailPayloadSchema.safeParse(raw);
  if (!parsed.success) {
    throw new FeedbackApiError(500, "invalid_response", "Unexpected response from the server.");
  }
  return parsed.data;
}

export async function createGithubIssueRequest(
  id: string,
  input: CreateFeedbackGithubIssueInput,
): Promise<FeedbackGithubIssuePayload> {
  const raw = await requestJson(`/api/feedback/${encodeURIComponent(id)}/github-issue`, {
    method: "POST",
    body: JSON.stringify(input),
  });
  const parsed = feedbackGithubIssuePayloadSchema.safeParse(raw);
  if (!parsed.success) {
    throw new FeedbackApiError(500, "invalid_response", "Unexpected response from the server.");
  }
  return parsed.data;
}
