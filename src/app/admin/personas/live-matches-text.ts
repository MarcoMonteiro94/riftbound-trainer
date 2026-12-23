/** Textos de tempo da lista ao vivo (#1362). Puro. */
const MINUTE = 60_000;

/** "<1 min", "12 min", "1 h 5 min". */
export function durationLabel(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / MINUTE);
  if (minutes < 1) return "<1 min";
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return rest === 0 ? `${Math.floor(minutes / 60)} h` : `${Math.floor(minutes / 60)} h ${rest} min`;
}

export function agoLabel(at: number, now: number): string {
  const minutes = Math.floor(Math.max(0, now - at) / MINUTE);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`;
  return `${Math.floor(minutes / (24 * 60))} d ago`;
}

export function clockLabel(at: number): string {
  return new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

export function turnLabel(progress: { readonly turn: number | null } | "pending" | null): string {
  if (progress === "pending") return "Turn …";
  if (progress === null) return "Turn unknown";
  return progress.turn === null ? "Setup" : `Turn ${progress.turn}`;
}
