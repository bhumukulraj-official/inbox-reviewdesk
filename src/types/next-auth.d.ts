// next-auth module augmentation (prompt 15). The JWT carries the business
// scope and the login-time sessionVersion; the session exposes exactly the
// actor identity the guards need. Synthetic pilot only — single operator
// per business (G1). AdapterUser extends User, so the businessId field
// reaches both variants.
declare module "next-auth" {
  interface User {
    businessId?: string;
  }

  interface Session {
    actorId?: string;
    businessId?: string;
    role?: "operator" | "worker";
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    businessId?: string;
    role?: string;
    sessionVersion?: string;
  }
}

// Makes this file a module so the `declare module` blocks above augment the
// real next-auth types instead of replacing them with ambient shims.
export {};
