// Version guard (prompt 16; 02-STANDARDS.md §S6: concurrent reply edits
// and posted marks carry an expected version and return 409 on stale
// writes; PILOT_SPEC F2–F4 error states: a stale write leaves the prior
// state unchanged and asks for a refresh). Feature prompts 22–23 call
// assertVersion with the version the client loaded and the version stored
// in the database; lib/errors.ts maps the typed error to the 409 envelope.
export class StaleVersionError extends Error {
  readonly status = 409;
  readonly code = "stale_version";
  readonly expectedVersion: number;
  readonly actualVersion: number;

  constructor(expectedVersion: number, actualVersion: number) {
    super("This item changed since it was loaded. Reload and try again.");
    this.name = "StaleVersionError";
    this.expectedVersion = expectedVersion;
    this.actualVersion = actualVersion;
  }
}

export function assertVersion(expectedVersion: number, actualVersion: number): void {
  if (expectedVersion !== actualVersion) {
    throw new StaleVersionError(expectedVersion, actualVersion);
  }
}
