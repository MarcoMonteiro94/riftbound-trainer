"use client";

import { useUpdateHold } from "@/components/offline/use-update-hold";
import { Bug, CheckCircle2, ImagePlus, MessageSquare, Trash2 } from "lucide-react";
import { useId, useRef, useState, type FormEvent, type RefObject } from "react";
import {
  FEEDBACK_DESCRIPTION_MAX,
  FEEDBACK_TITLE_MAX,
  FEEDBACK_TYPE_LABELS,
  formatFileSize,
  summarizeBugContext,
  validateScreenshotFile,
  type BugReportContext,
  type FeedbackType,
} from "@/lib/feedback";
import { submitFeedbackRequest } from "@/lib/feedback-api";
import { uploadFeedbackScreenshot } from "@/lib/feedback-upload";
import { FeedbackModal } from "./feedback-modal";
import styles from "./feedback-dialog.module.css";

export interface FeedbackDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  /** Dialog heading; defaults to "New feedback" (or "Report a bug" for bug reports). */
  readonly heading?: string;
  readonly intro?: string;
  readonly defaultType?: FeedbackType;
  readonly context?: BugReportContext | null;
  /** Called once the API accepted the feedback (before the success view closes). */
  readonly onSubmitted?: (id: string) => void;
  /** Focus fallback when the opener is hidden while the dialog is open. */
  readonly returnFocusFallbackRef?: RefObject<HTMLElement | null>;
}

/** Shared "New feedback" / "Report a bug" dialog with validation and success state. */
export function FeedbackDialog(props: FeedbackDialogProps) {
  if (!props.open) return null;
  return <FeedbackDialogInner {...props} />;
}

function contextLine(context: BugReportContext): string {
  const active = context.activePlayer === "you" ? "You" : "Opponent";
  const parts = [
    `Turn ${context.turn} · ${context.phase} phase`,
    `${active} active`,
    `You ${context.score.you} – ${context.score.opponent} Opponent`,
  ];
  if (context.seed !== undefined) parts.push(`Seed ${context.seed}`);
  if (context.roomCode !== undefined) parts.push(`Room ${context.roomCode}`);
  return parts.join(" · ");
}

function FeedbackDialogInner({
  onClose,
  heading,
  intro,
  defaultType = "feedback",
  context = null,
  onSubmitted,
  returnFocusFallbackRef,
}: FeedbackDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const titleInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [type, setType] = useState<FeedbackType>(defaultType);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [sentId, setSentId] = useState<string | null>(null);
  const written = title.trim() !== "" || description.trim() !== "" || file !== null;
  useUpdateHold(written && sentId === null ? "unsaved" : null);

  const bug = type === "bug";
  const titleError = touched && title.trim() === "" ? "Add a title." : null;
  const descriptionError = touched && description.trim() === "" ? "Describe what happened." : null;
  const contextRows = context === null ? [] : summarizeBugContext(context);
  const logLines =
    context === null || context.log.trim() === "" ? 0 : context.log.split("\n").length;

  function pickFile(event: React.ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0];
    event.target.value = "";
    if (picked === undefined) return;
    const error = validateScreenshotFile({
      name: picked.name,
      size: picked.size,
      type: picked.type,
    });
    if (error !== null) {
      setFile(null);
      setFileError(error);
      return;
    }
    setFileError(null);
    setFile(picked);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTouched(true);
    setSendError(null);
    if (title.trim() === "" || description.trim() === "") return;
    if (file !== null) {
      const error = validateScreenshotFile({
        name: file.name,
        size: file.size,
        type: file.type,
      });
      if (error !== null) {
        setFileError(error);
        return;
      }
    }
    setPending(true);
    try {
      let screenshotPath: string | undefined;
      if (file !== null) {
        const uploaded = await uploadFeedbackScreenshot(file);
        if (!uploaded.ok) {
          setSendError(uploaded.error);
          return;
        }
        screenshotPath = uploaded.path;
      }
      const created = await submitFeedbackRequest({
        type,
        title: title.trim(),
        description: description.trim(),
        ...(screenshotPath === undefined ? {} : { screenshotPath }),
        ...(context === null ? {} : { context }),
      });
      setSentId(created.id);
      onSubmitted?.(created.id);
    } catch (error) {
      setSendError(
        error instanceof Error && error.message !== ""
          ? error.message
          : "Couldn't send your feedback. Your text is still here, so try again.",
      );
    } finally {
      setPending(false);
    }
  }

  const dialogTitle = heading ?? (bug ? "Report a bug" : "New feedback");
  const dialogIntro =
    intro ??
    (bug
      ? "Describe what went wrong. The match snapshot and log are attached automatically."
      : "Found a bug or have an idea? We read every one.");

  const sentView = (
    <div className={styles.sent} role="status" data-testid="feedback-sent">
      <span className={styles.sentIcon} aria-hidden="true">
        <CheckCircle2 size={28} strokeWidth={1.8} />
      </span>
      <p className={styles.sentTitle}>
        {bug ? "Thanks — your bug report was sent." : "Thanks — your feedback was sent."}
      </p>
      <p className={styles.sentText}>
        {context !== null
          ? "The match snapshot and log were attached so the team can reproduce it."
          : "The team can read it in Feedback and reply there."}
      </p>
      <div className={styles.actions}>
        <button
          type="button"
          className="btn btn-primary"
          data-testid="feedback-sent-close"
          onClick={onClose}
        >
          Close
        </button>
      </div>
    </div>
  );

  return (
    <FeedbackModal
      title={sentId !== null ? (bug ? "Bug report sent" : "Feedback sent") : dialogTitle}
      description={sentId !== null ? undefined : dialogIntro}
      onClose={onClose}
      busy={sentId === null && pending}
      testId="feedback-dialog"
      initialFocusRef={sentId === null ? titleInput : undefined}
      returnFocusFallbackRef={returnFocusFallbackRef}
    >
      {sentId !== null ? (
        sentView
      ) : (
        <form className={styles.form} onSubmit={submit} noValidate>
          <fieldset className={styles.fieldset} disabled={pending}>
            <div className={styles.field}>
              <span className={styles.label} id={`${titleId}-type-label`}>
                Type
              </span>
              <div
                className={styles.segmented}
                role="group"
                aria-labelledby={`${titleId}-type-label`}
              >
                {(["bug", "feedback"] as const).map((option) => (
                  <button
                    key={option}
                    type="button"
                    className={styles.segment}
                    aria-pressed={type === option}
                    data-testid={`feedback-type-${option}`}
                    onClick={() => setType(option)}
                  >
                    {option === "bug" ? (
                      <Bug aria-hidden="true" size={15} strokeWidth={1.9} />
                    ) : (
                      <MessageSquare aria-hidden="true" size={15} strokeWidth={1.9} />
                    )}
                    <span>{FEEDBACK_TYPE_LABELS[option]}</span>
                  </button>
                ))}
              </div>
            </div>

            {context !== null ? (
              <div className={styles.contextBox} data-testid="bug-context-preview">
                <p className={styles.contextTitle}>Match snapshot attached</p>
                <p className={styles.contextLine}>{contextLine(context)}</p>
                <p className={styles.contextNote}>
                  {logLines > 0
                    ? `Includes the recent match log (${logLines} ${logLines === 1 ? "line" : "lines"}).`
                    : "Includes the match moment and recent log."}
                  {contextRows.length > 0
                    ? ` ${context.screen === "online" ? "Online" : "Practice"} screen.`
                    : ""}
                </p>
              </div>
            ) : null}

            <div className={styles.field}>
              <div className={styles.labelRow}>
                <label htmlFor={titleId} className={styles.label}>
                  Title
                </label>
                <span className={styles.counter}>
                  {title.length} / {FEEDBACK_TITLE_MAX}
                </span>
              </div>
              <input
                ref={titleInput}
                id={titleId}
                className={styles.input}
                value={title}
                maxLength={FEEDBACK_TITLE_MAX}
                placeholder={bug ? "What went wrong?" : "What's on your mind?"}
                aria-required="true"
                aria-invalid={titleError !== null || undefined}
                aria-describedby={titleError !== null ? `${titleId}-error` : undefined}
                data-testid="feedback-title"
                onChange={(event) => setTitle(event.target.value)}
              />
              {titleError !== null ? (
                <p id={`${titleId}-error`} className={styles.error} role="alert">
                  {titleError}
                </p>
              ) : null}
            </div>

            <div className={styles.field}>
              <div className={styles.labelRow}>
                <label htmlFor={descriptionId} className={styles.label}>
                  Description
                </label>
                <span className={styles.counter}>
                  {description.length.toLocaleString("en-US")} /{" "}
                  {FEEDBACK_DESCRIPTION_MAX.toLocaleString("en-US")}
                </span>
              </div>
              <textarea
                id={descriptionId}
                className={`${styles.input} ${styles.textarea}`}
                value={description}
                rows={5}
                maxLength={FEEDBACK_DESCRIPTION_MAX}
                placeholder={
                  bug
                    ? "Steps to reproduce, expected vs actual behavior…"
                    : "Tell us more about your suggestion…"
                }
                aria-required="true"
                aria-invalid={descriptionError !== null || undefined}
                aria-describedby={descriptionError !== null ? `${descriptionId}-error` : undefined}
                data-testid="feedback-description"
                onChange={(event) => setDescription(event.target.value)}
              />
              {descriptionError !== null ? (
                <p id={`${descriptionId}-error`} className={styles.error} role="alert">
                  {descriptionError}
                </p>
              ) : null}
            </div>

            <div className={styles.field}>
              <span className={styles.label}>Screenshot · optional</span>
              <input
                ref={fileInput}
                type="file"
                accept="image/*"
                className={styles.fileInput}
                tabIndex={-1}
                aria-hidden="true"
                data-testid="feedback-screenshot-input"
                onChange={pickFile}
              />
              {file !== null ? (
                <div className={styles.fileRow} data-testid="feedback-screenshot-file">
                  <ImagePlus aria-hidden="true" size={16} strokeWidth={1.8} />
                  <span className={styles.fileName}>{file.name}</span>
                  <span className={styles.fileSize}>{formatFileSize(file.size)}</span>
                  <button
                    type="button"
                    className={styles.fileRemove}
                    aria-label="Remove screenshot"
                    onClick={() => setFile(null)}
                  >
                    <Trash2 aria-hidden="true" size={15} strokeWidth={1.8} />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className={styles.filePick}
                  data-testid="feedback-screenshot-pick"
                  onClick={() => fileInput.current?.click()}
                >
                  <ImagePlus aria-hidden="true" size={16} strokeWidth={1.8} />
                  Attach screenshot
                </button>
              )}
              <p className={styles.hint}>PNG, JPG, WebP or GIF, up to 5 MB.</p>
              {fileError !== null ? (
                <p className={styles.error} role="alert" data-testid="feedback-file-error">
                  {fileError}
                </p>
              ) : null}
            </div>
          </fieldset>

          {sendError !== null ? (
            <p className={styles.sendError} role="alert" data-testid="feedback-send-error">
              {sendError}
            </p>
          ) : null}

          <div className={styles.actions}>
            <button
              type="button"
              className="btn btn-secondary"
              data-testid="feedback-cancel"
              disabled={pending}
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="submit"
              className={`btn btn-primary ${styles.submit}`}
              data-testid="feedback-submit"
              disabled={pending}
            >
              {pending ? "Sending…" : bug ? "Send bug report" : "Send feedback"}
            </button>
          </div>
        </form>
      )}
    </FeedbackModal>
  );
}
