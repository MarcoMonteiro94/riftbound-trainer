/**
 * Upload server-side do screenshot do feedback (issue #1232): a sessão fica
 * em cookies httpOnly, então o browser não consegue ler o token nem falar com
 * o Storage diretamente. A rota autenticada passa o arquivo para cá, que usa
 * o cliente Supabase do servidor (mesma sessão httpOnly) e o bucket
 * `feedback-screenshots` no caminho `{userId}/{timestamp}.{ext}`.
 *
 * O bucket é privado (#1465): a leitura usa a `SUPABASE_SECRET_KEY`, só aqui no
 * servidor, e quem chama confere o acesso antes.
 */
import "server-only";
import { createClient } from "@supabase/supabase-js";
import { readSupabasePublicConfig } from "@/lib/auth/config";
import { fetchWithTimeout } from "@/lib/auth/fetch";
import { readSupabaseSecretKey } from "@/lib/auth/invite-admin";
import { createServerSupabase } from "@/lib/auth/server";
import {
  FEEDBACK_SCREENSHOT_BUCKET,
  normalizeScreenshotType,
  validateScreenshotFile,
} from "@/lib/feedback";

export type StoreFeedbackScreenshotFailureCode = "invalid" | "not_configured" | "upload_failed";

export type StoreFeedbackScreenshotResult =
  | { readonly ok: true; readonly path: string }
  | {
      readonly ok: false;
      readonly code: StoreFeedbackScreenshotFailureCode;
      readonly message: string;
    };

export interface StoreFeedbackScreenshotInput {
  readonly userId: string;
  readonly file: { readonly name: string; readonly size: number; readonly type: string };
  readonly data: Uint8Array;
  readonly now?: number;
}

const UPLOAD_FAILED_MESSAGE = "Couldn't upload the screenshot. Try again.";

const uploadFailed = (): StoreFeedbackScreenshotResult => ({
  ok: false,
  code: "upload_failed",
  message: UPLOAD_FAILED_MESSAGE,
});

export async function storeFeedbackScreenshot(
  input: StoreFeedbackScreenshotInput,
): Promise<StoreFeedbackScreenshotResult> {
  const invalid = validateScreenshotFile(input.file);
  if (invalid !== null) return { ok: false, code: "invalid", message: invalid };
  const normalized = normalizeScreenshotType(input.file.type);
  if (normalized === null) {
    return {
      ok: false,
      code: "invalid",
      message: "Attach an image file (PNG, JPG, WebP or GIF).",
    };
  }
  if (readSupabasePublicConfig() === null) {
    return {
      ok: false,
      code: "not_configured",
      message: "Screenshot upload isn't configured.",
    };
  }

  const path = `${input.userId}/${input.now ?? Date.now()}.${normalized.ext}`;
  try {
    const supabase = await createServerSupabase();
    const bucket = supabase.storage.from(FEEDBACK_SCREENSHOT_BUCKET);
    const { error } = await bucket.upload(path, input.data, {
      contentType: normalized.mime,
      upsert: false,
    });
    if (error) {
      console.error("feedback_screenshot_upload_failed", {
        name: error.name ?? "unknown",
      });
      return uploadFailed();
    }
    return { ok: true, path };
  } catch (error) {
    console.error("feedback_screenshot_upload_failed", {
      name: error instanceof Error ? error.name : "unknown",
    });
    return uploadFailed();
  }
}

export type ReadFeedbackScreenshotResult =
  | { readonly ok: true; readonly data: Blob }
  | { readonly ok: false; readonly code: "not_found" | "unavailable" };

/** Downloads a stored screenshot. The caller must have checked access first. */
export async function readFeedbackScreenshot(path: string): Promise<ReadFeedbackScreenshotResult> {
  const secretKey = readSupabaseSecretKey();
  const url = readSupabasePublicConfig()?.url;
  if (secretKey === "" || url === undefined) return { ok: false, code: "unavailable" };
  try {
    const supabase = createClient(url, secretKey, {
      global: { fetch: fetchWithTimeout() },
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    });
    const { data, error } = await supabase.storage.from(FEEDBACK_SCREENSHOT_BUCKET).download(path);
    if (error === null && data !== null) return { ok: true, data };
    const status = (error as { readonly status?: number } | null)?.status;
    // O Storage responde 400 ou 404 para objeto inexistente.
    if (status === 400 || status === 404) return { ok: false, code: "not_found" };
    console.error("feedback_screenshot_read_failed", { name: error?.name ?? "unknown" });
  } catch (error) {
    console.error("feedback_screenshot_read_failed", {
      name: error instanceof Error ? error.name : "unknown",
    });
  }
  return { ok: false, code: "unavailable" };
}
