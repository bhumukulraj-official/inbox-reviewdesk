// Error envelope and status mapping (prompt 16; 02-STANDARDS.md §S6: one
// envelope `{ code, message, details? }`; 400/422 validation, 401, 403,
// 404, 409 stale version, 429 rate limit). Users never see stack traces,
// SQL or fixture contents: unknown errors collapse to a generic 500 and
// zod details carry path/code/message but never the received value.
import { z } from "zod";

import { AuthorizationError } from "@/domain/auth/guard";
import { StaleVersionError } from "@/domain/reply/assert-version";

export interface ErrorEnvelope {
  code: string;
  message: string;
  details?: unknown;
}

// A typed error with an explicit status/code — the shape route handlers
// throw for malformed requests (400), missing rows (404) and rate limits
// (429). Not a base class: one flat error type per concern.
export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

interface Mapped {
  status: number;
  envelope: ErrorEnvelope;
}

// zod v4 allows symbols in issue paths; the envelope is JSON, so stringify
// anything that is not already a string or number.
function pathSegment(segment: PropertyKey): string | number {
  return typeof segment === "string" || typeof segment === "number" ? segment : String(segment);
}

function zodDetails(
  error: z.ZodError,
): Array<{ path: Array<string | number>; code: string; message: string }> {
  return error.issues.map((issue) => ({
    path: issue.path.map(pathSegment),
    code: String(issue.code),
    message: issue.message,
  }));
}

function mapError(error: unknown): Mapped {
  if (error instanceof HttpError) {
    return {
      status: error.status,
      envelope: {
        code: error.code,
        message: error.message,
        ...(error.details !== undefined ? { details: error.details } : {}),
      },
    };
  }
  if (error instanceof AuthorizationError) {
    // Keeps the exact bodies prompt 15's guard tests pin.
    return {
      status: error.status,
      envelope: {
        code: error.status === 401 ? "unauthorized" : "forbidden",
        message: error.message,
      },
    };
  }
  if (error instanceof StaleVersionError) {
    return { status: 409, envelope: { code: "stale_version", message: error.message } };
  }
  if (error instanceof z.ZodError) {
    return {
      status: 422,
      envelope: {
        code: "validation_failed",
        message: "Validation failed",
        details: zodDetails(error),
      },
    };
  }
  // Unknown: generic 500. The original error stays server-side (logs),
  // never in the response.
  return { status: 500, envelope: { code: "internal_error", message: "Internal error" } };
}

export function mapErrorToResponse(error: unknown): Response {
  const { status, envelope } = mapError(error);
  return Response.json(envelope, { status });
}
