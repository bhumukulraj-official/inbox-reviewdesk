// Pagination helper with the hard cap (prompt 16; 02-STANDARDS.md §S6
// "Hard pagination cap"). No number is documented in the planning docs, so
// the conservative reading applies: 100 rows maximum per page and requests
// above the cap are rejected with a 422-mappable zod error rather than
// silently truncated, keeping every list read bounded.
import { z } from "zod";

export const PAGINATION_CAP = 100;
export const DEFAULT_PAGE_SIZE = 50;

export interface PageParams {
  take: number;
  skip: number;
}

const inputSchema = z.object({
  limit: z.coerce.number().int().min(1).max(PAGINATION_CAP).default(DEFAULT_PAGE_SIZE),
  offset: z.coerce.number().int().min(0).default(0),
});

export function paginationParams(input: { limit?: unknown; offset?: unknown }): PageParams {
  const parsed = inputSchema.parse(input);
  return { take: parsed.limit, skip: parsed.offset };
}
