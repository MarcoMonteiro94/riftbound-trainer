"use client";

/**
 * `/practice`: a solo match on this device. `?seed=<n>` starts a match over
 * the synthetic decks, `?scenario=<id>` loads a named scenario (see
 * `practice-params.ts`).
 */

import { Suspense } from "react";
import { PracticeLoading, PracticeMatch } from "./practice-match";

export default function PracticePage() {
  return (
    <Suspense fallback={<PracticeLoading />}>
      <PracticeMatch />
    </Suspense>
  );
}
