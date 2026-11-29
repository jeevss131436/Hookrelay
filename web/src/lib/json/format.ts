/**
 * Tokenizer and pretty-printer for displaying JSON payloads.
 *
 * Formatting works on tokens of the original text instead of JSON.parse +
 * JSON.stringify, so every literal (numbers like 12345678901234567890, string
 * escapes such as <) is shown exactly as received. The output is a list
 * of typed tokens that components render as React text, never as HTML.
 */

export type JsonTokenType = "brace" | "bracket" | "colon" | "comma" | "key" | "string" | "number" | "literal" | "space";

export type JsonToken = { type: JsonTokenType; text: string };

const NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/;

/** Splits JSON text into tokens. Throws on input that is not JSON. */
export function tokenizeJson(text: string): JsonToken[] {
  const out: JsonToken[] = [];
  let i = 0;
  // Stack of container kinds to know whether a string is an object key.
  const stack: ("{" | "[")[] = [];
  let expectKey = false;

  while (i < text.length) {
    const c = text[i];
    if (c === " " || c === "\t" || c === "\n" || c === "\r") {
      let j = i;
      while (j < text.length && " \t\n\r".includes(text[j])) j++;
      out.push({ type: "space", text: text.slice(i, j) });
      i = j;
      continue;
    }
    if (c === "{" || c === "[") {
      stack.push(c);
      expectKey = c === "{";
      out.push({ type: c === "{" ? "brace" : "bracket", text: c });
      i++;
      continue;
    }
    if (c === "}" || c === "]") {
      const open = stack.pop();
      if ((c === "}" && open !== "{") || (c === "]" && open !== "[")) throw new Error(`unexpected ${c} at ${i}`);
      expectKey = false;
      out.push({ type: c === "}" ? "brace" : "bracket", text: c });
      i++;
      continue;
    }
    if (c === ":") {
      expectKey = false;
      out.push({ type: "colon", text: c });
      i++;
      continue;
    }
    if (c === ",") {
      expectKey = stack[stack.length - 1] === "{";
      out.push({ type: "comma", text: c });
      i++;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      if (j >= text.length) throw new Error(`unterminated string at ${i}`);
      out.push({ type: expectKey ? "key" : "string", text: text.slice(i, j + 1) });
      i = j + 1;
      continue;
    }
    const m = NUMBER.exec(text.slice(i, i + 400));
    if (m) {
      out.push({ type: "number", text: m[0] });
      i += m[0].length;
      continue;
    }
    const lit = ["true", "false", "null"].find((l) => text.startsWith(l, i));
    if (lit) {
      out.push({ type: "literal", text: lit });
      i += lit.length;
      continue;
    }
    throw new Error(`unexpected character at ${i}`);
  }
  if (stack.length > 0) throw new Error("unterminated container");
  return out;
}

/**
 * Re-indents tokens (2 spaces), keeping every literal verbatim. Empty
 * objects/arrays stay on one line. Returns null if the text is not JSON.
 */
export function formatJsonTokens(text: string): JsonToken[] | null {
  let tokens: JsonToken[];
  try {
    tokens = tokenizeJson(text).filter((t) => t.type !== "space");
  } catch {
    return null;
  }
  const out: JsonToken[] = [];
  let depth = 0;
  const newline = () => out.push({ type: "space", text: "\n" + "  ".repeat(depth) });

  for (let k = 0; k < tokens.length; k++) {
    const t = tokens[k];
    const next = tokens[k + 1];
    if (t.text === "{" || t.text === "[") {
      out.push(t);
      const empty = next && (next.text === "}" || next.text === "]");
      if (!empty) {
        depth++;
        newline();
      }
    } else if (t.text === "}" || t.text === "]") {
      const prev = tokens[k - 1];
      const empty = prev && (prev.text === "{" || prev.text === "[");
      if (!empty) {
        depth--;
        newline();
      }
      out.push(t);
    } else if (t.type === "comma") {
      out.push(t);
      newline();
    } else if (t.type === "colon") {
      out.push(t, { type: "space", text: " " });
    } else {
      out.push(t);
    }
  }
  return out;
}
