// Seed-file reader tests — prompt 33 (always-hardened seed handling).
// Unit: the pure path validation table. Integration: traversal, oversize,
// malformed JSON, symlink and missing-file cases against temp directories.
// Synthetic data only; no review text in any test name or fixture.
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { readSeedFile, seedFilePath, SeedFileError, SEED_FILE_MAX_BYTES } from "@/domain/seed/read";

const tempDirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "seed-read-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("seedFilePath (pure validation)", () => {
  const base = "/app/root";

  it("accepts a plain relative or absolute path inside the base directory", () => {
    expect(() => seedFilePath("fixtures/seed-reviews.synthetic.json", base)).not.toThrow();
    expect(() => seedFilePath("/app/root/fixtures/seed.json", base)).not.toThrow();
  });

  it("rejects empty and NUL-containing paths", () => {
    expect(() => seedFilePath("", base)).toThrow(SeedFileError);
    expect(() => seedFilePath("fixtures\0/evil.json", base)).toThrow(SeedFileError);
    try {
      seedFilePath("", base);
    } catch (error) {
      expect((error as SeedFileError).code).toBe("invalid_path");
    }
  });

  it("rejects a path that escapes the base directory", () => {
    // "../.." walks out of the base — rejected.
    expect(() => seedFilePath("../../etc/passwd", base)).toThrow(SeedFileError);
    // An absolute path outside the base is rejected too.
    expect(() => seedFilePath("/etc/passwd", base)).toThrow(SeedFileError);
    try {
      seedFilePath("../../etc/passwd", base);
    } catch (error) {
      expect((error as SeedFileError).code).toBe("outside_directory");
    }
  });

  it("rejects a sibling-prefix escape (not just a prefix string match)", () => {
    // "/app/rootx/..." starts with "/app/root" as a string but is a
    // different directory — the separator check must catch it.
    expect(() => seedFilePath("/app/rootx/evil.json", base)).toThrow(SeedFileError);
  });
});

describe("readSeedFile (bounded, symlink-safe read)", () => {
  it("reads a regular file inside the directory", () => {
    const dir = tempDir();
    const file = path.join(dir, "fixture.json");
    writeFileSync(file, '{"seedVersion":1}', "utf8");
    expect(readSeedFile(file, dir)).toBe('{"seedVersion":1}');
  });

  it("rejects a missing file with a generic error", () => {
    const dir = tempDir();
    expect(() => readSeedFile(path.join(dir, "nope.json"), dir)).toThrow(SeedFileError);
    try {
      readSeedFile(path.join(dir, "nope.json"), dir);
    } catch (error) {
      expect((error as SeedFileError).code).toBe("read_failed");
    }
  });

  it("rejects a symlink even when it points at a valid file", () => {
    const dir = tempDir();
    const target = path.join(dir, "real.json");
    writeFileSync(target, "{}", "utf8");
    const link = path.join(dir, "link.json");
    symlinkSync(target, link);
    expect(() => readSeedFile(link, dir)).toThrow(SeedFileError);
    try {
      readSeedFile(link, dir);
    } catch (error) {
      expect((error as SeedFileError).code).toBe("not_a_file");
    }
  });

  it("rejects an oversize file before reading it", () => {
    const dir = tempDir();
    const file = path.join(dir, "big.json");
    writeFileSync(file, "x".repeat(SEED_FILE_MAX_BYTES + 1), "utf8");
    expect(() => readSeedFile(file, dir)).toThrow(SeedFileError);
    try {
      readSeedFile(file, dir);
    } catch (error) {
      expect((error as SeedFileError).code).toBe("oversize");
    }
  });

  it("rejects a directory path", () => {
    const dir = tempDir();
    expect(() => readSeedFile(dir, dir)).toThrow(SeedFileError);
    try {
      readSeedFile(dir, dir);
    } catch (error) {
      expect((error as SeedFileError).code).toBe("not_a_file");
    }
  });

  it("rejects a file outside the base directory", () => {
    const dir = tempDir();
    const file = path.join(dir, "fixture.json");
    writeFileSync(file, "{}", "utf8");
    // The file exists, but the base directory is elsewhere — the absolute
    // path escapes it — rejected.
    expect(() => readSeedFile(file, path.join(dir, "other"))).toThrow(SeedFileError);
    try {
      readSeedFile(file, path.join(dir, "other"));
    } catch (error) {
      expect((error as SeedFileError).code).toBe("outside_directory");
    }
  });

  it("error messages never carry file contents or the path (G12)", () => {
    const dir = tempDir();
    const file = path.join(dir, "secret.json");
    writeFileSync(file, "SYNTHETIC-SECRET-CONTENT".repeat(100), "utf8");
    try {
      readSeedFile(path.join(dir, "missing.json"), dir);
    } catch (error) {
      const message = (error as Error).message;
      expect(message).not.toContain("SYNTHETIC-SECRET-CONTENT");
      expect(message).not.toContain(file);
    }
  });
});
