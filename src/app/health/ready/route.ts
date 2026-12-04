// Readiness probe (prompt 16; 02-STANDARDS.md §S5): pings the database
// with a timeout so a hanging connection cannot wedge the probe. Public
// and body-free of data: an unreachable or slow database yields 503 with
// an opaque envelope (src/lib/health.ts) — never the connection string,
// driver text or any row data (X-SEC2).
import { getDb } from "@/lib/db";
import { readyResponse } from "@/lib/health";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  return readyResponse({
    ping: async () => {
      await getDb().$queryRaw`SELECT 1`;
    },
  });
}
