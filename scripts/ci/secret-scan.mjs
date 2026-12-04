// Pattern-based secret scan over added diff lines (prompt 13 pipeline step).
// Usage: node scripts/ci/secret-scan.mjs <base> <head>
// Findings print file, line and the pattern label — never the matched value
// (02-STANDARDS.md §S5: CI logs contain no secrets). This is a guard-rail, not
// a certified scanner; a human confirms coverage at handover.
import { execFileSync } from "node:child_process";

const PATTERNS = [
  { re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, label: "private key block" },
  { re: /\bAKIA[0-9A-Z]{16}\b/, label: "AWS access key id" },
  { re: /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/, label: "GitHub token" },
  { re: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/, label: "GitHub token" },
  { re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/, label: "Slack token" },
  { re: /\bsk-[A-Za-z0-9_-]{20,}\b/, label: "OpenAI-style API key" },
  { re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/, label: "JWT" },
  {
    re: /\b(?:SESSION_SECRET|DATABASE_URL|POSTGRES_PASSWORD|API_KEY|PRIVATE_KEY|ACCESS_TOKEN)\s*[:=]\s*["']?([^\s"']{20,})/,
    label: "secret-looking assignment",
  },
];

// Values that are obviously placeholders, CI-only synthetic strings or
// expressions referencing the host secret store are not findings.
const PLACEHOLDER =
  /(localhost|127\.0\.0\.1|example\.com|USER|PASSWORD@HOST|\$\{\{|secrets\.|REPLACE_WITH|changeme|ci-only)/i;

const [base, head] = process.argv.slice(2);
if (!base || !head) {
  console.error("usage: secret-scan.mjs <base> <head>");
  process.exit(2);
}

const diff = execFileSync("git", ["diff", "--no-color", "--unified=0", `${base}..${head}`], {
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
});

let file = "";
let newLine = 0;
const findings = [];

for (const line of diff.split("\n")) {
  if (line.startsWith("diff --git")) {
    file = "";
    newLine = 0;
    continue;
  }
  if (line.startsWith("+++ b/")) {
    file = line.slice(6);
    continue;
  }
  const hunk = line.match(/^@@ -\d+(?:,\d+)? \+(\d+)/);
  if (hunk) {
    newLine = Number.parseInt(hunk[1], 10);
    continue;
  }
  if (line.startsWith("+")) {
    const added = line.slice(1);
    // Example files hold fake placeholders by design (.env.example, *.example.*).
    const isExample = /(^|\/)[^/]*\.example($|\.)/.test(file);
    if (!isExample) {
      for (const p of PATTERNS) {
        const m = added.match(p.re);
        if (!m) continue;
        if (p.label === "secret-looking assignment" && PLACEHOLDER.test(m[1])) continue;
        findings.push(`${file}:${newLine}: possible secret — ${p.label}`);
      }
    }
    newLine += 1;
  } else if (line.startsWith("-") || line.startsWith("\\")) {
    // removed lines and "\ No newline" markers do not advance the new-file counter
  } else {
    newLine += 1;
  }
}

if (findings.length > 0) {
  for (const f of findings) console.error(`secret-scan: ${f}`);
  console.error(
    `secret-scan check failed: ${findings.length} finding(s). Values are never printed. ` +
      "If a finding is a false positive, fix the code or move the value to the host secret store — do not silence the scan.",
  );
  process.exit(1);
}
