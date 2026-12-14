"use client";

import Image from "next/image";
import { useState, type HTMLAttributes, type ReactNode } from "react";
import styles from "./cards.module.css";

export interface CardImageProps {
  /** Official art (catalog `imageUrl`); null or a failed load renders `fallback`. */
  readonly src: string | null | undefined;
  /** Decorative by default: the card's name is already in text next to it. */
  readonly alt?: string;
  /** The `sizes` hint: the width the art really takes in this context. */
  readonly sizes: string;
  /** What shows when there is no image or it fails to load. */
  readonly fallback?: ReactNode;
  /** Class of the frame that holds the art: it sets the size (position and 5:7 are here). */
  readonly frameClassName?: string;
  /** Handlers for the frame (the catalog tile opens the large preview from it). */
  readonly frameProps?: HTMLAttributes<HTMLSpanElement>;
}

/**
 * Card art that fills its positioned parent (a card is 5:7). Lazy by default;
 * the parent sets the size. On a missing URL or a load error it renders the
 * fallback (the text tile), never a broken image.
 */
export function CardImage({
  src,
  alt = "",
  sizes,
  fallback = null,
  frameClassName,
  frameProps,
}: CardImageProps) {
  // The URL that failed, so a new `src` gets a fresh try.
  const [failed, setFailed] = useState<string | null>(null);
  if (!src || failed === src) return <>{fallback}</>;
  return (
    <span
      {...frameProps}
      className={`${styles.frame} ${frameClassName ?? ""}`}
      data-testid="card-art-frame"
    >
      <Image
        src={src}
        alt={alt}
        fill
        sizes={sizes}
        loading="lazy"
        className={styles.art}
        data-testid="card-art"
        onError={() => setFailed(src)}
      />
    </span>
  );
}
