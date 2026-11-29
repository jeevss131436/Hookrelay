/**
 * Returns the exact source text of a top-level member's value in a JSON
 * object, e.g. extractRawMember('{"a":1,"payload": {"x" :2}}', "payload")
 * === '{"x" :2}'. Returns null if the text is not a JSON object or has no such
 * member.
 *
 * Used for GET /v1/events/{id}: the API embeds the payload's stored bytes
 * verbatim, and JSON.parse would normalise them (whitespace, key order of
 * duplicates, number precision, escapes). Operators need the exact bytes that
 * were signed.
 */
export function extractRawMember(text: string, member: string): string | null {
  let i = 0;
  const n = text.length;

  const ws = () => {
    while (i < n && (text[i] === " " || text[i] === "\t" || text[i] === "\n" || text[i] === "\r")) i++;
  };

  // Scans a string starting at text[i] === '"'; returns the index after it.
  const skipString = (): number => {
    i++; // opening quote
    while (i < n) {
      const c = text[i];
      if (c === "\\") i += 2;
      else if (c === '"') return ++i;
      else i++;
    }
    throw new Error("unterminated string");
  };

  // Skips one JSON value of any type.
  const skipValue = () => {
    const c = text[i];
    if (c === '"') {
      skipString();
      return;
    }
    if (c === "{" || c === "[") {
      let depth = 0;
      while (i < n) {
        const d = text[i];
        if (d === '"') {
          skipString();
          continue;
        }
        if (d === "{" || d === "[") depth++;
        else if (d === "}" || d === "]") {
          depth--;
          if (depth === 0) {
            i++;
            return;
          }
        }
        i++;
      }
      throw new Error("unterminated container");
    }
    // number, true, false, null
    const start = i;
    while (i < n && !",}] \t\n\r".includes(text[i])) i++;
    if (i === start) throw new Error("empty value");
  };

  try {
    ws();
    if (text[i] !== "{") return null;
    i++;
    ws();
    if (text[i] === "}") return null;
    while (i < n) {
      ws();
      if (text[i] !== '"') return null;
      const keyStart = i;
      skipString();
      const key = JSON.parse(text.slice(keyStart, i)) as string;
      ws();
      if (text[i] !== ":") return null;
      i++;
      ws();
      const valueStart = i;
      skipValue();
      if (key === member) return text.slice(valueStart, i);
      ws();
      if (text[i] === ",") {
        i++;
        continue;
      }
      return null; // "}" (member not found) or malformed
    }
  } catch {
    return null;
  }
  return null;
}
