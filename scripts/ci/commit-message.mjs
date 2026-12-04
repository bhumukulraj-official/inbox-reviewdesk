// Conventional Commits 1.0.0 subject check (02-STANDARDS.md §S8).
// Usage: node scripts/ci/commit-message.mjs <base> <head>
//        node scripts/ci/commit-message.mjs <head>   (single commit)
// Merge commits are exempt per the Conventional Commits spec.
import { execFileSync } from "node:child_process";

const TYPES = "feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert";
const SUBJECT = new RegExp(`^(${TYPES})(\\([a-z0-9][a-z0-9._/-]*\\))?!?: [a-z].*`);

const args = process.argv.slice(2);
if (args.length === 0 || args.length > 2) {
  console.error("usage: commit-message.mjs [<base>] <head>");
  process.exit(2);
}

const [base, head] = args.length === 2 ? args : [null, args[0]];

function git(a) {
  return execFileSync("git", a, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

const range = base ? `${base}..${head}` : head;
const log = git(["log", "--format=%h%x00%s", range]).split("\n").filter(Boolean);

const violations = [];
for (const entry of log) {
  const [sha, subject] = entry.split("\u0000");
  if (subject.startsWith("Merge ")) continue; // merge commits exempt
  if (!SUBJECT.test(subject)) {
    violations.push(`${sha}: "${subject}"`);
  }
}

if (violations.length > 0) {
  for (const v of violations) console.error(`commit-message: non-conventional subject ${v}`);
  console.error(
    "commit-message check failed. Use Conventional Commits 1.0.0: <type>[optional scope][!]: <description> " +
      `(types: ${TYPES.replace(/\|/g, ", ")}).`,
  );
  process.exit(1);
}
