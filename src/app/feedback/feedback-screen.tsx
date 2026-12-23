"use client";

import {
  ArrowLeft,
  Bug,
  ChevronRight,
  ExternalLink,
  CircleDot,
  MessageSquare,
  MessageSquarePlus,
  Plus,
  RefreshCw,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  FEEDBACK_STATUS_FILTERS,
  FEEDBACK_STATUS_FILTER_LABELS,
  FEEDBACK_STATUS_LABELS,
  FEEDBACK_TYPE_LABELS,
  FEEDBACK_TYPE_SHORT_LABELS,
  feedbackLandingHref,
  feedbackListHref,
  formatFeedbackDate,
  summarizeBugContext,
  type FeedbackDetailPayload,
  type FeedbackListPayload,
  type FeedbackStatus,
  type FeedbackStatusFilter,
} from "@/lib/feedback";
import {
  fetchFeedbackDetail,
  fetchFeedbackList,
  updateFeedbackStatusRequest,
} from "@/lib/feedback-api";
import { redirectToLogin } from "@/lib/auth/client";
import { FeedbackDialog } from "@/components/feedback/feedback-dialog";
import { GithubIssueDialog } from "@/components/feedback/github-issue-dialog";
import styles from "./feedback.module.css";

function isUnauthorized(error: unknown): boolean {
  return (
    error !== null &&
    typeof error === "object" &&
    "status" in error &&
    (error as { status?: unknown }).status === 401
  );
}

function isNotFound(error: unknown): boolean {
  return (
    error !== null &&
    typeof error === "object" &&
    "status" in error &&
    (error as { status?: unknown }).status === 404
  );
}

export function StatusBadge({ status }: { readonly status: FeedbackStatus }) {
  return (
    <span className={styles.statusBadge} data-status={status} data-testid="feedback-status">
      {FEEDBACK_STATUS_LABELS[status]}
    </span>
  );
}

function TypeLabel({ type }: { readonly type: "bug" | "feedback" }) {
  return (
    <span className={styles.typeChip} data-type={type}>
      {type === "bug" ? (
        <Bug aria-hidden="true" size={13} strokeWidth={1.9} />
      ) : (
        <MessageSquare aria-hidden="true" size={13} strokeWidth={1.9} />
      )}
      {FEEDBACK_TYPE_SHORT_LABELS[type]}
    </span>
  );
}

/* ---------------------------------------------------------------- */
/*  /feedback list                                                  */
/* ---------------------------------------------------------------- */

type ListState =
  | { readonly kind: "loading" }
  | { readonly kind: "error" }
  | { readonly kind: "unauthorized" }
  | {
      readonly kind: "ready";
      readonly data: FeedbackListPayload;
      readonly requestedPage: number;
    };

export interface FeedbackScreenProps {
  readonly initialStatus: FeedbackStatusFilter;
  readonly initialPage: number;
  readonly admin: boolean;
}

export function FeedbackScreen({ initialStatus, initialPage, admin }: FeedbackScreenProps) {
  const router = useRouter();
  const status = initialStatus;
  const page = initialPage;
  const [rawState, setState] = useState<ListState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [sentNotice, setSentNotice] = useState(false);
  const state: ListState =
    rawState.kind === "ready" && rawState.requestedPage !== page ? { kind: "loading" } : rawState;

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    fetchFeedbackList({ status, page }, controller.signal)
      .then((data) => {
        if (!active) return;
        setState({ kind: "ready", data, requestedPage: page });
        if (data.page !== page) {
          window.history.replaceState(null, "", feedbackListHref(status, data.page));
        }
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (error instanceof Error && error.name === "AbortError") return;
        if (isUnauthorized(error)) {
          setState({ kind: "unauthorized" });
          return;
        }
        setState({ kind: "error" });
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [status, page, attempt]);

  useEffect(() => {
    if (state.kind === "unauthorized") redirectToLogin();
  }, [state.kind]);

  const retry = useCallback(() => {
    setState({ kind: "loading" });
    setAttempt((value) => value + 1);
  }, []);

  const data = state.kind === "ready" ? state.data : null;
  const isAdmin = data?.admin ?? admin;

  return (
    <>
      <header className={styles.head}>
        <div className={styles.headCopy}>
          <p className="overline">Support</p>
          <h1 className={styles.title}>Feedback</h1>
          <p className={styles.lede}>
            {isAdmin
              ? "Every bug report and idea from players. Reply, close it, or turn it into a GitHub issue."
              : "Bug reports and ideas you send to the team. Replies and status changes show up here."}
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          data-testid="new-feedback-button"
          onClick={() => {
            setSentNotice(false);
            setDialogOpen(true);
          }}
        >
          <Plus aria-hidden="true" size={16} strokeWidth={2} />
          New feedback
        </button>
      </header>

      {sentNotice ? (
        <p className={styles.notice} role="status" data-testid="feedback-sent-notice">
          Feedback sent. It is listed below.
        </p>
      ) : null}

      {state.kind === "loading" ? (
        <div className={styles.loading} role="status" data-testid="feedback-loading">
          Loading feedback…
        </div>
      ) : null}

      {state.kind === "unauthorized" ? (
        <section className={styles.stateCard} role="alert" data-testid="feedback-session-expired">
          <h2 className={styles.stateTitle}>Your session has expired</h2>
          <p className={styles.muted}>Sign in again to see your feedback.</p>
          <div className={styles.stateActions}>
            <a href="/login?next=%2Ffeedback" className="btn btn-primary">
              Sign in
            </a>
          </div>
        </section>
      ) : null}

      {state.kind === "error" ? (
        <section className={styles.stateCard} role="alert" data-testid="feedback-error">
          <h2 className={styles.stateTitle}>Couldn&apos;t load feedback</h2>
          <p className={styles.muted}>Feedback is unavailable right now. Try again in a moment.</p>
          <div className={styles.stateActions}>
            <button
              type="button"
              className="btn btn-secondary"
              data-testid="feedback-retry"
              onClick={retry}
            >
              <RefreshCw aria-hidden="true" size={15} strokeWidth={1.9} />
              Try again
            </button>
          </div>
        </section>
      ) : null}

      {state.kind === "ready" ? (
        <>
          <nav
            className={styles.filters}
            aria-label="Filter feedback by status"
            data-testid="feedback-filters"
          >
            {FEEDBACK_STATUS_FILTERS.map((filter) => {
              const active = filter === status;
              return (
                <Link
                  key={filter}
                  href={feedbackListHref(filter, 1)}
                  className={styles.filterLink}
                  aria-current={active ? "page" : undefined}
                  data-active={active ? "true" : undefined}
                  data-testid={`feedback-filter-${filter}`}
                  onClick={() => setSentNotice(false)}
                >
                  <span>{FEEDBACK_STATUS_FILTER_LABELS[filter]}</span>
                  <span className={styles.filterCount} data-testid={`feedback-count-${filter}`}>
                    {state.data.counts[filter]}
                  </span>
                </Link>
              );
            })}
          </nav>

          <section className={styles.listSection} aria-labelledby="feedback-list-title">
            <div className={styles.sectionHead}>
              <h2 id="feedback-list-title" className={styles.sectionTitle}>
                {isAdmin ? "All feedback" : "Your feedback"}
              </h2>
              <span className={styles.sectionCount} data-testid="feedback-total">
                {state.data.total} {state.data.total === 1 ? "item" : "items"}
              </span>
            </div>

            {state.data.items.length === 0 ? (
              <div className={styles.empty} data-testid="feedback-empty">
                <span className={styles.emptyIcon} aria-hidden="true">
                  <MessageSquarePlus size={24} strokeWidth={1.8} />
                </span>
                <h3 className={styles.emptyTitle}>
                  {status === "all"
                    ? isAdmin
                      ? "No feedback yet"
                      : "You haven't sent any feedback yet"
                    : `No ${FEEDBACK_STATUS_LABELS[status].toLowerCase()} feedback`}
                </h3>
                <p className={styles.muted}>
                  {status === "all"
                    ? isAdmin
                      ? "Bug reports and ideas from players land here."
                      : "Found a bug or have an idea? Send it with the button above."
                    : "Try another status filter to see the rest."}
                </p>
                {status !== "all" ? (
                  <Link
                    href="/feedback"
                    className="btn btn-secondary"
                    data-testid="feedback-show-all"
                    onClick={() => setSentNotice(false)}
                  >
                    Show all
                  </Link>
                ) : null}
              </div>
            ) : (
              <ul className={styles.list} data-testid="feedback-list">
                {state.data.items.map((item) => (
                  <li key={item.id}>
                    <Link
                      href={`/feedback/${item.id}`}
                      className={styles.row}
                      data-testid="feedback-item"
                      data-status={item.status}
                    >
                      <span className={styles.rowTypeIcon} aria-hidden="true">
                        {item.type === "bug" ? (
                          <Bug size={17} strokeWidth={1.8} />
                        ) : (
                          <MessageSquare size={17} strokeWidth={1.8} />
                        )}
                      </span>
                      <span className={styles.rowMain}>
                        <span className={styles.rowTop}>
                          <span className={styles.rowTitle}>{item.title}</span>
                          <StatusBadge status={item.status} />
                          {item.githubIssueNumber !== null ? (
                            <span
                              className={styles.issueChip}
                              title={`GitHub issue #${item.githubIssueNumber}`}
                            >
                              <CircleDot aria-hidden="true" size={11} strokeWidth={1.9} />#
                              {item.githubIssueNumber}
                            </span>
                          ) : null}
                          {item.hasContext ? (
                            <span className={styles.contextChip}>Match snapshot</span>
                          ) : null}
                        </span>
                        <span className={styles.rowMeta}>
                          {isAdmin ? (
                            <span data-testid="feedback-author">
                              {item.submittedBy?.trim() || "Player"}
                            </span>
                          ) : null}
                          <span>{FEEDBACK_TYPE_LABELS[item.type]}</span>
                          <span>{formatFeedbackDate(item.createdAt)}</span>
                        </span>
                      </span>
                      <ChevronRight
                        aria-hidden="true"
                        size={16}
                        strokeWidth={1.8}
                        className={styles.rowChevron}
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            )}

            {state.data.totalPages > 1 ? (
              <nav
                className={styles.pagination}
                aria-label="Feedback pages"
                data-testid="feedback-pagination"
              >
                {state.data.page > 1 ? (
                  <Link
                    href={feedbackListHref(status, state.data.page - 1)}
                    className="btn btn-secondary"
                    data-testid="feedback-prev"
                    onClick={() => setSentNotice(false)}
                  >
                    Previous
                  </Link>
                ) : (
                  <span className={`btn btn-secondary ${styles.disabledPage}`} aria-disabled="true">
                    Previous
                  </span>
                )}
                <span className={styles.pageLabel}>
                  Page {state.data.page} of {state.data.totalPages}
                </span>
                {state.data.page < state.data.totalPages ? (
                  <Link
                    href={feedbackListHref(status, state.data.page + 1)}
                    className="btn btn-secondary"
                    data-testid="feedback-next"
                    onClick={() => setSentNotice(false)}
                  >
                    Next
                  </Link>
                ) : (
                  <span className={`btn btn-secondary ${styles.disabledPage}`} aria-disabled="true">
                    Next
                  </span>
                )}
              </nav>
            ) : null}
          </section>
        </>
      ) : null}

      <FeedbackDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        defaultType="feedback"
        onSubmitted={() => {
          setSentNotice(true);
          if ((status === "all" || status === "open") && page === 1) {
            setAttempt((value) => value + 1);
          } else {
            router.replace(feedbackLandingHref(status));
          }
        }}
      />
    </>
  );
}

/* ---------------------------------------------------------------- */
/*  /feedback/[id] detail                                           */
/* ---------------------------------------------------------------- */

type DetailState =
  | { readonly kind: "loading" }
  | { readonly kind: "not-found" }
  | { readonly kind: "error" }
  | { readonly kind: "unauthorized" }
  | { readonly kind: "ready"; readonly item: FeedbackDetailPayload };

export interface FeedbackDetailScreenProps {
  readonly id: string;
}

export function FeedbackDetailScreen({ id }: FeedbackDetailScreenProps) {
  const [state, setState] = useState<DetailState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    fetchFeedbackDetail(id, controller.signal)
      .then((item) => {
        if (!active) return;
        setState({ kind: "ready", item });
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (error instanceof Error && error.name === "AbortError") return;
        if (isUnauthorized(error)) {
          setState({ kind: "unauthorized" });
          return;
        }
        if (isNotFound(error)) {
          setState({ kind: "not-found" });
          return;
        }
        setState({ kind: "error" });
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [id, attempt]);

  useEffect(() => {
    if (state.kind === "unauthorized") redirectToLogin();
  }, [state.kind]);

  const retry = useCallback(() => {
    setState({ kind: "loading" });
    setAttempt((value) => value + 1);
  }, []);

  const updateItem = useCallback((item: FeedbackDetailPayload) => {
    setState({ kind: "ready", item });
  }, []);

  return (
    <div className={styles.detailPage} data-testid="feedback-detail" data-state={state.kind}>
      <Link href="/feedback" className={styles.backLink} data-testid="feedback-back">
        <ArrowLeft aria-hidden="true" size={15} strokeWidth={1.8} />
        Back to feedback
      </Link>

      {state.kind === "loading" ? (
        <div className={styles.loading} role="status" data-testid="feedback-detail-loading">
          Loading feedback…
        </div>
      ) : null}

      {state.kind === "not-found" ? (
        <section className={styles.stateCard} data-testid="feedback-not-found">
          <h1 className={styles.stateTitle}>Feedback not found</h1>
          <p className={styles.muted}>
            This feedback doesn&apos;t exist, or it isn&apos;t part of your account.
          </p>
          <div className={styles.stateActions}>
            <Link href="/feedback" className="btn btn-secondary">
              Back to feedback
            </Link>
          </div>
        </section>
      ) : null}

      {state.kind === "error" ? (
        <section className={styles.stateCard} role="alert" data-testid="feedback-detail-error">
          <h1 className={styles.stateTitle}>Couldn&apos;t load this feedback</h1>
          <p className={styles.muted}>It is unavailable right now. Try again in a moment.</p>
          <div className={styles.stateActions}>
            <button
              type="button"
              className="btn btn-secondary"
              data-testid="feedback-detail-retry"
              onClick={retry}
            >
              <RefreshCw aria-hidden="true" size={15} strokeWidth={1.9} />
              Try again
            </button>
          </div>
        </section>
      ) : null}

      {state.kind === "unauthorized" ? (
        <section
          className={styles.stateCard}
          role="alert"
          data-testid="feedback-detail-session-expired"
        >
          <h1 className={styles.stateTitle}>Your session has expired</h1>
          <p className={styles.muted}>Sign in again to see this feedback.</p>
          <div className={styles.stateActions}>
            <a href="/login?next=%2Ffeedback" className="btn btn-primary">
              Sign in
            </a>
          </div>
        </section>
      ) : null}

      {state.kind === "ready" ? (
        <FeedbackDetailContent item={state.item} onUpdated={updateItem} />
      ) : null}
    </div>
  );
}

/** The private screenshot (#1465): a short text replaces it when it can't be loaded. */
function ScreenshotCard({ url }: { readonly url: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <section className={styles.card} aria-labelledby="feedback-screenshot-title">
      <div className={styles.cardHeadRow}>
        <h2 id="feedback-screenshot-title" className={styles.cardTitle}>
          Screenshot
        </h2>
        {failed ? null : (
          <a href={url} target="_blank" rel="noopener noreferrer" className={styles.inlineLink}>
            Open full size
            <ExternalLink aria-hidden="true" size={13} strokeWidth={1.8} />
          </a>
        )}
      </div>
      {failed ? (
        <p className={styles.muted} data-testid="feedback-screenshot-unavailable">
          Screenshot unavailable right now.
        </p>
      ) : (
        <a href={url} target="_blank" rel="noopener noreferrer" className={styles.screenshotFrame}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={url}
            alt="Feedback screenshot"
            className={styles.screenshot}
            data-testid="feedback-screenshot"
            onError={() => setFailed(true)}
          />
        </a>
      )}
    </section>
  );
}

function FeedbackDetailContent({
  item,
  onUpdated,
}: {
  readonly item: FeedbackDetailPayload;
  readonly onUpdated: (item: FeedbackDetailPayload) => void;
}) {
  const [issueDialogOpen, setIssueDialogOpen] = useState(false);
  const [issueNotice, setIssueNotice] = useState<string | null>(null);
  const [focusIssueLink, setFocusIssueLink] = useState(false);
  const issueLinkRef = useRef<HTMLAnchorElement>(null);
  const context = item.context;
  const rows = context === null ? [] : summarizeBugContext(context);
  const submittedBy = item.submittedBy?.trim() || "Player";
  const logLines =
    context === null || context.log.trim() === "" ? 0 : context.log.split("\n").length;

  useEffect(() => {
    if (!focusIssueLink) return;
    const link = issueLinkRef.current;
    if (link === null) return;
    link.focus({ preventScroll: true });
    setFocusIssueLink(false);
  }, [focusIssueLink, item.githubIssueUrl]);

  return (
    <>
      <header className={styles.detailHead}>
        <div className={styles.detailHeadCopy}>
          <p className="overline">Feedback</p>
          <h1 className={styles.detailTitle} data-testid="feedback-detail-title">
            {item.title}
          </h1>
          <div className={styles.detailMeta}>
            <TypeLabel type={item.type} />
            <StatusBadge status={item.status} />
            <span>Sent {formatFeedbackDate(item.createdAt)}</span>
            {item.admin ? <span>By {submittedBy}</span> : null}
          </div>
        </div>
      </header>

      <div className={styles.detailGrid}>
        <div className={styles.detailMain}>
          <section className={styles.card} aria-labelledby="feedback-description-title">
            <h2 id="feedback-description-title" className={styles.cardTitle}>
              Description
            </h2>
            <p className={styles.descriptionText} data-testid="feedback-detail-description">
              {item.description}
            </p>
          </section>

          {item.screenshotUrl !== null ? (
            <ScreenshotCard key={item.screenshotUrl} url={item.screenshotUrl} />
          ) : null}

          {context !== null ? (
            <section className={styles.card} aria-labelledby="feedback-context-title">
              <div className={styles.cardHeadRow}>
                <h2 id="feedback-context-title" className={styles.cardTitle}>
                  Match snapshot
                </h2>
                <span className={styles.snapshotNote}>
                  {context.screen === "online" ? "Online" : "Practice"}
                  {logLines > 0 ? ` · ${logLines} log ${logLines === 1 ? "line" : "lines"}` : ""}
                </span>
              </div>
              <dl className={styles.contextGrid} data-testid="feedback-context">
                {rows.map((row) => (
                  <div key={row.label} className={styles.contextRow}>
                    <dt>{row.label}</dt>
                    <dd
                      data-testid={`feedback-context-${row.label.toLowerCase().replaceAll(" ", "-")}`}
                    >
                      {row.value}
                    </dd>
                  </div>
                ))}
              </dl>
              <div className={styles.logWrap}>
                <h3 className={styles.logTitle}>Match log</h3>
                <pre
                  className={styles.log}
                  tabIndex={0}
                  aria-label="Match log"
                  data-testid="feedback-context-log"
                >
                  {context.log.trim() === "" ? "No log lines were captured." : context.log}
                </pre>
                {context.logTruncated ? (
                  <p className={styles.muted}>Earlier log lines were omitted.</p>
                ) : null}
              </div>
            </section>
          ) : null}

          <section className={styles.card} aria-labelledby="feedback-response-title">
            <h2 id="feedback-response-title" className={styles.cardTitle}>
              Response
            </h2>
            {item.adminResponse !== null ? (
              <>
                <p className={styles.responseText} data-testid="feedback-response">
                  {item.adminResponse}
                </p>
                {item.respondedAt !== null ? (
                  <p className={styles.responseMeta}>
                    Riftbound Trainer team · {formatFeedbackDate(item.respondedAt)}
                  </p>
                ) : null}
              </>
            ) : (
              <p className={styles.muted} data-testid="feedback-no-response">
                No response yet. We read every report; you&apos;ll see the reply here when the
                status changes.
              </p>
            )}
          </section>
        </div>

        <aside className={styles.detailAside} aria-label="Feedback actions">
          <section className={styles.card} aria-labelledby="feedback-status-title">
            <div className={styles.cardHeadRow}>
              <h2 id="feedback-status-title" className={styles.cardTitle}>
                Status
              </h2>
              <StatusBadge status={item.status} />
            </div>
            <p className={styles.muted}>
              Sent {formatFeedbackDate(item.createdAt)}
              {item.respondedAt !== null
                ? ` · Answered ${formatFeedbackDate(item.respondedAt)}`
                : ""}
            </p>
            {item.admin ? <AdminStatusControls item={item} onUpdated={onUpdated} /> : null}
          </section>

          {item.admin ? (
            <section className={styles.card} aria-labelledby="feedback-github-title">
              <div className={styles.cardHeadRow}>
                <h2 id="feedback-github-title" className={styles.cardTitle}>
                  GitHub issue
                </h2>
                <CircleDot aria-hidden="true" size={15} strokeWidth={1.8} />
              </div>
              {item.githubIssueUrl !== null && item.githubIssueNumber !== null ? (
                <a
                  ref={issueLinkRef}
                  href={item.githubIssueUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`btn btn-secondary ${styles.githubLink}`}
                  data-testid="github-issue-link"
                >
                  <CircleDot aria-hidden="true" size={15} strokeWidth={1.9} />
                  View GitHub issue #{item.githubIssueNumber}
                  <ExternalLink aria-hidden="true" size={13} strokeWidth={1.8} />
                </a>
              ) : (
                <>
                  <p className={styles.muted}>
                    Create a GitHub issue with the description and match snapshot pre-filled. You
                    can edit the title, body and labels first.
                  </p>
                  <button
                    type="button"
                    className={`btn btn-secondary ${styles.githubButton}`}
                    data-testid="github-issue-create"
                    onClick={() => {
                      setIssueNotice(null);
                      setIssueDialogOpen(true);
                    }}
                  >
                    <CircleDot aria-hidden="true" size={15} strokeWidth={1.9} />
                    Create GitHub issue
                  </button>
                </>
              )}
              {issueNotice !== null ? (
                <p className={styles.notice} role="status" data-testid="github-issue-notice">
                  {issueNotice}
                </p>
              ) : null}
            </section>
          ) : null}
        </aside>
      </div>

      {item.admin ? (
        <GithubIssueDialog
          open={issueDialogOpen}
          onClose={() => setIssueDialogOpen(false)}
          feedbackId={item.id}
          type={item.type}
          title={item.title}
          description={item.description}
          context={item.context}
          submittedBy={item.submittedBy}
          onCreated={(issue) => {
            onUpdated({
              ...item,
              githubIssueUrl: issue.url,
              githubIssueNumber: issue.number,
            });
            setIssueNotice(`Created GitHub issue #${issue.number}.`);
            setIssueDialogOpen(false);
            setFocusIssueLink(true);
          }}
        />
      ) : null}
    </>
  );
}

function AdminStatusControls({
  item,
  onUpdated,
}: {
  readonly item: FeedbackDetailPayload;
  readonly onUpdated: (item: FeedbackDetailPayload) => void;
}) {
  const [status, setStatus] = useState<FeedbackStatus>(item.status);
  const [response, setResponse] = useState(item.adminResponse ?? "");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const responseRef = useRef<HTMLTextAreaElement>(null);

  const currentResponse = (item.adminResponse ?? "").trim();
  const changed = status !== item.status || response.trim() !== currentResponse;
  const needsResponse = status !== "open";
  const missingResponse = needsResponse && response.trim() === "";

  async function save() {
    setError(null);
    setNotice(null);
    if (missingResponse) {
      setError("Write a response before resolving or closing feedback.");
      responseRef.current?.focus();
      return;
    }
    setPending(true);
    try {
      const next = await updateFeedbackStatusRequest(item.id, {
        status,
        ...(response.trim() === "" ? {} : { response: response.trim() }),
      });
      onUpdated(next);
      setStatus(next.status);
      setResponse(next.adminResponse ?? "");
      setNotice("Status updated.");
    } catch (caught) {
      setError(
        caught instanceof Error && caught.message !== ""
          ? caught.message
          : "Feedback couldn't be updated right now. Try again.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <div className={styles.adminControls} data-testid="admin-feedback-controls">
      <div className={styles.field}>
        <span className={styles.fieldLabel} id={`status-label-${item.id}`}>
          Set status
        </span>
        <div className={styles.segmented} role="group" aria-labelledby={`status-label-${item.id}`}>
          {(["open", "resolved", "closed"] as const).map((option) => (
            <button
              key={option}
              type="button"
              className={styles.segment}
              aria-pressed={status === option}
              data-testid={`admin-status-${option}`}
              disabled={pending}
              onClick={() => {
                setStatus(option);
                setError(null);
                setNotice(null);
              }}
            >
              {FEEDBACK_STATUS_LABELS[option]}
            </button>
          ))}
        </div>
      </div>

      <div className={styles.field}>
        <label htmlFor={`response-${item.id}`} className={styles.fieldLabel}>
          Response to user · {needsResponse ? "Required for Resolved and Closed" : "Optional"}
        </label>
        <textarea
          ref={responseRef}
          id={`response-${item.id}`}
          className={styles.textarea}
          rows={4}
          maxLength={5000}
          value={response}
          disabled={pending}
          placeholder="Tell them what happened or what changed…"
          aria-invalid={(error !== null && missingResponse) || undefined}
          aria-describedby={error !== null ? `response-error-${item.id}` : undefined}
          data-testid="admin-response"
          onChange={(event) => {
            setResponse(event.target.value);
            setError(null);
            setNotice(null);
          }}
        />
        {error !== null ? (
          <p
            id={`response-error-${item.id}`}
            className={styles.fieldError}
            role="alert"
            data-testid="admin-response-error"
          >
            {error}
          </p>
        ) : null}
      </div>

      <div className={styles.adminActions}>
        <button
          type="button"
          className={`btn btn-primary ${styles.saveButton}`}
          data-testid="admin-status-save"
          disabled={pending || !changed}
          onClick={save}
        >
          {pending ? "Saving…" : "Save status"}
        </button>
      </div>
      {notice !== null ? (
        <p className={styles.notice} role="status" data-testid="admin-status-notice">
          {notice}
        </p>
      ) : null}
    </div>
  );
}
