// Invisible-character scan over the diff (02-STANDARDS.md §S2).
// Fails when an added line contains bidi or zero-width characters:
// U+202A–U+202E, U+2066–U+2069, U+200B–U+200D, U+FEFF.
// Usage: node scripts/ci/invisible-chars.mjs <base> <head>
// The offending characters are reported as code points, never echoed raw,
// so a smuggled bidi mark cannot itself corrupt CI logs.
import { execFileSync } from "node:child_process";

const INVISIBLE = /[\u202A-\u202E\u2066-\u2069\u200B-\u200D\uFEFF]/g;

const [base, head] = process.argv.slice(2);
if (!base || !head) {
  console.error("usage: invisible-chars.mjs <base> <head>");
  process.exit(2);
}

const diff = execFileSync("git", ["diff", "--no-color", "--unified=0", `${base}..${head}`], {
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
});

let file = "";
const findings = [];
for (const line of diff.split("\n")) {
  if (line.startsWith("+++ b/")) {
    file = line.slice(6);
    continue;
  }
  if (line.startsWith("+") && !line.startsWith("+++")) {
    const code = line.matchAll(INVISIBLE);
    for (const m of code) {
      const cp = "U+" + m[0].codePointAt(0).toString(16).toUpperCase().padStart(4, "0");
      findings.push(`${file}: invisible character ${cp} in added line`);
    }
  }
}

if (findings.length > 0) {
  for (const f of findings) console.error(f);
  console.error(`invisible-character scan failed: ${findings.length} finding(s)`);
  process.exit(1);
}
