/**
 * Upload opcional do screenshot do feedback para o bucket Supabase
 * `feedback-screenshots` (issue #1210): caminho `{userId}/{timestamp}.{ext}`,
 * mesmo padrão do PrizeCard. Só roda no browser.
 */
import { createBrowserClient } from "@supabase/ssr";
import { readSupabasePublicConfig } from "@/lib/auth/config";
import { validateScreenshotFile } from "@/lib/feedback";

export type ScreenshotUploadResult =
  { readonly ok: true; readonly url: string } | { readonly ok: false; readonly error: string };

function extensionOf(file: File): string {
  const fromName = /\.(png|jpe?g|webp|gif)$/i.exec(file.name)?.[1]?.toLowerCase();
  if (fromName !== undefined) return fromName === "jpeg" ? "jpg" : fromName;
  const fromType = file.type.split("/")[1]?.toLowerCase() ?? "";
  if (fromType === "jpeg") return "jpg";
  return /^[a-z0-9]+$/.test(fromType) && fromType.length <= 5 ? fromType : "png";
}

export async function uploadFeedbackScreenshot(file: File): Promise<ScreenshotUploadResult> {
  const invalid = validateScreenshotFile({ name: file.name, size: file.size, type: file.type });
  if (invalid !== null) return { ok: false, error: invalid };
  const config = readSupabasePublicConfig();
  if (config === null) {
    return { ok: false, error: "Screenshot upload isn't configured." };
  }
  try {
    const supabase = createBrowserClient(config.url, config.anonKey);
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      return { ok: false, error: "Sign in to attach a screenshot." };
    }
    const fileName = `${user.id}/${Date.now()}.${extensionOf(file)}`;
    const bucket = supabase.storage.from("feedback-screenshots");
    const { error: uploadError } = await bucket.upload(fileName, file, {
      contentType: file.type,
      upsert: false,
    });
    if (uploadError) {
      return { ok: false, error: "Couldn't upload the screenshot. Try again." };
    }
    const { data } = bucket.getPublicUrl(fileName);
    if (!data.publicUrl) {
      return { ok: false, error: "Couldn't upload the screenshot. Try again." };
    }
    return { ok: true, url: data.publicUrl };
  } catch {
    return { ok: false, error: "Couldn't upload the screenshot. Try again." };
  }
}
