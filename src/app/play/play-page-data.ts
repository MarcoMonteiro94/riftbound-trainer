import "server-only";
import { getViewer } from "@/lib/auth/profile";
import { getSessionAccessToken } from "@/lib/auth/server";
import { displayNameForAccount } from "@/lib/auth/user-metadata";
import { DEFAULT_SEAT_COSMETICS, normalizeSeatCosmetics } from "@/lib/cosmetics";
import { legendLooks } from "@/lib/sim/cards/legend-art";
import type { PlayScreenProps } from "./play-screen";

/** O que `/play` e `/online` levam para a mesa poder procurar partida (#1302). */
export async function loadTableAccount(): Promise<
  Pick<PlayScreenProps, "account" | "legends"> & {
    readonly account: NonNullable<PlayScreenProps["account"]>;
  }
> {
  const viewer = await getViewer();
  const authToken = (await getSessionAccessToken()) ?? undefined;
  let seatCosmetics = DEFAULT_SEAT_COSMETICS;
  try {
    if (viewer?.premium && viewer.profile) {
      seatCosmetics = normalizeSeatCosmetics({
        playmat: viewer.profile.playmatId,
        cardback: viewer.profile.cardbackId,
      });
    }
  } catch {
    seatCosmetics = DEFAULT_SEAT_COSMETICS;
  }
  const name = displayNameForAccount({
    profileName: viewer?.profile?.displayName,
    userName: viewer?.user.displayName,
    email: viewer?.user.email,
  });
  return {
    account: { name, seatCosmetics, ...(authToken === undefined ? {} : { authToken }) },
    legends: legendLooks(),
  };
}
