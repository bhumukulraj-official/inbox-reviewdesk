// Injectable ID source (prompt 16; 02-STANDARDS.md §S6 opaque public IDs,
// §S7 determinism). Runtime code uses the uuid generator (CSPRNG-backed);
// tests use the counter generator for reproducible rows. The one deliberate
// exception: the session-version stamp (domain/auth/session-stamp.ts) uses
// randomUUID directly because it is a security token, not an entity ID.
import { randomUUID } from "node:crypto";

export interface IdGenerator {
  newId(): string;
}

export const uuidIds: IdGenerator = {
  newId: () => randomUUID(),
};

export function counterIds(prefix = "id"): IdGenerator {
  let next = 0;
  return {
    newId: () => {
      next += 1;
      return `${prefix}-${next}`;
    },
  };
}
