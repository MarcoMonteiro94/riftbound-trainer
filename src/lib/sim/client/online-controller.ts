/**
 * Controller remoto do modo online (F7 I4, seção 5.4 de docs/online-architecture.md).
 *
 * Fronteira pública: `createRemoteMatchController` implementa `MatchController`
 * sobre `OnlineConnection` + `MatchSnapshot` redigidos pelo servidor. O núcleo
 * fica em `online/controller.ts` e as features de I6–I9 em
 * `online/extensions/`; este arquivo mantém o caminho de import estável.
 */

export { createRemoteMatchController } from "./online/controller";
export { createAutoResolveMemory, type AutoResolveMemory } from "./online/auto-resolve-memory";
export type {
  RemoteMatchController,
  RemoteMatchControllerOptions,
  RemoteControllerExtension,
  RemoteControllerExtensionApi,
  RejectedHandlingContext,
} from "./online/types";
