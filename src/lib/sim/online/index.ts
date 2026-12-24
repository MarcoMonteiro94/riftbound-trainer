/**
 * Online play core (Fase 7): redação de log/eventos no engine, protocolo v1,
 * sessão autoritativa, timeouts, store port e validação de decks.
 * Transporte/rede (I2), banco (I3), UI (I4) e espectador (I9) ficam nas
 * issues seguintes. Resumo do desenho em docs/online-architecture.md.
 */
export * from "./protocol";
export * from "./connection";
export * from "./redact";
export * from "./session";
export * from "./timeouts";
export * from "./store";
export * from "./decks";
export * from "./ranked";
export * from "./ranks";
export * from "./history";
export * from "./history-details";
export * from "./persona-versions";
export * from "./series";
