/**
 * Upload opcional do screenshot do feedback (issue #1210/#1232): o browser
 * manda o arquivo para a rota autenticada `/api/feedback/screenshot` (a sessão
 * vive em cookies httpOnly no servidor) e recebe a URL pública. Nunca lê
 * `process.env` nem fala direto com o Supabase Storage no client.
 */
import { validateScreenshotFile } from "@/lib/feedback";

export type ScreenshotUploadResult =
  { readonly ok: true; readonly url: string } | { readonly ok: false; readonly error: string };

const UPLOAD_FAILED_MESSAGE = "Couldn't upload the screenshot. Try again.";

export async function uploadFeedbackScreenshot(file: File): Promise<ScreenshotUploadResult> {
  const invalid = validateScreenshotFile({ name: file.name, size: file.size, type: file.type });
  if (invalid !== null) return { ok: false, error: invalid };
  try {
    const body = new FormData();
    body.append("file", file);
    const response = await fetch("/api/feedback/screenshot", { method: "POST", body });
    const payload = (await response.json().catch(() => null)) as {
      readonly url?: unknown;
      readonly message?: unknown;
    } | null;
    if (!response.ok) {
      const message =
        typeof payload?.message === "string" && payload.message.trim() !== ""
          ? payload.message
          : UPLOAD_FAILED_MESSAGE;
      return { ok: false, error: message };
    }
    if (typeof payload?.url !== "string" || payload.url === "") {
      return { ok: false, error: UPLOAD_FAILED_MESSAGE };
    }
    return { ok: true, url: payload.url };
  } catch {
    return { ok: false, error: UPLOAD_FAILED_MESSAGE };
  }
}
