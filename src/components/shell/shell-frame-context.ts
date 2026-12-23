import { createContext, type ReactNode } from "react";

/**
 * Veste a moldura do `SiteShell` em quem fica fora dele (a sala com amigo,
 * #1303). Vai por contexto para a sala não importar o shell inteiro.
 */
export const ShellFrameContext = createContext<((children: ReactNode) => ReactNode) | null>(null);
