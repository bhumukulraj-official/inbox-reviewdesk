import { z } from "zod";

// Environment names follow docs/operations/DEPLOYMENT.md §Environment separation
// (final names are implementation-defined; adopted at scaffold, prompt 12).
// Rule-like names are version labels for versioned code constants (SPEC-LOCK G9).
const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_ORIGIN: z.url().default("http://localhost:3000"),
  // Required — no default. The app must fail fast when they are missing (prompt 12).
  DATABASE_URL: z
    .string()
    .min(1)
    .refine((v) => v.startsWith("postgresql://") || v.startsWith("postgres://"), {
      message: "must be a postgresql:// connection string",
    }),
  SESSION_SECRET: z.string().min(32, "must be at least 32 characters of random secret"),
  // Seed (RD-02/G3/G4/G5) — synthetic until the owner supplies an approved fixture.
  SEED_REVIEW_PATH: z.string().min(1).default("fixtures/seed-reviews.synthetic.json"),
  SEED_REVIEW_COUNT: z.coerce.number().int().min(1).max(500).default(500),
  SEED_FIXTURE_LABEL: z.enum(["synthetic", "client-approved"]).default("synthetic"),
  // Template fill (RD-01/G7)
  TEMPLATE_VERSION: z.string().min(1).default("1"),
  STAR_RATING_VARIABLES: z.string().min(1).default("authorLabel,businessName"),
  EMPTY_VARIABLE_POLICY: z.enum(["reject"]).default("reject"),
  // Queue behaviour (RD-03/G9)
  UNANSWERED_FIRST_RULE: z.string().min(1).default("unanswered-first-v1"),
  REVIEW_TIE_BREAK: z.string().min(1).default("oldest-reviewedat-then-seedid-v1"),
  REVIEW_FILTERS: z.string().min(1).default("unanswered,all"),
  ANSWERED_DEFINITION: z.string().min(1).default("fixture-answered-or-posted-v1"),
  // Posted semantics (RD-04 / ADR-004) — operator-confirmed; the app never publishes.
  POSTED_SEMANTICS: z.string().min(1).default("operator-confirmed-v1"),
  EXTERNAL_REFERENCE_RULE: z.string().min(1).default("optional-text-v1"),
  POSTED_CONFIRMATION_REQUIRED: z.enum(["true"]).default("true"),
  // Versioning and retention (RD-05) — 0 means "not approved": no automatic deletion.
  REPLY_VERSION_LIMIT: z.coerce.number().int().min(1).max(100).default(10),
  REPLY_RETENTION_DAYS: z.coerce.number().int().min(0).default(0),
  AUDIT_RETENTION_DAYS: z.coerce.number().int().min(0).default(0),
  BACKUP_RETENTION_DAYS: z.coerce.number().int().min(0).default(7),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
});

export type Env = z.infer<typeof envSchema>;

/**
 * Pure parse so tests can inject values without touching process.env.
 * The input type is a plain record because @types/node's ProcessEnv requires
 * NODE_ENV, which tests intentionally omit to prove fail-fast behaviour.
 * Error messages name the variable and the rule; they never echo the value
 * (02-STANDARDS.md §S1: secrets stay out of logs and error messages).
 */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `  - ${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("\n");
    throw new Error(
      `Invalid environment configuration:\n${issues}\nSee .env.example for names and fake placeholders.`,
    );
  }
  return result.data;
}

let cached: Env | undefined;

/** Startup entry point: validated once, fail fast, clear message. */
export function loadEnv(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}
