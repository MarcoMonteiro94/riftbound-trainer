import { RulesText } from "@/components/cards";
import styles from "./page.module.css";

/** Rules text of the "Card of the day": the same renderer as the card detail, with icons and keywords. */
export function SpotlightText({ card }: { card: { readonly rulesText: readonly string[] } }) {
  return (
    <div className={styles.spotlightText}>
      <RulesText lines={card.rulesText} />
    </div>
  );
}
