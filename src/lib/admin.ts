/**
 * Admin allowlist (issue #1210): emails in `ADMIN_EMAILS` (comma-separated,
 * case-insensitive) may answer/close feedback and open GitHub issues.
 * Pure so tests can pass their own env; never import this into client code.
 */

export function parseAdminEmails(raw: string | undefined): readonly string[] {
  if (raw === undefined) return [];
  return raw
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter((email) => email.length > 0);
}

export function isAdminEmail(
  email: string | null | undefined,
  raw: string | undefined = process.env.ADMIN_EMAILS,
): boolean {
  const normalized = email?.trim().toLowerCase();
  if (normalized === undefined || normalized === "") return false;
  return parseAdminEmails(raw).includes(normalized);
}
