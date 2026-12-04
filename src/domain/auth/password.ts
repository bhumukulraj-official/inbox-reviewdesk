// Argon2id password hashing (prompt 15; 02-STANDARDS.md §S1; PLAN.md names
// @node-rs/argon2). Argon2id is the library default (verified: digests start
// with "$argon2id$"); a fresh random salt per hash means the same password
// produces different digests and the plaintext is never recoverable.
import { hash, verify } from "@node-rs/argon2";

export async function hashPassword(password: string): Promise<string> {
  return hash(password);
}

export async function verifyPassword(digest: string, password: string): Promise<boolean> {
  try {
    return await verify(digest, password);
  } catch {
    // A malformed or unreadable stored digest must deny the login, not
    // crash the route (fail closed).
    return false;
  }
}
