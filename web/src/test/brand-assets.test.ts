import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

// The dashboard must use the logo exactly as supplied (docs/UI.md §5):
// web/public/brand/* are byte-identical copies of /logo/*.
const repoRoot = path.resolve(__dirname, "../../..");
const files = ["logo.svg", "logo-icon.svg", "logo.png", "logo-icon.png"];

const sha256 = (p: string) => createHash("sha256").update(readFileSync(p)).digest("hex");

describe("brand assets", () => {
  it.each(files)("%s is an unmodified copy of /logo", (file) => {
    expect(sha256(path.join(repoRoot, "web/public/brand", file))).toBe(sha256(path.join(repoRoot, "logo", file)));
  });
});
