"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { navigateTo } from "@/lib/offline/navigation";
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
      data-no-offline-intercept
      onClick={(event) => {
        if (
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey ||
          event.button !== 0
        ) {
          return;
        }
        event.preventDefault();
        let saved: string | null = null;
        try {
          saved = sessionStorage.getItem(LIBRARY_URL_KEY);
        } catch {
          // Storage can be blocked: keep the plain library.
        }
        const href = saved && /^\/cards(\?|$)/.test(saved) ? saved : "/cards";
        navigateTo(router, href);
      }}
    >
      <ArrowLeft aria-hidden="true" />
      Card library
    </Link>
  );
}
