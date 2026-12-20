/**
 * Estatísticas puras (#1044/S3): métricas W-L/streak, período/temporada UTC,
 * cursor keyset, amostra mínima, top decks por snapshot e formatação.
 * Sem React, banco, I/O ou rede; veja `docs/stats.md` para os contratos de
 * uso por S6–S8.
 */
export * from "./types";
export * from "./order";
export * from "./totals";
export * from "./sample";
export * from "./period";
export * from "./cursor";
export * from "./decks";
export * from "./format";
export * from "./global";
