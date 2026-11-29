import "server-only";

import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Constant-time password comparison. Both sides are hashed first so the
 * comparison takes the same time whatever the lengths are.
 */
export function passwordMatches(candidate: string, expected: string): boolean {
  const a = createHash("sha256").update(candidate, "utf8").digest();
  const b = createHash("sha256").update(expected, "utf8").digest();
  return timingSafeEqual(a, b) && expected.length > 0;
}
