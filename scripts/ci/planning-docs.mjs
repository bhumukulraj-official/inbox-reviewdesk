// Planning-doc check (prompt 13): fails when files under the planning
// directories change in the range. New files under docs/as-built/ are allowed
// (they are not under a protected prefix).
// Usage: node scripts/ci/planning-docs.mjs <base> <head>
import { execFileSync } from "node:child_process";

const PLANNING_PREFIXES = [
  "docs/product/",
  "docs/architecture/",
  "docs/engineering/",
  "docs/operations/",
  "docs/handover/",
  "internal-files/",
];

const [base, head] = process.argv.slice(2);
if (!base || !head) {
  console.error("usage: planning-docs.mjs <base> <head>");
  process.exit(2);
}

const rows = execFileSync("git", ["diff", "--name-status", `${base}..${head}`], {
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
})
  .split("\n")
  .filter(Boolean);

const violations = [];
for (const row of rows) {
  const [, ...paths] = row.split("\t");
  const file = paths[paths.length - 1];
  if (PLANNING_PREFIXES.some((p) => file.startsWith(p))) {
    violations.push(file);
  }
}

if (violations.length > 0) {
  for (const v of violations) console.error(`planning-docs: planning doc changed: ${v}`);
  console.error(
    `planning-docs check failed: ${violations.length} file(s) under ${PLANNING_PREFIXES.join(", ")} changed. ` +
      "Planning docs move only through the prompts that own them; use docs/as-built/ for build output.",
  );
  process.exit(1);
}
