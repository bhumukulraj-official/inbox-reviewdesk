// Same-origin check for cookie-authenticated mutations (prompt 15; X-SEC3;
// 02-STANDARDS.md §S1 CSRF protection). next-auth v4 carries its own CSRF
// token for its endpoints; this guard covers the app's own mutation routes
// as they land (prompt 16+). Fail closed: a mutation without an Origin
// header is rejected, not trusted.
import { AuthorizationError } from "./guard";

export function assertSameOrigin(request: Request, allowedOrigins: readonly string[]): void {
  const origin = request.headers.get("origin");
  if (origin === null || !allowedOrigins.includes(origin)) {
    throw new AuthorizationError(403, "Cross-origin request rejected");
  }
}
