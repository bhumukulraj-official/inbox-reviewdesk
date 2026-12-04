import type { NextConfig } from "next";

// create-next-app defaults cacheComponents/partialPrefetching to true on Next 16.
// Disabled on purpose: the pilot reads a cookie session per request (next-auth v4)
// and needs no Cache Components (recorded in _state/PROGRESS.md, prompt 12).
const nextConfig: NextConfig = {
  cacheComponents: false,
  partialPrefetching: false,
  // Native and runtime-heavy server packages stay outside the bundle
  // (prompt 15: Argon2id native bindings, Prisma client + driver adapter).
  serverExternalPackages: ["@node-rs/argon2", "@prisma/client", "@prisma/adapter-pg"],
  // AGENTS.md is a protected planning file in this repo: stop `next dev`
  // from re-appending its own agent-rules/upgrade blocks on every run
  // (recorded in _state/PROGRESS.md, prompt 15).
  agentRules: false,
  experimental: { agentUpgrade: false },
  // Security headers on every route (prompt 16; 02-STANDARDS.md §S1):
  // a strict-ish CSP (inline script/style kept because Next's runtime and
  // the login form rely on them — tightening to nonces is a later hardening
  // step), HSTS for the staging origin, no-sniff, no-referrer and frame
  // restrictions. CORS stays same-origin by default: no Access-Control-*
  // header is emitted unless src/lib/http.ts corsHeaders sees an origin on
  // the explicit allow-list, which is empty for the pilot.
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          {
            key: "Content-Security-Policy",
            value:
              "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'",
          },
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
    ];
  },
};

export default nextConfig;
