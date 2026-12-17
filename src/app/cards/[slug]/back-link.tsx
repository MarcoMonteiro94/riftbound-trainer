"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { LIBRARY_URL_KEY } from "../library-url";
import styles from "./card-detail.module.css";

/**
 * "Card library": volta à última busca com os filtros do jeito que estavam
 * (guardada pela biblioteca); sem busca guardada (deep link) vai a `/cards`.
 * O botão voltar do navegador já devolve a mesma entrada de histórico.
 */
export function BackLink() {
  const router = useRouter();
  return (
    <Link
      href="/cards"
      className={styles.back}
      data-testid="back-to-library"
      onClick={(event) => {
        let saved: string | null = null;
        try {
          saved = sessionStorage.getItem(LIBRARY_URL_KEY);
        } catch {
          // Storage can be blocked: keep the plain library.
        }
        if (saved && /^\/cards(\?|$)/.test(saved)) {
          event.preventDefault();
          router.push(saved);
        }
      }}
    >
      <ArrowLeft aria-hidden="true" />
      Card library
    </Link>
  );
}
