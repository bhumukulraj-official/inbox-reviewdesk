// Liveness probe (prompt 16; 02-STANDARDS.md §S5; DEPLOYMENT.md §Proposed
// commands step 3). Public (PUBLIC_PATHS in src/lib/http.ts): an
// orchestrator or the staging smoke hits it without a session. The body is
// a constant — no data, no version strings, no dependency state; that is
// what makes liveness safe to expose and cheap to poll.
import { liveResponse } from "@/lib/health";

export const dynamic = "force-dynamic";

export function GET(): Response {
  return liveResponse();
}
