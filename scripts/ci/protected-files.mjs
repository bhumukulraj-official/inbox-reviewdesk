// Protected-file check (02-STANDARDS.md §S2; 01-AGENT-RULES.md "Change discipline").
// Fails when a protected file is MODIFIED or DELETED in the range, unless a
// human exemption is present:
//   - a commit in the range carries a "Protected-change:" trailer, or
//   - ALLOW_PROTECTED_CHANGE=1 is set (the workflow sets it for the
//     "protected-change" PR label).
// Additions of new protected files are allowed (e.g. first workflow file).
// Usage: node scripts/ci/protected-files.mjs <base> <head>
import { execFileSync } from "node:child_process";

const [base, head] = process.argv.slice(2);
if (!base || !head) {
  console.error("usage: protected-files.mjs <base> <head>");
  process.exit(2);
}

function git(args) {
  return execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

// Protected patterns from 01-AGENT-RULES.md. Test files are handled by
// test-integrity.mjs (add-only); planning docs by planning-docs.mjs.
const PROTECTED_MODIFIES = [
  { re: /^\.github\/workflows\//, why: "CI workflow" },
  { re: /^AGENTS\.md$/, why: "AGENTS.md" },
  { re: /^\.cursor\/rules\//, why: ".cursor/rules" },
  { re: /^Dockerfile/, why: "Dockerfile" },
  { re: /docker-compose/, why: "compose file" },
  { re: /^package-lock\.json$/, why: "lockfile" },
  { re: /^eslint\.config\./, why: "lint config" },
  { re: /^\.prettierrc/, why: "format config" },
  { re: /^\.prettierignore$/, why: "format config" },
  { re: /^tsconfig[^/]*\.json$/, why: "TypeScript config" },
  { re: /^\.env($|\.)/, why: ".env file (even .env.example)" },
  {
    re: /^prisma\/migrations\//,
    why: "applied migration (new migration folders are additions and allowed)",
    modifyOnly: false,
  },
];

// package.json is protected only for lifecycle scripts.
const LIFECYCLE = ["postinstall", "prepare", "prebuild"];

function hasTrailer() {
  const log = git(["log", "--format=%B", `${base}..${head}`]);
  return /^Protected-change:/m.test(log);
}

const rows = git(["diff", "--name-status", `${base}..${head}`])
  .split("\n")
  .filter(Boolean);
const violations = [];

for (const row of rows) {
  const [status, ...paths] = row.split("\t");
  const file = paths[paths.length - 1];
  if (status.startsWith("A")) continue; // additions allowed
  for (const p of PROTECTED_MODIFIES) {
    if (p.re.test(file)) {
      violations.push(`${file} (${p.why})`);
    }
  }
  if (file === "package.json") {
    try {
      const before = JSON.parse(git(["show", `${base}:package.json`])).scripts ?? {};
      const after = JSON.parse(git(["show", `${head}:package.json`])).scripts ?? {};
      for (const key of LIFECYCLE) {
        if ((before[key] ?? null) !== (after[key] ?? null)) {
          violations.push(`package.json (lifecycle script "${key}" changed)`);
        }
      }
    } catch {
      violations.push("package.json (could not compare lifecycle scripts)");
    }
  }
  if (file === "README.md") {
    // Original planning text is protected; appended sections are additions.
    const diff = git(["diff", "--unified=0", `${base}..${head}`, "--", "README.md"]);
    const removed = diff.split("\n").filter((l) => l.startsWith("-") && !l.startsWith("---"));
    if (removed.length > 0) {
      violations.push(
        `README.md (${removed.length} removed line(s) — original planning text must not change)`,
      );
    }
  }
}

if (violations.length === 0) {
  process.exit(0);
}

const exempt = process.env.ALLOW_PROTECTED_CHANGE === "1" || hasTrailer();
if (exempt) {
  console.error(
    `protected-files: ${violations.length} protected change(s) allowed via Protected-change trailer or protected-change label:\n` +
      violations.map((v) => `  - ${v}`).join("\n"),
  );
  process.exit(0);
}

for (const v of violations) console.error(`PROTECTED FILE CHANGED: ${v}`);
console.error(
  "protected-files check failed. Protected files change only when the current prompt's Produces line says so, " +
    "and a human must add a 'Protected-change:' trailer or apply the protected-change label.",
);
process.exit(1);
