"use client";

import { useState } from "react";
import {
  deckFileName,
  formatDeckText,
  formatPiltoverArchiveText,
  type DeckList,
} from "@/lib/sim/cards";
import styles from "./deck-editor.module.css";

export interface DeckExportProps {
  readonly name: string;
  readonly list: DeckList;
}

type ExportStatus =
  | { kind: "idle" }
  | { kind: "copied"; format: "deck" | "piltover" }
  | { kind: "downloaded" }
  | { kind: "error" };

/** Export the deck as text: copy to the clipboard or download a `.txt`. */
export function DeckExport({ name, list }: DeckExportProps) {
  const [status, setStatus] = useState<ExportStatus>({ kind: "idle" });
  const empty = list.legend === "";

  async function copy(format: "deck" | "piltover") {
    try {
      await navigator.clipboard.writeText(
        format === "piltover" ? formatPiltoverArchiveText(list) : formatDeckText(list),
      );
      setStatus({ kind: "copied", format });
    } catch {
      setStatus({ kind: "error" });
    }
  }

  function download() {
    const blob = new Blob([formatDeckText(list)], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = deckFileName(name);
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setStatus({ kind: "downloaded" });
  }

  return (
    <div className={styles.export} role="group" aria-label="Export">
      <h2 className={styles.sectionTitle}>Export</h2>
      <div className={styles.exportButtons}>
        <button
          type="button"
          className={styles.secondary}
          aria-disabled={empty}
          onClick={() => {
            if (!empty) void copy("deck");
          }}
        >
          Copy list
        </button>
        <button
          type="button"
          className={styles.secondary}
          aria-disabled={empty}
          onClick={() => {
            if (!empty) void copy("piltover");
          }}
        >
          Copy for Piltover Archive
        </button>
        <button
          type="button"
          className={styles.secondary}
          aria-disabled={empty}
          onClick={() => {
            if (!empty) download();
          }}
        >
          Download .txt
        </button>
      </div>
      <p
        role="status"
        className={`${status.kind === "error" ? styles.error : styles.muted} ${styles.exportStatus}`}
        data-testid="export-status"
      >
        {status.kind === "copied"
          ? status.format === "piltover"
            ? "Piltover Archive list copied."
            : "List copied."
          : status.kind === "downloaded"
            ? "List downloaded."
            : status.kind === "error"
              ? "Couldn't copy. Download the list instead."
              : empty
                ? "Choose a Legend to export."
                : ""}
      </p>
    </div>
  );
}
