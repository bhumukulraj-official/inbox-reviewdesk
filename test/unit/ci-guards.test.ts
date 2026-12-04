// Guard-script fixture tests (prompt 13): each script gets a passing and a
// failing fixture. Fixtures are synthetic git repos in a temp dir; no review
// or reply text, no real secrets — the "secret" fixture is a fake AKIA-shaped
// string that exists only to trip the pattern.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const tempDirs: string[] = [];

function git(dir: string, args: string[]): string {
  return execFileSync("git", args, { cwd: dir, encoding: "utf8" });
}

function initRepo(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "reviewdesk-ci-"));
  tempDirs.push(dir);
  git(dir, ["init", "-q", "-b", "main"]);
  git(dir, ["config", "user.email", "ci-fixture@test.local"]);
  git(dir, ["config", "user.name", "CI Fixture"]);
  return dir;
}

function write(repoDir: string, rel: string, content: string): void {
  const target = path.join(repoDir, rel);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
}

function commit(repoDir: string, message: string): string {
  git(repoDir, ["add", "-A"]);
  git(repoDir, ["commit", "-q", "-m", message]);
  return git(repoDir, ["rev-parse", "HEAD"]).trim();
}

function runGuard(repoDir: string, script: string, base: string, head: string) {
  return spawnSync(process.execPath, [path.join(REPO_ROOT, "scripts", "ci", script), base, head], {
    cwd: repoDir,
    encoding: "utf8",
  });
}

afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

describe("invisible-chars guard (02-STANDARDS.md §S2)", () => {
  it("passes a clean added line", () => {
    const dir = initRepo();
    write(dir, "src/seed/queue.ts", "export const rule = 'unanswered-first-v1';\n");
    const base = commit(dir, "chore: base");
    write(
      dir,
      "src/seed/queue.ts",
      "export const rule = 'unanswered-first-v1';\nexport const cap = 500;\n",
    );
    const head = commit(dir, "feat: add cap constant");
    expect(runGuard(dir, "invisible-chars.mjs", base, head).status).toBe(0);
  });

  it("fails an added line containing a zero-width character", () => {
    const dir = initRepo();
    write(dir, "src/seed/queue.ts", "export const rule = 'unanswered-first-v1';\n");
    const base = commit(dir, "chore: base");
    // U+200B zero-width space smuggled into an identifier.
    write(
      dir,
      "src/seed/queue.ts",
      "export const rule = 'unanswered-first-v1';\nexport const ca\u200Bp = 500;\n",
    );
    const head = commit(dir, "feat: add cap constant");
    const result = runGuard(dir, "invisible-chars.mjs", base, head);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/invisible character/i);
    expect(result.stderr).toMatch(/U\+200B/i);
  });
});

describe("test-integrity guard (02-STANDARDS.md §S2)", () => {
  const sampleTest =
    "import { it, expect } from 'vitest';\nit('orders', () => { expect(1).toBe(1); });\n";

  it("passes when a test file is only added", () => {
    const dir = initRepo();
    write(dir, "test/unit/sample.test.ts", sampleTest);
    const base = commit(dir, "chore: base");
    write(
      dir,
      "test/unit/extra.test.ts",
      sampleTest + "it('two', () => { expect(2).toBe(2); });\n",
    );
    const head = commit(dir, "test: add case");
    expect(runGuard(dir, "test-integrity.mjs", base, head).status).toBe(0);
  });

  it("fails when a test file is deleted", () => {
    const dir = initRepo();
    write(dir, "test/unit/sample.test.ts", sampleTest);
    const base = commit(dir, "chore: base");
    git(dir, ["rm", "-q", "test/unit/sample.test.ts"]);
    const head = commit(dir, "chore: remove");
    const result = runGuard(dir, "test-integrity.mjs", base, head);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/deleted/i);
  });

  it("fails when assertions are dropped from an existing test", () => {
    const dir = initRepo();
    write(
      dir,
      "test/unit/sample.test.ts",
      "import { it, expect } from 'vitest';\nit('a', () => { expect(1).toBe(1); });\nit('b', () => { expect(2).toBe(2); });\n",
    );
    const base = commit(dir, "chore: base");
    write(
      dir,
      "test/unit/sample.test.ts",
      "import { it, expect } from 'vitest';\nit('a', () => { expect(1).toBe(1); });\n",
    );
    const head = commit(dir, "chore: trim");
    const result = runGuard(dir, "test-integrity.mjs", base, head);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/assertion/i);
  });
});

describe("protected-files guard (02-STANDARDS.md §S2)", () => {
  it("fails a workflow edit without the Protected-change trailer", () => {
    const dir = initRepo();
    write(dir, ".github/workflows/ci.yml", "name: CI\n");
    const base = commit(dir, "ci: base workflow");
    write(dir, ".github/workflows/ci.yml", "name: CI\njobs: {}\n");
    const head = commit(dir, "ci: tweak workflow");
    const result = runGuard(dir, "protected-files.mjs", base, head);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/PROTECTED FILE CHANGED/i);
  });

  it("passes the same workflow edit when the commit carries Protected-change trailer", () => {
    const dir = initRepo();
    write(dir, ".github/workflows/ci.yml", "name: CI\n");
    const base = commit(dir, "ci: base workflow");
    write(dir, ".github/workflows/ci.yml", "name: CI\njobs: {}\n");
    const head = commit(dir, "ci: tweak workflow\n\nProtected-change: prompt 13");
    expect(runGuard(dir, "protected-files.mjs", base, head).status).toBe(0);
  });

  it("passes an ALLOW_PROTECTED_CHANGE=1 run (PR label)", () => {
    const dir = initRepo();
    write(dir, "AGENTS.md", "rules\n");
    const base = commit(dir, "docs: base");
    write(dir, "AGENTS.md", "rules v2\n");
    const head = commit(dir, "docs: rules update");
    const result = spawnSync(
      process.execPath,
      [path.join(REPO_ROOT, "scripts", "ci", "protected-files.mjs"), base, head],
      { cwd: dir, encoding: "utf8", env: { ...process.env, ALLOW_PROTECTED_CHANGE: "1" } },
    );
    expect(result.status).toBe(0);
  });
});

describe("planning-docs guard", () => {
  it("fails a change under docs/product/", () => {
    const dir = initRepo();
    write(dir, "docs/product/PRD.md", "# PRD\n");
    const base = commit(dir, "docs: base");
    write(dir, "docs/product/PRD.md", "# PRD changed\n");
    const head = commit(dir, "docs: edit prd");
    const result = runGuard(dir, "planning-docs.mjs", base, head);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/planning doc/i);
  });

  it("passes a new file under docs/as-built/", () => {
    const dir = initRepo();
    write(dir, "README.md", "# project\n");
    const base = commit(dir, "chore: base");
    write(dir, "docs/as-built/DEPLOY.md", "# as built\n");
    const head = commit(dir, "docs: as-built deploy notes");
    expect(runGuard(dir, "planning-docs.mjs", base, head).status).toBe(0);
  });
});

describe("commit-message guard (02-STANDARDS.md §S8)", () => {
  it("passes conventional subjects", () => {
    const dir = initRepo();
    write(dir, "a.txt", "a\n");
    const base = commit(dir, "chore: base");
    write(dir, "b.txt", "b\n");
    const head = commit(dir, "feat(seed): add idempotent import");
    expect(runGuard(dir, "commit-message.mjs", base, head).status).toBe(0);
  });

  it("fails a non-conventional subject", () => {
    const dir = initRepo();
    write(dir, "a.txt", "a\n");
    const base = commit(dir, "chore: base");
    write(dir, "b.txt", "b\n");
    const head = commit(dir, "Fixed stuff");
    const result = runGuard(dir, "commit-message.mjs", base, head);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/conventional/i);
  });
});

describe("secret-scan guard", () => {
  it("passes clean added lines", () => {
    const dir = initRepo();
    write(dir, "src/seed/queue.ts", "export const cap = 500;\n");
    const base = commit(dir, "chore: base");
    write(dir, "src/seed/queue.ts", "export const cap = 500;\nexport const page = 25;\n");
    const head = commit(dir, "feat: add page size");
    expect(runGuard(dir, "secret-scan.mjs", base, head).status).toBe(0);
  });

  it("fails an added line containing an AKIA-shaped key", () => {
    // Assembled at runtime so this repo's own diff never contains an
    // AKIA-shaped literal (secret-scan false-positive avoidance). The value
    // is the canonical AWS documentation example key; it matches nothing real.
    const fakeAwsKeyId = "AKIA" + "IOSFODNN7EXAMPLE";
    const dir = initRepo();
    write(dir, "src/seed/queue.ts", "export const cap = 500;\n");
    const base = commit(dir, "chore: base");
    write(
      dir,
      "src/seed/queue.ts",
      `export const cap = 500;\nconst k = '${fakeAwsKeyId}';\n`,
    );
    const head = commit(dir, "feat: bad line");
    const result = runGuard(dir, "secret-scan.mjs", base, head);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/possible secret/i);
    // The match itself is never echoed into CI logs (02-STANDARDS.md §S5).
    expect(result.stderr).not.toContain(fakeAwsKeyId);
  });
});
