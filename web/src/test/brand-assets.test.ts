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

  // The browser-tab icon (app/icon.svg) is logo-icon.svg with only its
  // canvas cropped square around the mark, so the tab shows the icon instead
  // of a mostly-white 700x260 strip. Everything except the root <svg> tag's
  // size and viewBox must stay identical to the supplied file.
  it("favicon is logo-icon.svg, cropped to the mark, artwork untouched", () => {
    const original = readFileSync(path.join(repoRoot, "logo/logo-icon.svg"), "utf8");
    const favicon = readFileSync(path.join(repoRoot, "web/src/app/icon.svg"), "utf8");
    expect(favicon.startsWith('<svg width="104" height="104" viewBox="298 78 104 104"')).toBe(true);
    const restored = favicon.replace(
      '<svg width="104" height="104" viewBox="298 78 104 104"',
      '<svg width="700" height="260" viewBox="0 0 700 260"',
    );
    expect(restored).toBe(original);
  });
});
