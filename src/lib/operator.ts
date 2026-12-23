import { createHash, timingSafeEqual } from "node:crypto";

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

/** Only the person running this service holds OPERATOR_TOKEN. Unset refuses everyone. */
export function isOperator(request: Request): boolean {
  const expected = process.env.OPERATOR_TOKEN?.trim();
  const header = request.headers.get("authorization");
  if (!expected || !header?.startsWith("Bearer ")) {
    return false;
  }
  return timingSafeEqual(digest(header.slice("Bearer ".length).trim()), digest(expected));
}
