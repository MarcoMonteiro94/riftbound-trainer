"use client";

/**
 * A sala antes da partida mantém o menu do site (#1303). A rota continua fora do
 * `SiteShell` (a partida ocupa a tela), então só a mesa da sala veste a moldura:
 * trocar o shell pelo estado da sala remontaria a conexão.
 */

import { useContext, type ReactNode } from "react";
import { ShellFrameContext } from "@/components/shell/shell-frame-context";

export function RoomShell({ children }: { readonly children: ReactNode }) {
  const frame = useContext(ShellFrameContext);
  return frame === null ? children : frame(children);
}
