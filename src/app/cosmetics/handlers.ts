/**
 * Lógica das server actions de cosméticos (#1019), sem `"use server"`: valida
 * o enum fechado, checa a sessão e o premium no servidor (guest/free nunca
 * salvam nem via request direto) e grava no profile do próprio usuário.
 */

import { z } from "zod";
import {
  COSMETICS_ENABLED,
  cardbackIdSchema,
  playmatIdSchema,
  type CardbackId,
  type PlaymatId,
} from "@/lib/cosmetics";
import type { Profile } from "@/lib/db/profiles";

export const cosmeticsInputSchema = z.strictObject({
  playmatId: playmatIdSchema,
  cardbackId: cardbackIdSchema,
});

export type CosmeticsSaveResult =
  | {
      readonly ok: true;
      readonly value: { readonly playmatId: PlaymatId; readonly cardbackId: CardbackId };
    }
  | { readonly ok: false; readonly error: string };

export type CosmeticsViewer = {
  readonly userId: string;
  readonly premium: boolean;
} | null;

export type UpdateCosmetics = (
  userId: string,
  cosmetics: { readonly playmat: PlaymatId; readonly cardback: CardbackId },
) => Promise<Profile | null>;

export async function saveCosmeticsHandler(
  input: unknown,
  viewer: CosmeticsViewer,
  update: UpdateCosmetics,
): Promise<CosmeticsSaveResult> {
  if (!COSMETICS_ENABLED) return { ok: false, error: "Cosmetics are unavailable right now." };
  const parsed = cosmeticsInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Choose a valid playmat and card back." };
  if (viewer === null) return { ok: false, error: "Sign in to save cosmetics." };
  if (!viewer.premium) return { ok: false, error: "Premium isn't active on this account." };
  try {
    const profile = await update(viewer.userId, {
      playmat: parsed.data.playmatId,
      cardback: parsed.data.cardbackId,
    });
    if (profile === null) return { ok: false, error: "Profile not found." };
    return {
      ok: true,
      value: { playmatId: parsed.data.playmatId, cardbackId: parsed.data.cardbackId },
    };
  } catch {
    return {
      ok: false,
      error: "Couldn't save your selection. Check your connection and try again.",
    };
  }
}
