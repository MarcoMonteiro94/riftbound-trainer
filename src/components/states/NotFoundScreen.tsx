import { StateLink, StateScreen } from "./StateScreen";

/** Global 404: rendered inside the site shell by `src/app/not-found.tsx`. */
export function NotFoundScreen() {
  return (
    <StateScreen
      eyebrow="404"
      title="Page not found"
      testId="not-found"
      description="That page doesn't exist or has moved. Head to the table, browse the card library, or pick one of your decks."
    >
      <StateLink href="/play" primary>
        Play
      </StateLink>
      <StateLink href="/cards">Cards</StateLink>
      <StateLink href="/decks">Decks</StateLink>
    </StateScreen>
  );
}

/** `/decks/[id]` with an id that is not in the database. */
export function DeckNotFoundScreen() {
  return (
    <StateScreen
      eyebrow="404"
      title="Deck not found"
      testId="deck-not-found"
      description="This deck may have been deleted, or the link is out of date."
    >
      <StateLink href="/decks" primary>
        Decks
      </StateLink>
      <StateLink href="/play">Play</StateLink>
    </StateScreen>
  );
}
