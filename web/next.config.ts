import path from "node:path";

import type { NextConfig } from "next";

// Security headers for every response. A full script CSP would need per-request
// nonces for Next's inline scripts; these directives are the ones that cannot
// break the app: no framing (clickjacking), no plugins, no <base> hijacking,
// forms only to this origin.
const securityHeaders = [
  {
    key: "Content-Security-Policy",
    value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'",
  },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Delivery and event IDs live in URLs; don't leak them to other sites.
  { key: "Referrer-Policy", value: "same-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

const nextConfig: NextConfig = {
  // The repo root has its own package.json (neon.ts); without this Turbopack
  // would treat it as the workspace root and resolve packages from there.
  turbopack: {
    root: path.resolve(__dirname),
    // Tailwind CSS v4 through its Turbopack loader (from create-next-app).
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // cacheComponents/partialPrefetching (create-next-app defaults) are off on
  // purpose: every dashboard page is per-request, authenticated and reads the
  // API with no-store, so there is nothing to cache, and Cache Components
  // would require a Suspense boundary around every cookie or API read.
  poweredByHeader: false,
  reactStrictMode: true,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
