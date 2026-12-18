"use client";

import Image from "next/image";
import { useCallback, useState, type HTMLAttributes, type ReactNode } from "react";
import styles from "./cards.module.css";

/** Printed proportions: cards are 5:7 portrait; Battlefields are 7:5 landscape. */
const PORTRAIT = { width: 500, height: 700 };
const LANDSCAPE = { width: 700, height: 500 };

/** Must be listed in `images.qualities` (next.config.ts): the optimizer's default q75 softens the art. */
const ART_QUALITY = 90;

/**
 * Art is always served at 2x the displayed width, even on a 1x screen: the hint is doubled
 * (`128px` becomes `256px`, `22vw` becomes `44vw`; media conditions in parentheses are untouched),
 * and the optimizer caps the result at the source's 744px.
 */
export function supersample(sizes: string): string {
  return sizes.replace(/(\([^)]*\))|(\d+(?:\.\d+)?)(px|vw)/g, (match, condition, value, unit) =>
    condition ? match : `${Number(value) * 2}${unit}`,
  );
}

export interface CardImageProps {
  /** Official art (catalog `imageUrl`); null or a failed load renders `fallback`. */
  readonly src: string | null | undefined;
  /** Decorative by default: the card's name is already in text next to it. */
  readonly alt?: string;
  /** The `sizes` hint: the width the art really takes in this context. */
  readonly sizes: string;
  /** Above-the-fold LCP art: eager/high priority with a preload; the rest lazy. */
  readonly priority?: boolean;
  /** Battlefield art is landscape (7:5); everything else is 5:7 portrait. */
  readonly landscape?: boolean;
  /** What shows when there is no image or it fails to load. */
  readonly fallback?: ReactNode;
  /** Class of the frame that holds the art: it sets the size (position and 5:7 are here). */
  readonly frameClassName?: string;
  /** Handlers for the frame (the catalog tile opens the large preview from it). */
  readonly frameProps?: HTMLAttributes<HTMLSpanElement>;
}

/**
 * Card art that fills its positioned parent (a card is 5:7). Eager only when
 * `priority`; lazy by default. The parent sets the size and the image carries
 * explicit intrinsic dimensions so the frame reserves its space before load.
 * On a missing URL or a load error it renders the fallback (the text tile),
 * never a broken image.
 */
export function CardImage({
  src,
  alt = "",
  sizes,
  priority = false,
  landscape = false,
  fallback = null,
  frameClassName,
  frameProps,
}: CardImageProps) {
  // The URL that failed, so a new `src` gets a fresh try.
  const [failed, setFailed] = useState<string | null>(null);
  // #763: some Battlefield prints ship as a portrait file with the card turned 90°.
  // The src whose file came out portrait in a landscape frame: it is drawn turned upright.
  const [turnedSrc, setTurnedSrc] = useState<string | null>(null);
  const check = useCallback(
    (img: HTMLImageElement | null) => {
      if (landscape && src && img && img.naturalWidth > 0 && img.naturalHeight > img.naturalWidth)
        setTurnedSrc(src);
    },
    [landscape, src],
  );
  if (!src || failed === src) return <>{fallback}</>;
  const dimensions = landscape ? LANDSCAPE : PORTRAIT;
  return (
    <span
      {...frameProps}
      className={`${styles.frame} ${frameClassName ?? ""}`}
      data-testid="card-art-frame"
      data-turned={turnedSrc === src ? "true" : undefined}
    >
      <Image
        src={src}
        alt={alt}
        width={dimensions.width}
        height={dimensions.height}
        sizes={supersample(sizes)}
        quality={ART_QUALITY}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
        preload={priority}
        className={styles.art}
        data-testid="card-art"
        ref={check}
        onLoad={(e) => check(e.currentTarget)}
        onError={() => setFailed(src)}
      />
    </span>
  );
}
