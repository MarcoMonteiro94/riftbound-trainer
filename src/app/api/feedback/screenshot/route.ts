/**
 * `POST /api/feedback/screenshot` (issue #1232): upload autenticado do
 * screenshot do feedback. O browser manda multipart (`file`); a rota valida
 * sessão (cookie httpOnly), tipo e tamanho no servidor e sobe para o bucket
 * `feedback-screenshots` pela sessão do servidor. `Cache-Control: no-store`.
 */
import { requireApiUser } from "@/lib/auth/guard";
import { validateScreenshotFile } from "@/lib/feedback";
import { storeFeedbackScreenshot } from "@/lib/feedback-storage";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };
const ATTACH_IMAGE_MESSAGE = "Attach an image file (PNG, JPG, WebP or GIF).";

function json(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

export async function POST(request: Request): Promise<Response> {
  const auth = await requireApiUser();
  if (auth.response !== null) return auth.response;
  const user = auth.user;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json({ error: "invalid_request", message: ATTACH_IMAGE_MESSAGE }, 400);
  }
  const entry = form.get("file");
  if (entry === null || typeof entry === "string") {
    return json({ error: "invalid_request", message: ATTACH_IMAGE_MESSAGE }, 400);
  }
  const file = entry;
  const invalid = validateScreenshotFile({
    name: file.name,
    size: file.size,
    type: file.type,
  });
  if (invalid !== null) {
    return json({ error: "invalid_request", message: invalid }, 400);
  }

  const data = new Uint8Array(await file.arrayBuffer());
  const stored = await storeFeedbackScreenshot({
    userId: user.id,
    file: { name: file.name, size: file.size, type: file.type },
    data,
  });
  if (!stored.ok) {
    if (stored.code === "invalid") {
      return json({ error: "invalid_request", message: stored.message }, 400);
    }
    if (stored.code === "not_configured") {
      return json({ error: "unavailable", message: stored.message }, 503);
    }
    return json({ error: stored.code, message: stored.message }, 502);
  }
  return json({ path: stored.path }, 200);
}
