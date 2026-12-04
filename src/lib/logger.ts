// Structured JSON logger (prompt 16; 02-STANDARDS.md §S5 observability,
// §S1 logging). One line per event to stdout: timestamp, level, requestId
// and an event code, plus redacted meta. The redaction layer drops the
// keys that could carry review, reply, author-label, reference, credential
// or session data at any depth, and masks env secret values embedded in
// strings (X-SEC2). No vendor and no SDK: logs go to the host stdout only
// (prompt 16 forbids metrics/tracing/error-reporting SaaS that would
// receive review text). Stack traces are never logged.
export type LogLevel = "debug" | "info" | "warn" | "error";

export type LogMeta = Record<string, unknown>;

export interface Logger {
  debug(code: string, meta?: LogMeta): void;
  info(code: string, meta?: LogMeta): void;
  warn(code: string, meta?: LogMeta): void;
  error(code: string, meta?: LogMeta): void;
}

export interface LoggerOptions {
  level?: LogLevel;
  requestId?: string;
  /** Overrides the env-secret list when provided. */
  secrets?: readonly string[];
}

const LEVEL_ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

// Keys that must never reach a log line, matched case-insensitively and
// dropped wherever they appear (02-STANDARDS.md §S1; prompt 16 task list).
const REDACTED_KEYS: ReadonlySet<string> = new Set([
  "text",
  "body",
  "reply",
  "authorlabel",
  "externalreference",
  "password",
  "session",
  "cookie",
  "authorization",
]);

const REDACTED = "[redacted]";
const CIRCULAR = "[circular]";
const MAX_DEPTH = 12;

function envSecrets(): string[] {
  return [
    process.env.SESSION_SECRET,
    process.env.DATABASE_URL,
    process.env.DATABASE_URL_TEST,
  ].filter((value): value is string => typeof value === "string" && value.length >= 8);
}

function envLevel(): LogLevel {
  const value = process.env.LOG_LEVEL;
  return value === "debug" || value === "info" || value === "warn" || value === "error"
    ? value
    : "info";
}

function maskSecrets(value: string, secrets: readonly string[]): string {
  let out = value;
  for (const secret of secrets) {
    if (secret.length > 0) out = out.split(secret).join(REDACTED);
  }
  return out;
}

function redact(
  value: unknown,
  secrets: readonly string[],
  depth: number,
  seen: WeakSet<object>,
): unknown {
  if (depth > MAX_DEPTH) return CIRCULAR;
  if (typeof value === "string") return maskSecrets(value, secrets);
  if (value === null || typeof value !== "object") return value;
  if (seen.has(value)) return CIRCULAR;
  seen.add(value);
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) {
    // Name and masked message only — never the stack (§S1: no stack traces;
    // the message is masked so embedded secrets cannot ride along).
    return { name: value.name, message: maskSecrets(value.message, secrets) };
  }
  if (Array.isArray(value)) {
    return value.map((item) => redact(item, secrets, depth + 1, seen));
  }
  const out: LogMeta = {};
  for (const [key, item] of Object.entries(value as LogMeta)) {
    if (REDACTED_KEYS.has(key.toLowerCase())) continue; // drop the key entirely
    out[key] = redact(item, secrets, depth + 1, seen);
  }
  return out;
}

export function createLogger(options: LoggerOptions = {}): Logger {
  const level = options.level ?? envLevel();
  function emit(eventLevel: LogLevel, code: string, meta?: LogMeta): void {
    if (LEVEL_ORDER[eventLevel] < LEVEL_ORDER[level]) return;
    const secrets = options.secrets ?? envSecrets();
    const line: LogMeta = {
      timestamp: new Date().toISOString(),
      level: eventLevel,
      requestId: options.requestId,
      code,
      ...(meta ? (redact(meta, secrets, 0, new WeakSet()) as LogMeta) : {}),
    };
    process.stdout.write(`${JSON.stringify(line)}\n`);
  }
  return {
    debug: (code, meta) => emit("debug", code, meta),
    info: (code, meta) => emit("info", code, meta),
    warn: (code, meta) => emit("warn", code, meta),
    error: (code, meta) => emit("error", code, meta),
  };
}
