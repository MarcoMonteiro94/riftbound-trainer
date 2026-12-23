/**
 * Limites de deck salvo, num módulo sem dependências: a UI e o schema do banco
 * importam daqui, e o schema nunca vai para o JavaScript do navegador (#1370).
 */
export const DECK_NAME_MAX = 80;

/** Máximo de cópias por linha de `deck_cards`. */
export const DECK_CARD_COUNT_MAX = 12;
