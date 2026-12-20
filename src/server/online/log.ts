/**
 * Logs estruturados (JSON por linha) do servidor online (#995). Campos
 * sensíveis são redigidos e erros gravam só nome/mensagem (nunca stack ou
 * token), para os logs do container serem seguros de coletar.
 */

export type OnlineLogLevel = "info" | "warn" | "error";

export interface OnlineLogger {
  info(event: string, fields?: Readonly<Record<string, unknown>>): void;
  warn(event: string, fields?: Readonly<Record<string, unknown>>): void;
  error(event: string, fields?: Readonly<Record<string, unknown>>): void;
}

export interface StructuredLoggerOptions {
  readonly write?: (line: string) => void;
  readonly now?: () => number;
}

const SENSITIVE_TEXT =
  /\b(token|password|passwd|secret|api[_-]?key|authorization)\b(\s*[:=]\s*)(?!Bearer\b|\[redacted\])([^\s,;]+)/gi;
const BEARER_TOKEN = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const SENSITIVE_FIELD = /token|password|passwd|secret|authorization|cookie|api[_-]?key|stack/i;

/** Replaces token-like key/value pairs and Bearer credentials in free text. */
export function redactSensitiveText(text: string): string {
  return text.replace(BEARER_TOKEN, "Bearer [redacted]").replace(SENSITIVE_TEXT, "$1$2[redacted]");
}

/** Safe one-line error description: no stack, no newline, no token. */
export function errorSummary(error: unknown): string {
  let message: string;
  if (error instanceof Error) {
    const firstLine = error.message.split(/\r?\n/, 1)[0] ?? "";
    message = `${error.name}: ${firstLine}`;
  } else {
    message = String(error);
  }
  const oneLine = message.split(/\r?\n/, 1)[0] ?? "";
  return redactSensitiveText(oneLine.length > 500 ? `${oneLine.slice(0, 497)}...` : oneLine);
}

function sanitizeValue(value: unknown, depth: number): unknown {
  if (value === null) return null;
  if (typeof value === "string") return redactSensitiveText(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (value instanceof Error) return errorSummary(value);
  if (Array.isArray(value)) {
    if (depth <= 0) return "[truncated]";
    return value.slice(0, 20).map((item) => sanitizeValue(item, depth - 1));
  }
  if (typeof value === "object") {
    if (depth <= 0) return "[truncated]";
    const output: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_FIELD.test(key)) {
        output[key] = "[redacted]";
        continue;
      }
      if (entry === undefined) continue;
      output[key] = sanitizeValue(entry, depth - 1);
    }
    return output;
  }
  if (value === undefined) return undefined;
  return redactSensitiveText(String(value));
}

function sanitizeFields(
  fields: Readonly<Record<string, unknown>> | undefined,
): Record<string, unknown> {
  if (fields === undefined) return {};
  const output: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (SENSITIVE_FIELD.test(key)) {
      output[key] = "[redacted]";
      continue;
    }
    if (value === undefined) continue;
    output[key] = sanitizeValue(value, 4);
  }
  return output;
}

export function createStructuredLogger(options: StructuredLoggerOptions = {}): OnlineLogger {
  const now = options.now ?? (() => Date.now());
  const write = options.write ?? ((line: string) => process.stdout.write(`${line}\n`));
  const emit = (
    level: OnlineLogLevel,
    event: string,
    fields?: Readonly<Record<string, unknown>>,
  ): void => {
    const entry = {
      ...sanitizeFields(fields),
      time: new Date(now()).toISOString(),
      level,
      event,
    };
    try {
      write(JSON.stringify(entry));
    } catch {
      // Logging must never take the server down.
    }
  };
  return {
    info: (event, fields) => emit("info", event, fields),
    warn: (event, fields) => emit("warn", event, fields),
    error: (event, fields) => emit("error", event, fields),
  };
}
