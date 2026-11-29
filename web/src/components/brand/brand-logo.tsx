import { cn } from "@/lib/utils";

/**
 * The HookRelay logo, rendered from the original, unmodified asset files in
 * /public/brand (byte-identical copies of /logo, checked by a test).
 *
 * The supplied SVGs draw the mark on an opaque white 700x260 canvas with
 * generous padding, in #0F172A navy plus one indigo stroke. On the dark UI the
 * navy would disappear, so the file is cropped (not edited) to the mark with
 * CSS, and its own white canvas reads as a light brand tile. See docs/UI.md
 * §5 for the rules and how to swap in a dark-background variant.
 */
const VARIANTS = {
  // Bounding box of the glyph is x 319-381, y 93.6-166.4 (centred at 350,130).
  icon: { src: "/brand/logo-icon.svg", x: 298, y: 78, w: 104, h: 104 },
  // Mark + wordmark sit inside the file's clip region (155,60 369x112).
  wordmark: { src: "/brand/logo.svg", x: 156, y: 60, w: 388, h: 112 },
} as const;

const CANVAS_WIDTH = 700;

export function BrandLogo({
  variant,
  width,
  className,
}: {
  variant: keyof typeof VARIANTS;
  /** Rendered width in px; height follows the crop's aspect ratio. */
  width: number;
  className?: string;
}) {
  const v = VARIANTS[variant];
  const scale = width / v.w;
  return (
    <div
      role="img"
      aria-label="HookRelay"
      data-variant={variant}
      className={cn("shrink-0 bg-no-repeat select-none", className)}
      style={{
        width,
        height: Math.round(v.h * scale),
        backgroundImage: `url(${v.src})`,
        backgroundSize: `${CANVAS_WIDTH * scale}px auto`,
        backgroundPosition: `${-v.x * scale}px ${-v.y * scale}px`,
      }}
    />
  );
}
