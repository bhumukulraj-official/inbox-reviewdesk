// Health responses (prompt 16; 02-STANDARDS.md §S5; DEPLOYMENT.md staging
// smoke). Liveness is a constant 200 — the process is up. Readiness pings
// the database with a timeout: a hanging or unreachable database yields 503
// with an opaque envelope that never carries the connection string, driver
// error text or any row data (both probes are body-free of data).
export interface ReadyDeps {
  ping: () => Promise<void>;
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 2000;

export function liveResponse(): Response {
  return Response.json({ status: "ok" }, { status: 200 });
}

export async function readyResponse(deps: ReadyDeps): Promise<Response> {
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  try {
    await Promise.race([
      deps.ping(),
      new Promise<never>((_unused, reject) => {
        setTimeout(() => reject(new Error("health ping timed out")), timeoutMs);
      }),
    ]);
    return Response.json({ status: "ok" }, { status: 200 });
  } catch {
    // Deliberately opaque: the cause stays in server-side diagnostics and
    // never in the response (§S1: no SQL, no fixture contents to users).
    return Response.json(
      { code: "service_unavailable", message: "Database unavailable" },
      { status: 503 },
    );
  }
}
