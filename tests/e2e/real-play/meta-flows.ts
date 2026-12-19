export interface CustomFlow {
  readonly seed: number;
  readonly extra?: Readonly<Record<string, number>>;
  /** Caster próprio (Defy/Hush) ou o deck/ nível do bot (Not So Fast). */
  readonly caster?: string;
  readonly waitTurns?: number;
  readonly opponent?: string;
  readonly level?: "normal" | "dificil";
  /** Reação na janela do turno do bot, sem auto-passar a prioridade. */
  readonly intercept?: boolean;
}

/** Fluxos das reações de counter: jogam o feitiço e respondem na janela da própria chain. */
export const CUSTOM_FLOWS: Readonly<Record<string, CustomFlow>> = {
  Defy: { seed: 6, extra: { Discipline: 3 }, caster: "Discipline", waitTurns: 3 },
  Hush: { seed: 37, extra: { Vengeance: 3 }, caster: "Vengeance", waitTurns: 5 },
  "Not So Fast": { seed: 4, opponent: "meta-kennen", level: "dificil", intercept: true },
};
