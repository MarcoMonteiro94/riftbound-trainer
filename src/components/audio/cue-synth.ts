/**
 * Síntese WebAudio dos focus cues (#988, Opção B — "Rift Motif"): frases
 * curtas de 2–3 notas glass/pluck (triângulo/vidro + transiente de ruído
 * filtrado), sem assets novos, sem rede e sem loop. Receitas do plano de som
 * (`factory/proposals/focus-cue/sound-plan.md`, option-b.md).
 */

import type { CueId } from "@/lib/sim/client/online/focus-cues";

const MIN_GAIN = 0.0001;

function envelopeGain(
  ctx: AudioContext,
  start: number,
  peak: number,
  attack: number,
  decay: number,
): GainNode {
  const gain = ctx.createGain();
  const safePeak = Math.max(0.0002, peak);
  gain.gain.setValueAtTime(MIN_GAIN, start);
  gain.gain.exponentialRampToValueAtTime(safePeak, start + attack);
  gain.gain.exponentialRampToValueAtTime(MIN_GAIN, start + attack + decay);
  gain.connect(ctx.destination);
  return gain;
}

function tone(
  ctx: AudioContext,
  start: number,
  frequency: number,
  duration: number,
  peak: number,
  type: OscillatorType,
  attack = 0.008,
): void {
  const osc = ctx.createOscillator();
  const gain = envelopeGain(ctx, start, peak, attack, duration);
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, start);
  osc.connect(gain);
  osc.start(start);
  osc.stop(start + attack + duration + 0.03);
}

/** Ruído curto determinista (LCG) filtrado em bandpass: o "pluck" de papel/vidro. */
function noiseTick(
  ctx: AudioContext,
  start: number,
  duration: number,
  peak: number,
  frequency: number,
): void {
  const sampleRate = ctx.sampleRate > 0 ? ctx.sampleRate : 44_100;
  const length = Math.max(1, Math.floor(sampleRate * duration));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  let seed = 0x1f123bb5;
  for (let index = 0; index < length; index += 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const random = seed / 0x100000000;
    data[index] = (random * 2 - 1) * (1 - index / length);
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(frequency, start);
  filter.Q.setValueAtTime(1.4, start);
  const gain = envelopeGain(ctx, start, peak, 0.004, duration);
  source.connect(filter);
  filter.connect(gain);
  source.start(start);
  source.stop(start + duration + 0.02);
}

type Recipe = (ctx: AudioContext, start: number, master: number) => void;

/** Receitas da Opção B — Rift Motif (triângulo/vidro + pluck), mapeadas 1:1 no plano de som. */
export const CUE_RECIPES: Readonly<Record<CueId, Recipe>> = {
  "your-turn": (ctx, start, master) => {
    [293.66, 440, 587.33].forEach((frequency, index) =>
      tone(ctx, start + index * 0.1, frequency, 0.32, 0.2 * master, "triangle"),
    );
    noiseTick(ctx, start, 0.03, 0.04 * master, 2600);
  },
  "your-priority": (ctx, start, master) => {
    tone(ctx, start, 440, 0.2, 0.19 * master, "triangle");
    tone(ctx, start + 0.09, 659.25, 0.36, 0.18 * master, "sine");
  },
  "your-focus": (ctx, start, master) => {
    tone(ctx, start, 523.25, 0.3, 0.18 * master, "triangle");
    tone(ctx, start + 0.05, 783.99, 0.3, 0.12 * master, "triangle");
  },
  "your-decision": (ctx, start, master) => {
    tone(ctx, start, 659.25, 0.13, 0.2 * master, "triangle");
    tone(ctx, start + 0.11, 880, 0.13, 0.2 * master, "triangle");
    tone(ctx, start + 0.24, 659.25, 0.26, 0.18 * master, "sine");
  },
  "opponent-pass": (ctx, start, master) => {
    tone(ctx, start, 164.81, 0.24, 0.14 * master, "sine");
    noiseTick(ctx, start, 0.035, 0.05 * master, 900);
  },
  "opponent-play": (ctx, start, master) => {
    noiseTick(ctx, start, 0.055, 0.09 * master, 1100);
  },
  "chain-resolve": (ctx, start, master) => {
    tone(ctx, start, 349.23, 0.18, 0.14 * master, "triangle");
    tone(ctx, start + 0.12, 293.66, 0.2, 0.13 * master, "sine");
    tone(ctx, start + 0.24, 220, 0.3, 0.11 * master, "sine");
  },
  "showdown-open": (ctx, start, master) => {
    tone(ctx, start, 130.81, 0.55, 0.2 * master, "sawtooth");
    tone(ctx, start, 196, 0.32, 0.09 * master, "triangle");
  },
  "result-win": (ctx, start, master) => {
    [440, 554.37, 659.25, 880, 1108.73].forEach((frequency, index) =>
      tone(ctx, start + index * 0.09, frequency, 0.36, 0.2 * master, "triangle"),
    );
  },
  "result-loss": (ctx, start, master) => {
    tone(ctx, start, 293.66, 0.24, 0.17 * master, "triangle");
    tone(ctx, start + 0.15, 233.08, 0.3, 0.15 * master, "sine");
    tone(ctx, start + 0.3, 174.61, 0.42, 0.14 * master, "sine");
  },
  rematch: (ctx, start, master) => {
    [523.25, 659.25].forEach((frequency, index) =>
      tone(ctx, start + index * 0.11, frequency, 0.28, 0.17 * master, "triangle"),
    );
  },
};

/** Volume master default do plano de som: `prefs.volume * 0.55`. */
export const CUE_MASTER_GAIN = 0.55;

export function synthesizeCue(ctx: AudioContext, cue: CueId, start: number, master: number): void {
  if (master <= 0) return;
  CUE_RECIPES[cue](ctx, start, master);
}

export type CueSynth = (ctx: AudioContext, cue: CueId, master: number) => void;

export interface CueAudioSink {
  /** Já houve unlock (primeiro gesto) e o contexto pode ser criado. */
  isUnlocked(): boolean;
  /** Primeiro gesto: cria/retoma o AudioContext. */
  unlock(): void;
  /** Um cue de estado ou de teste; antes do unlock não toca nem enfileira. */
  play(cue: CueId, volume: number): void;
  dispose(): void;
}

export interface CueAudioSinkOptions {
  readonly createContext?: () => AudioContext | null;
  readonly synth?: CueSynth;
}

function defaultCreateContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (ctor === undefined) return null;
  try {
    return new ctor();
  } catch {
    return null;
  }
}

function defaultSynth(ctx: AudioContext, cue: CueId, master: number): void {
  if (ctx.state === "suspended") {
    void ctx.resume().catch(() => {
      // Autoplay pode recusar; o visual e o live region continuam.
    });
  }
  synthesizeCue(ctx, cue, ctx.currentTime + 0.01, master);
}

/**
 * Player dos cues, injetável em teste. Não cria contexto antes do primeiro
 * gesto (`unlock`), não enfileira cue anterior ao unlock e não toca com volume
 * zero. `volume` multiplica o master (`volume * 0.55`).
 */
export function createCueAudioSink(options: CueAudioSinkOptions = {}): CueAudioSink {
  const createContext = options.createContext ?? defaultCreateContext;
  const synth = options.synth ?? defaultSynth;
  let ctx: AudioContext | null = null;
  let unlocked = false;

  const ensureContext = (): AudioContext | null => {
    if (ctx === null) ctx = createContext();
    return ctx;
  };

  return {
    isUnlocked: () => unlocked,
    unlock() {
      unlocked = true;
      const current = ensureContext();
      if (current !== null && current.state === "suspended") {
        void current.resume().catch(() => undefined);
      }
    },
    play(cue, volume) {
      if (!unlocked) return;
      const master = volume * CUE_MASTER_GAIN;
      if (!Number.isFinite(master) || master <= 0) return;
      const current = ensureContext();
      if (current === null) return;
      synth(current, cue, master);
    },
    dispose() {
      const current = ctx;
      ctx = null;
      unlocked = false;
      if (current !== null) {
        try {
          void current.close().catch(() => undefined);
        } catch {
          // Contexto já fechado.
        }
      }
    },
  };
}
