import type { NextConfig } from "next";

// create-next-app defaults cacheComponents/partialPrefetching to true on Next 16.
// Disabled on purpose: the pilot reads a cookie session per request (next-auth v4)
// and needs no Cache Components (recorded in _state/PROGRESS.md, prompt 12).
const nextConfig: NextConfig = {
  cacheComponents: false,
  partialPrefetching: false,
};

export default nextConfig;
