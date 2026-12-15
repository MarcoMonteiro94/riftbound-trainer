"use client";

import { StateButton, StateLink, StateScreen } from "./StateScreen";

/**
 * Client render error caught by `src/app/error.tsx`: keeps the site shell and
 * offers a reset (retry the segment) plus two safe ways back.
 */
export function ErrorScreen({ reset }: { readonly reset: () => void }) {
  return (
    <StateScreen
      eyebrow="Error"
      title="Something went wrong"
      testId="error-boundary"
      description="This screen hit an unexpected error. Your decks and matches are safe — try again, or go back to another page."
    >
      <StateButton primary onClick={reset}>
        Try again
      </StateButton>
      <StateLink href="/">Home</StateLink>
      <StateLink href="/play">Play</StateLink>
    </StateScreen>
  );
}
