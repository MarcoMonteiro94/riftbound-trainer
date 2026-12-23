/**
 * #1439: o que o Auto resolve online precisa lembrar quando o controller é
 * recriado (o `welcome` da reconexão faz um novo): itens segurados e o último
 * estado em que um passe saiu (ou não deve sair).
 */

export interface AutoResolveMemory {
  /** Itens segurados com Hold, como `matchId:itemId`. */
  readonly held: Set<string>;
  /** `matchId:seq` do estado em que nenhum passe automático sai mais. */
  spent: string | null;
}

export function createAutoResolveMemory(): AutoResolveMemory {
  return { held: new Set(), spent: null };
}
