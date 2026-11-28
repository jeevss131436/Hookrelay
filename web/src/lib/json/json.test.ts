import { describe, expect, it } from "vitest";

import { formatJsonTokens, tokenizeJson } from "./format";
import { extractRawMember } from "./raw-value";

describe("extractRawMember", () => {
  it("returns the member's exact source text", () => {
    expect(extractRawMember('{"a":1,"payload": {"x" :2,  "y":[1, {"z":"}"}]}}', "payload")).toBe('{"x" :2,  "y":[1, {"z":"}"}]}');
  });

  it("is not fooled by braces, quotes or the key name inside strings", () => {
    const text = '{"note":"\\"payload\\": {","nested":{"payload":0},"payload":"real"}';
    expect(extractRawMember(text, "payload")).toBe('"real"');
  });

  it("handles every value type and surrounding whitespace", () => {
    expect(extractRawMember('{ "p" : -1.5e3 }', "p")).toBe("-1.5e3");
    expect(extractRawMember('{"p":null}', "p")).toBe("null");
    expect(extractRawMember('{"p":[]}', "p")).toBe("[]");
  });

  it("matches keys written with escapes", () => {
    expect(extractRawMember('{"pay\\u006coad":7}', "payload")).toBe("7");
  });

  it("returns null when absent or malformed", () => {
    expect(extractRawMember('{"a":1}', "payload")).toBeNull();
    expect(extractRawMember("[1,2]", "payload")).toBeNull();
    expect(extractRawMember('{"payload":{"x":1', "payload")).toBeNull();
    expect(extractRawMember("", "payload")).toBeNull();
  });
});

const render = (tokens: { text: string }[] | null) => tokens?.map((t) => t.text).join("");

describe("JSON formatting", () => {
  it("pretty-prints while keeping literals verbatim", () => {
    const raw = '{"big":12345678901234567890,"esc":"\\u003cscript\\u003e","f":1.50,"a":[],"o":{},"n":[1,{"k":true}]}';
    expect(render(formatJsonTokens(raw))).toBe(
      [
        "{",
        '  "big": 12345678901234567890,',
        '  "esc": "\\u003cscript\\u003e",',
        '  "f": 1.50,',
        '  "a": [],',
        '  "o": {},',
        '  "n": [',
        "    1,",
        "    {",
        '      "k": true',
        "    }",
        "  ]",
        "}",
      ].join("\n"),
    );
  });

  it("distinguishes keys from string values", () => {
    const types = tokenizeJson('{"k":"v","l":["x"]}').map((t) => t.type);
    expect(types).toEqual(["brace", "key", "colon", "string", "comma", "key", "colon", "bracket", "string", "bracket", "brace"]);
  });

  it("returns null for text that is not JSON", () => {
    expect(formatJsonTokens("{not json}")).toBeNull();
    expect(formatJsonTokens('{"a":1')).toBeNull();
    expect(formatJsonTokens('{"a":1]')).toBeNull();
  });
});
