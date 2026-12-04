// Seed-file reader (prompt 33; G3/G5; 02-STANDARDS.md §S1 File handling).
// The fixture path comes only from validated server configuration
// (SEED_REVIEW_PATH) — never from a request (G3: no browser upload). The
// file must live inside the configured directory, must be a regular file
// (symlinks rejected), and is size-capped BEFORE parsing. Errors are
// generic and never echo file contents (G12).
import { lstatSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

/** Maximum fixture size in bytes — 1 MiB. Bounds the read before parse. */
export const SEED_FILE_MAX_BYTES = 1024 * 1024;

export type SeedFileErrorCode =
  "invalid_path" | "outside_directory" | "not_a_file" | "oversize" | "read_failed";

export class SeedFileError extends Error {
  readonly code: SeedFileErrorCode;

  constructor(code: SeedFileErrorCode) {
    // A code and a fixed sentence only — never a path, size or content.
    super(`Seed file rejected: ${code}`);
    this.name = "SeedFileError";
    this.code = code;
  }
}

/**
 * Validate a configured seed path against its base directory. Returns the
 * resolved absolute path, or throws SeedFileError. `baseDir` is the
 * directory the fixture must live in (the config root — process.cwd() for
 * the app). A path that escapes it (via `..` segments or a symlinked
 * absolute path elsewhere) is rejected — no traversal, no surprises.
 */
export function seedFilePath(configured: string, baseDir: string): string {
  if (configured.length === 0 || configured.includes("\0")) {
    throw new SeedFileError("invalid_path");
  }
  // Relative paths resolve against the base directory — the configured
  // fixture lives inside it. The base itself is allowed through (the
  // not-a-file check rejects a directory later).
  const absolute = path.resolve(baseDir, configured);
  const base = path.resolve(baseDir);
  if (absolute !== base && !absolute.startsWith(base + path.sep)) {
    throw new SeedFileError("outside_directory");
  }
  return absolute;
}

/**
 * Read the seed fixture: regular file only (symlinks rejected), size cap
 * before parsing, bounded read. The returned string is the raw file text;
 * JSON parsing happens in the caller (parse.ts).
 */
export function readSeedFile(
  configuredPath: string,
  baseDir: string,
  maxBytes: number = SEED_FILE_MAX_BYTES,
): string {
  let absolute: string;
  try {
    absolute = seedFilePath(configuredPath, baseDir);
  } catch (error) {
    // Preserve the specific validation code (outside_directory stays
    // distinguishable from invalid_path for tests and logs).
    if (error instanceof SeedFileError) throw error;
    throw new SeedFileError("invalid_path");
  }

  let stats;
  try {
    stats = lstatSync(absolute);
  } catch {
    throw new SeedFileError("read_failed");
  }
  // Symlinks and non-regular files are rejected (G3: no upload channel;
  // the fixture is a server-side file the operator controls).
  if (!stats.isFile()) {
    throw new SeedFileError("not_a_file");
  }
  // Size cap before parsing (§S1): reject oversize files without reading.
  if (stats.size > maxBytes) {
    throw new SeedFileError("oversize");
  }

  try {
    return readFileSync(absolute, "utf8");
  } catch {
    throw new SeedFileError("read_failed");
  }
}
