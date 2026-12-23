"use client";

import { useUpdateHold } from "@/components/offline/use-update-hold";
import { CircleDot } from "lucide-react";
import { useId, useRef, useState, type FormEvent } from "react";
import {
  FEEDBACK_ISSUE_BODY_MAX,
  FEEDBACK_ISSUE_TITLE_MAX,
  defaultGithubIssueDraft,
  parseLabelsInput,
  type BugReportContext,
  type FeedbackType,
  type GithubIssueDraft,
} from "@/lib/feedback";
import { createGithubIssueRequest } from "@/lib/feedback-api";
import { FeedbackModal } from "./feedback-modal";
import styles from "./feedback-dialog.module.css";

export interface GithubIssueDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly feedbackId: string;
  readonly type: FeedbackType;
  readonly title: string;
  readonly description: string;
  readonly context: BugReportContext | null;
  readonly submittedBy: string | null;
  readonly onCreated: (issue: { readonly url: string; readonly number: number }) => void;
}

/** Admin dialog to preview/edit the GitHub issue before creating it (idempotent on the server). */
export function GithubIssueDialog(props: GithubIssueDialogProps) {
  if (!props.open) return null;
  return <GithubIssueDialogInner {...props} />;
}

function GithubIssueDialogInner({
  onClose,
  feedbackId,
  type,
  title,
  description,
  context,
  submittedBy,
  onCreated,
}: GithubIssueDialogProps) {
  const titleId = useId();
  const bodyId = useId();
  const labelsId = useId();
  const titleInput = useRef<HTMLInputElement>(null);
  const initial: GithubIssueDraft = defaultGithubIssueDraft({
    type,
    title,
    description,
    context,
    submittedBy,
  });
  const [issueTitle, setIssueTitle] = useState(initial.title);
  const [body, setBody] = useState(initial.body);
  const [labels, setLabels] = useState(initial.labels);
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  useUpdateHold(issueTitle !== initial.title || body !== initial.body ? "unsaved" : null);

  const titleError = touched && issueTitle.trim() === "" ? "Add an issue title." : null;
  const bodyError = touched && body.trim() === "" ? "Add an issue body." : null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTouched(true);
    setError(null);
    if (issueTitle.trim() === "" || body.trim() === "") return;
    setPending(true);
    try {
      const issue = await createGithubIssueRequest(feedbackId, {
        title: issueTitle.trim(),
        body: body.trim(),
        labels: parseLabelsInput(labels),
      });
      onCreated({ url: issue.url, number: issue.number });
      onClose();
    } catch (caught) {
      setError(
        caught instanceof Error && caught.message !== ""
          ? caught.message
          : "The GitHub issue couldn't be created. Try again.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <FeedbackModal
      title="Create GitHub issue"
      description="Edit the title, body and labels before sending it to GitHub."
      onClose={onClose}
      busy={pending}
      testId="github-issue-dialog"
      initialFocusRef={titleInput}
    >
      <form className={styles.form} onSubmit={submit} noValidate>
        <fieldset className={styles.fieldset} disabled={pending}>
          <div className={styles.field}>
            <div className={styles.labelRow}>
              <label htmlFor={titleId} className={styles.label}>
                Issue title
              </label>
              <span className={styles.counter}>
                {issueTitle.length} / {FEEDBACK_ISSUE_TITLE_MAX}
              </span>
            </div>
            <input
              ref={titleInput}
              id={titleId}
              className={styles.input}
              value={issueTitle}
              maxLength={FEEDBACK_ISSUE_TITLE_MAX}
              aria-required="true"
              aria-invalid={titleError !== null || undefined}
              aria-describedby={titleError !== null ? `${titleId}-error` : undefined}
              data-testid="github-issue-title"
              onChange={(event) => setIssueTitle(event.target.value)}
            />
            {titleError !== null ? (
              <p id={`${titleId}-error`} className={styles.error} role="alert">
                {titleError}
              </p>
            ) : null}
          </div>

          <div className={styles.field}>
            <div className={styles.labelRow}>
              <label htmlFor={bodyId} className={styles.label}>
                Body · Markdown
              </label>
              <span className={styles.counter}>
                {body.length.toLocaleString("en-US")} /{" "}
                {FEEDBACK_ISSUE_BODY_MAX.toLocaleString("en-US")}
              </span>
            </div>
            <textarea
              id={bodyId}
              className={`${styles.input} ${styles.textarea} ${styles.issueBody}`}
              value={body}
              rows={10}
              maxLength={FEEDBACK_ISSUE_BODY_MAX}
              aria-required="true"
              aria-invalid={bodyError !== null || undefined}
              aria-describedby={bodyError !== null ? `${bodyId}-error` : undefined}
              data-testid="github-issue-body"
              onChange={(event) => setBody(event.target.value)}
            />
            {bodyError !== null ? (
              <p id={`${bodyId}-error`} className={styles.error} role="alert">
                {bodyError}
              </p>
            ) : null}
          </div>

          <div className={styles.field}>
            <label htmlFor={labelsId} className={styles.label}>
              Labels · comma-separated
            </label>
            <input
              id={labelsId}
              className={styles.input}
              value={labels}
              placeholder="bug, craft"
              data-testid="github-issue-labels"
              onChange={(event) => setLabels(event.target.value)}
            />
            <p className={styles.hint}>Leave empty for no labels.</p>
          </div>
        </fieldset>

        {error !== null ? (
          <p className={styles.sendError} role="alert" data-testid="github-issue-error">
            {error}
          </p>
        ) : null}

        <div className={styles.actions}>
          <button
            type="button"
            className="btn btn-secondary"
            data-testid="github-issue-cancel"
            disabled={pending}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="submit"
            className={`btn btn-primary ${styles.submit}`}
            data-testid="github-issue-submit"
            disabled={pending}
          >
            <CircleDot aria-hidden="true" size={16} strokeWidth={1.9} />
            {pending ? "Creating…" : "Create issue"}
          </button>
        </div>
      </form>
    </FeedbackModal>
  );
}
