/**
 * The next step for a card that cannot be played now (#268). The reason itself
 * is the engine legality reason computed by the table; this turns it into the
 * concrete action that unblocks the play, in the game's vocabulary.
 */

export function unplayableNextStep(reason: string): string {
  switch (reason) {
    case "Insufficient runes":
      return "You get runes at the start of your turn. End the turn to continue.";
    case "No Priority":
      return "Wait for the opponent to act or pass Priority.";
    case "Only Reactions now":
      return "A card is on the Chain. Only Reactions can be played — or pass Priority.";
    case "Not during a Showdown":
      return "During a Showdown only Actions and Reactions can be played. Pass Focus or play a Reaction.";
    case "Game over":
      return "This match is over. Start a rematch or a new game.";
    default:
      return "Check the timing and your Rune Pool, or end the turn.";
  }
}
