// Test-deletion and assertion-count-drop check (02-STANDARDS.md §S2:
// "CI flags removed tests and dropped assertion counts").
// Usage: node scripts/ci/test-integrity.mjs <base> <head>
// Rules: new test files may be added; existing test files may not be deleted;
// the count of expect/it/test/describe calls in a test file may not drop.
import { execFileSync } from "node:child_process";

const TEST_FILE =
  /(?:^|\/)(?:test|tests|e2e)\/.*\.(?:test|spec)\.(?:ts|tsx|js|mjs)$|\.(?:test|spec)\.(?:ts|tsx|js|mjs)$/;
const ASSERTION = /\b(?:expect|it|test|describe)\s*\(/g;

const [base, head] = process.argv.slice(2);
if (!base || !head) {
  console.error("usage: test-integrity.mjs <base> <head>");
  process.exit(2);
}

function git(args) {
  return execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

function blob(rev, file) {
  try {
    return git(["show", `${rev}:${file}`]);
  } catch {
    return null;
  }
}

function countAssertions(text) {
  return [...text.matchAll(ASSERTION)].length;
}

const rows = git(["diff", "--name-status", `${base}..${head}`])
  .split("\n")
  .filter(Boolean);
const violations = [];

for (const row of rows) {
  const [status, ...paths] = row.split("\t");
  if (status.startsWith("R") || status.startsWith("C")) {
    // rename/copy: old path last, new path final
    const oldPath = paths[paths.length - 2];
    const newPath = paths[paths.length - 1];
    if (!TEST_FILE.test(newPath)) continue;
    const baseText = blob(base, oldPath) ?? "";
    const headText = blob(head, newPath) ?? "";
    if (countAssertions(headText) < countAssertions(baseText)) {
      violations.push(
        `${newPath}: assertion count dropped on rename (${countAssertions(baseText)} -> ${countAssertions(headText)})`,
      );
    }
    continue;
  }
  const file = paths[paths.length - 1];
  if (!TEST_FILE.test(file)) continue;
  if (status.startsWith("D")) {
    violations.push(`${file}: test file deleted`);
    continue;
  }
  if (status.startsWith("A")) continue; // additions are allowed
  const baseText = blob(base, file);
  const headText = blob(head, file);
  if (baseText === null || headText === null) continue;
  const baseCount = countAssertions(baseText);
  const headCount = countAssertions(headText);
  if (headCount < baseCount) {
    violations.push(`${file}: assertion count dropped (${baseCount} -> ${headCount})`);
  }
}

if (violations.length > 0) {
  for (const v of violations) console.error(`test-integrity: ${v}`);
  console.error(
    `test-integrity check failed: ${violations.length} violation(s). Tests may be added, never removed or weakened.`,
  );
  process.exit(1);
}
