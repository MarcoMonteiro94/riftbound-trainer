"use client";

import { Check, Copy, Link2, Loader2, UserPlus, X } from "lucide-react";
import { useId, useRef, useState, type FormEvent } from "react";
import {
  INVITE_LABEL_MAX,
  INVITE_STATUS_LABELS,
  type InviteListItem,
  type InviteStatus,
} from "@/lib/auth/invites";
import styles from "./invite-section.module.css";

export interface InviteSectionProps {
  readonly configured: boolean;
  readonly initialInvites: readonly InviteListItem[];
}

interface InviteCreateResponse {
  readonly invite?: InviteListItem;
  readonly path?: string;
  readonly message?: string;
}

interface InviteCancelResponse {
  readonly invite?: InviteListItem;
  readonly message?: string;
}

function formatExpiry(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the legacy selection path.
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

function expiryLabel(invite: InviteListItem): string | null {
  if (invite.status === "waiting") return `Expires ${formatExpiry(invite.expiresAt)}`;
  if (invite.status === "expired") return `Expired ${formatExpiry(invite.expiresAt)}`;
  return null;
}

function statusClass(status: InviteStatus): string {
  if (status === "waiting") return styles.statusWaiting ?? "";
  if (status === "joined") return styles.statusJoined ?? "";
  if (status === "expired") return styles.statusExpired ?? "";
  return styles.statusCanceled ?? "";
}

export function InviteSection({ configured, initialInvites }: InviteSectionProps) {
  const labelId = useId();
  const errorId = useId();
  const copyStatusId = useId();
  const [label, setLabel] = useState("");
  const [invites, setInvites] = useState<readonly InviteListItem[]>(initialInvites);
  const [creating, setCreating] = useState(false);
  const [cancelingId, setCancelingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [createdLink, setCreatedLink] = useState<string | null>(null);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const linkInputRef = useRef<HTMLInputElement | null>(null);

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creating) return;
    setError(null);
    setCopyState("idle");
    setCreating(true);
    try {
      const response = await fetch("/api/invites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label }),
      });
      const data = (await response.json().catch(() => ({}))) as InviteCreateResponse;
      if (!response.ok || !data.invite || typeof data.path !== "string") {
        setError(data.message ?? "The invite couldn't be created. Try again.");
        return;
      }
      setInvites((current) => [data.invite!, ...current]);
      setCreatedLink(`${window.location.origin}${data.path}`);
      setCreatedId(data.invite.id);
      setLabel("");
    } catch {
      setError("The invite couldn't be created. Try again.");
    } finally {
      setCreating(false);
    }
  }

  async function handleCopy() {
    if (createdLink === null) return;
    const ok = await copyToClipboard(createdLink);
    setCopyState(ok ? "copied" : "failed");
    if (!ok) linkInputRef.current?.select();
  }

  async function handleCancel(id: string) {
    if (cancelingId !== null) return;
    setError(null);
    setCancelingId(id);
    try {
      const response = await fetch(`/api/invites/${id}`, { method: "DELETE" });
      const data = (await response.json().catch(() => ({}))) as InviteCancelResponse;
      if (!response.ok || !data.invite) {
        setError(data.message ?? "The invite couldn't be canceled. Try again.");
        return;
      }
      const updated = data.invite;
      setInvites((current) => current.map((item) => (item.id === id ? updated : item)));
      if (createdId === id) {
        setCreatedLink(null);
        setCreatedId(null);
        setCopyState("idle");
      }
    } catch {
      setError("The invite couldn't be canceled. Try again.");
    } finally {
      setCancelingId(null);
    }
  }

  return (
    <section
      className={styles.section}
      aria-labelledby="invite-section-title"
      data-testid="invite-section"
    >
      <span className={styles.overline}>Admin</span>
      <h2 id="invite-section-title" className={styles.title}>
        Invite a friend
      </h2>

      {!configured ? (
        <p className={styles.notConfigured} role="status" data-testid="invite-not-configured">
          Invites aren&apos;t set up yet.
        </p>
      ) : (
        <>
          <p className={styles.lead}>
            Create a single-person link. It works for 7 days and stops after the first sign-in.
          </p>

          <form className={styles.form} onSubmit={handleCreate} data-testid="invite-form">
            <div className={styles.field}>
              <label htmlFor={labelId} className={styles.label}>
                For whom? <span className={styles.optional}>(optional)</span>
              </label>
              <input
                id={labelId}
                name="label"
                type="text"
                maxLength={INVITE_LABEL_MAX}
                placeholder="Name (optional)"
                className={styles.input}
                value={label}
                disabled={creating}
                autoComplete="off"
                onChange={(event) => {
                  setLabel(event.target.value);
                  if (error) setError(null);
                }}
                data-testid="invite-label"
              />
            </div>
            <button
              type="submit"
              className={styles.primaryButton}
              disabled={creating}
              aria-busy={creating ? true : undefined}
              data-testid="invite-create"
            >
              {creating ? (
                <>
                  <Loader2 className={styles.spinner} aria-hidden="true" size={16} />
                  Creating link…
                </>
              ) : (
                <>
                  <UserPlus aria-hidden="true" size={16} strokeWidth={2} />
                  Create invite link
                </>
              )}
            </button>
          </form>

          {createdLink !== null ? (
            <div className={styles.created} data-testid="invite-created">
              <div className={styles.linkRow}>
                <Link2 aria-hidden="true" size={15} strokeWidth={1.8} className={styles.linkIcon} />
                <input
                  ref={linkInputRef}
                  type="text"
                  readOnly
                  value={createdLink}
                  aria-label="Invite link"
                  className={styles.linkInput}
                  data-testid="invite-link"
                  onFocus={(event) => event.currentTarget.select()}
                />
                <button
                  type="button"
                  className={styles.secondaryButton}
                  onClick={() => void handleCopy()}
                  data-testid="invite-copy"
                >
                  {copyState === "copied" ? (
                    <>
                      <Check aria-hidden="true" size={15} strokeWidth={2} />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy aria-hidden="true" size={15} strokeWidth={1.8} />
                      Copy link
                    </>
                  )}
                </button>
              </div>
              <p
                id={copyStatusId}
                className={copyState === "failed" ? styles.copyError : styles.copyStatus}
                role="status"
                aria-live="polite"
                data-testid="invite-copy-status"
              >
                {copyState === "copied"
                  ? "Link copied."
                  : copyState === "failed"
                    ? "Select and copy the link."
                    : ""}
              </p>
            </div>
          ) : null}

          {error ? (
            <p id={errorId} className={styles.error} role="alert" data-testid="invite-error">
              {error}
            </p>
          ) : null}

          {invites.length === 0 ? (
            <p className={styles.empty} data-testid="invite-empty">
              No invites yet.
            </p>
          ) : (
            <ul className={styles.list} data-testid="invite-list">
              {invites.map((invite) => {
                const expiry = expiryLabel(invite);
                return (
                  <li
                    key={invite.id}
                    className={styles.item}
                    data-testid="invite-item"
                    data-status={invite.status}
                  >
                    <div className={styles.itemMain}>
                      <span className={styles.itemLabel}>{invite.label ?? "No name"}</span>
                      <span className={`${styles.status} ${statusClass(invite.status)}`}>
                        {INVITE_STATUS_LABELS[invite.status]}
                      </span>
                    </div>
                    {expiry !== null || invite.status === "waiting" ? (
                      <div className={styles.itemMeta}>
                        {expiry !== null ? (
                          <time
                            dateTime={invite.expiresAt}
                            className={styles.expiry}
                            data-testid="invite-expiry"
                          >
                            {expiry}
                          </time>
                        ) : null}
                        {invite.status === "waiting" ? (
                          <button
                            type="button"
                            className={styles.cancelButton}
                            disabled={cancelingId !== null}
                            aria-busy={cancelingId === invite.id ? true : undefined}
                            onClick={() => void handleCancel(invite.id)}
                            data-testid="invite-cancel"
                          >
                            {cancelingId === invite.id ? (
                              <>
                                <Loader2 className={styles.spinner} aria-hidden="true" size={14} />
                                Canceling…
                              </>
                            ) : (
                              <>
                                <X aria-hidden="true" size={15} strokeWidth={1.8} />
                                Cancel
                              </>
                            )}
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
