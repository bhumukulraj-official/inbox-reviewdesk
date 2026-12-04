// next-auth v4 App Router endpoints (prompt 15): /api/auth/* serves the
// login flow (CSRF-protected by the library), session decoding and
// server-side signout. force-dynamic: the session is read per request and
// must never be precomputed at build time.
import NextAuth from "next-auth";

import { createAuthOptions } from "@/domain/auth/options";

export const dynamic = "force-dynamic";

const handler = NextAuth(createAuthOptions());

export { handler as GET, handler as POST };
