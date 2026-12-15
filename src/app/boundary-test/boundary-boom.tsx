"use client";

/**
 * Throws on its first client render so `error.tsx` is exercised by the E2E
 * suite (the server render stays quiet, so the boundary is hit in the browser).
 */
export function BoundaryBoom() {
  if (typeof window !== "undefined") {
    throw new Error("Simulated render error for the error boundary E2E check.");
  }
  return (
    <main>
      <p role="status">Setting up the boundary check…</p>
    </main>
  );
}
