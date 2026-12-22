"use client";

/** Arte das Legends de `/you` (#1311): miniatura das linhas e retrato do cartão. */
import { useState } from "react";
import Image from "next/image";
import type { LegendArt } from "@/lib/sim/cards/legend-art";
import styles from "./you.module.css";

/** Verso padrão: o cartão de quem ainda não tem Legend. */
const CARD_BACK = "/cosmetics/cardbacks/cardback-archive-gold.svg";

export function Thumb({ art, legend }: { readonly art: LegendArt; readonly legend: string }) {
  const src = art[legend];
  // Arte que não chega (rede caída) deixa o fundo, sem o ícone de imagem quebrada.
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <span className={styles.lt}>
      {src && src !== failed ? (
        <Image src={src} alt="" fill sizes="34px" quality={90} onError={() => setFailed(src)} />
      ) : null}
    </span>
  );
}

export function CardBack() {
  return (
    <div className={`${styles.ha} ${styles.hback}`}>
      <Image src={CARD_BACK} alt="" fill sizes="232px" unoptimized />
    </div>
  );
}

/** A arte é cortada acima da faixa do nome da carta. */
export function Portrait({ art, legend }: { readonly art: LegendArt; readonly legend: string }) {
  const src = art[legend];
  if (!src) return <CardBack />;
  return (
    <div className={styles.ha}>
      <div className={styles.haArt}>
        <Image src={src} alt={legend} fill sizes="232px" quality={90} loading="eager" />
      </div>
    </div>
  );
}
