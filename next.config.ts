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
};

export default nextConfig;
