// Route protection (prompt 15; ADR-003): everything except the explicit
// public allow-list (/login, /api/auth, /api/health — see PUBLIC_PATHS in
// src/domain/auth/session.ts and the matcher below) requires a session;
// anonymous callers are redirected to /login. Per-route guards add the
// capability check on top (02-STANDARDS.md §S1).
//
// Deliberately does NOT import the auth options graph (Argon2id, Prisma):
// the proxy only needs the secret and the sign-in page to decode the
// session cookie. Named proxy.ts per the Next 16 convention (the former
// middleware.ts); withAuth comes from next-auth/middleware unchanged.
import { withAuth } from "next-auth/middleware";

export default withAuth({
  secret: process.env.SESSION_SECRET,
  pages: { signIn: "/login" },
});

export const config = {
  matcher: [
    "/((?!api/auth|api/health|login|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|mjs|map|txt|xml|json|woff|woff2)$).*)",
  ],
};
