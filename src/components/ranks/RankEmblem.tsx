import type { RankTierId } from "@/lib/sim/online/ranks";
import styles from "./RankEmblem.module.css";

export interface RankEmblemProps {
  readonly tier: RankTierId;
  readonly size?: number;
  readonly className?: string;
}

/**
 * Emblema próprio de cada faixa de rank (#1178): brasão com um símbolo
 * geométrico distinto por tier. Decorativo (aria-hidden); o nome do rank vem
 * sempre em texto ao lado.
 */
export function RankEmblem({ tier, size = 24, className }: RankEmblemProps) {
  const classes = className === undefined ? styles.emblem : `${styles.emblem} ${className}`;
  return (
    <svg
      className={classes}
      data-tier={tier}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
      fill="none"
    >
      <path
        d="M12 2.2 19.6 5.1v6.4c0 4.6-3.2 8.2-7.6 10.3C7.6 19.7 4.4 16.1 4.4 11.5V5.1L12 2.2Z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      {EMBLEM_MARKS[tier]}
    </svg>
  );
}

const EMBLEM_MARKS: Readonly<Record<RankTierId, React.ReactNode>> = {
  rookie: <circle cx="12" cy="12" r="2.1" fill="currentColor" />,
  iron: (
    <path
      d="M8.6 13.7 12 9.4l3.4 4.3"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  ),
  bronze: (
    <path
      d="M8.4 11.9 12 7.8l3.6 4.1M8.4 15.4 12 11.3l3.6 4.1"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  ),
  silver: (
    <path
      d="M12 7.6 16 12l-4 4.4L8 12Z"
      fill="currentColor"
      fillRule="evenodd"
      clipRule="evenodd"
    />
  ),
  gold: (
    <path
      d="M12 6.4 17 12l-5 5.6L7 12Zm0 2.6L9.6 12l2.4 2.7 2.4-2.7Z"
      fill="currentColor"
      fillRule="evenodd"
      clipRule="evenodd"
    />
  ),
  platinum: (
    <path
      d="M12 6.4 17 12l-5 5.6L7 12Zm0 2.5L9.6 12l2.4 2.7 2.4-2.7ZM12 10.7l1.2 1.3-1.2 1.3-1.2-1.3Z"
      fill="currentColor"
      fillRule="evenodd"
      clipRule="evenodd"
    />
  ),
  emerald: (
    <path
      d="M12 6.2 17.2 9.3v5.4L12 17.8 6.8 14.7V9.3Zm0 3L9.6 10.7v2.6l2.4 1.4 2.4-1.4v-2.6Z"
      fill="currentColor"
      fillRule="evenodd"
      clipRule="evenodd"
    />
  ),
  diamond: (
    <path
      d="M12 5.8 17.8 12 12 18.2 6.2 12Zm0 2.4L9 12l3 3.8 3-3.8Zm0 1.9 1.5 1.9-1.5 1.9-1.5-1.9Z"
      fill="currentColor"
      fillRule="evenodd"
      clipRule="evenodd"
    />
  ),
  master: (
    <path
      d="M6.8 15.4 7.9 9l4.1 3 4.1-3 1.1 6.4Zm.5 1.5h9.4v1.3H7.3Z"
      fill="currentColor"
      fillRule="evenodd"
      clipRule="evenodd"
    />
  ),
};
