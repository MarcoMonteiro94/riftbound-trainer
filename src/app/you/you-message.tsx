/** Telas inteiras e avisos de `/you` (#1311), com os textos do protótipo. */
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import styles from "./you.module.css";

/** Estado que ocupa a tela: sem internet, sem dados, sessão expirada. */
export function FullState({
  icon: Icon,
  title,
  text,
  actions,
  testId,
  alert = false,
}: {
  readonly icon: LucideIcon;
  readonly title: string;
  readonly text: string;
  readonly actions: ReactNode;
  readonly testId: string;
  readonly alert?: boolean;
}) {
  return (
    <div
      className={`panel ${styles.empty} ${styles.fullm}`}
      role={alert ? "alert" : undefined}
      data-testid={testId}
    >
      <Icon aria-hidden="true" size={34} strokeWidth={1.6} className={styles.fullIcon} />
      <h2>{title}</h2>
      <p>{text}</p>
      <div className={styles.acts}>{actions}</div>
    </div>
  );
}

/** Aviso de uma linha, com a ação à direita. */
export function Note({
  kind,
  icon: Icon,
  action,
  testId,
  children,
}: {
  readonly kind: "info" | "warn";
  readonly icon: LucideIcon;
  readonly action?: ReactNode;
  readonly testId?: string;
  readonly children: ReactNode;
}) {
  return (
    <div
      className={kind === "warn" ? `${styles.nt} ${styles.warn}` : styles.nt}
      role={kind === "warn" ? "alert" : "status"}
      data-testid={testId}
    >
      <Icon aria-hidden="true" size={18} strokeWidth={1.8} />
      <p>{children}</p>
      {action}
    </div>
  );
}
